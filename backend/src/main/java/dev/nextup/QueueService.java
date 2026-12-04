package dev.nextup;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class QueueService {
    enum Availability { OPEN, PAUSED, CLOSED }
    enum Action { COMPLETE, SKIP, CANCEL }

    record Queue(UUID id, UUID ownerId, String name, String description, String publicCode,
                 String status, int serviceMinutes, long nextNumber) {}
    record Token(UUID id, UUID queueId, long number, String customerName, String credentialHash,
                 String status, Instant startedAt) {
        String display() {
            return String.format(Locale.ROOT, "A%03d", number);
        }
    }
    record Summary(UUID id, String name, String description, String code, String status,
                   int serviceMinutes, long waiting, String serving, long estimatedMinutes) {}
    record Ticket(UUID id, String number, String status, Long ahead, Long position,
                  Long estimatedMinutes, Summary queue) {}
    record JoinResult(Ticket ticket, String credential) {}
    record AdminToken(UUID id, String number, String name, String status) {}
    record Control(Summary queue, List<AdminToken> tokens) {}

    private final JdbcClient jdbc;
    private final SecureRandom random = new SecureRandom();

    QueueService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    Summary create(String email, String name, String description, int minutes) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO queues (id, owner_id, name, description, public_code, status, service_minutes)
                SELECT ?, id, ?, ?, ?, 'OPEN', ? FROM accounts WHERE email = ?
                """).params(id, name, description, secret(12), minutes, email).update();
        return summarize(owned(id, email, false));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    List<Summary> list(String email) {
        return jdbc.sql("""
                SELECT q.* FROM queues q JOIN accounts a ON q.owner_id = a.id
                WHERE a.email = ? ORDER BY q.created_at DESC
                """).param(email).query(Queue.class).list().stream().map(this::summarize).toList();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Control control(UUID id, String email) {
        Queue queue = owned(id, email, false);
        var tokens = jdbc.sql("SELECT * FROM tokens WHERE queue_id = ? AND status IN ('WAITING','SERVING') ORDER BY number")
                .param(id).query(Token.class).list().stream()
                .map(token -> new AdminToken(token.id(), token.display(), token.customerName(), token.status())).toList();
        return new Control(summarize(queue), tokens);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Summary publicQueue(String code) {
        return summarize(byCode(code, false));
    }

    @Transactional
    JoinResult join(String code, String name) {
        Queue queue = byCode(code, true);
        if (!queue.status().equals("OPEN")) {
            throw conflict("This queue is currently " + queue.status().toLowerCase(Locale.ROOT) + ".");
        }
        UUID id = UUID.randomUUID();
        String credential = secret(32);
        String credentialHash = hash(credential);
        jdbc.sql("""
                INSERT INTO tokens (id, queue_id, number, customer_name, credential_hash, status)
                VALUES (?, ?, ?, ?, ?, 'WAITING')
                """).params(id, queue.id(), queue.nextNumber(), name, credentialHash).update();
        jdbc.sql("UPDATE queues SET next_number = next_number + 1 WHERE id = ?").param(queue.id()).update();
        return new JoinResult(ticket(queue,
                new Token(id, queue.id(), queue.nextNumber(), name, credentialHash, "WAITING", null)), credential);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Ticket track(UUID id, String credential) {
        Token token = privateToken(id, credential);
        return ticket(byId(token.queueId(), false), token);
    }

    @Transactional
    void cancel(UUID id, String credential) {
        Token token = privateToken(id, credential);
        byId(token.queueId(), true);
        transition(token.queueId(), id, Action.CANCEL);
    }

    @Transactional
    void availability(UUID id, String email, Availability status) {
        Queue queue = owned(id, email, true);
        if (status == Availability.CLOSED && (waiting(id, Long.MAX_VALUE) > 0 || serving(id) != null)) {
            throw conflict("Clear the active tokens before closing this queue.");
        }
        jdbc.sql("UPDATE queues SET status = ? WHERE id = ?").params(status.name(), queue.id()).update();
    }

    @Transactional
    void next(UUID id, String email) {
        Queue queue = owned(id, email, true);
        if (queue.status().equals("CLOSED") || serving(id) != null) {
            throw conflict("The queue is closed or a customer is already being served.");
        }
        UUID tokenId = jdbc.sql("SELECT id FROM tokens WHERE queue_id = ? AND status = 'WAITING' ORDER BY number LIMIT 1")
                .param(id).query(UUID.class).optional().orElseThrow(() -> conflict("Nobody is waiting."));
        jdbc.sql("UPDATE tokens SET status = 'SERVING', started_at = clock_timestamp() WHERE id = ?")
                .param(tokenId).update();
    }

    @Transactional
    void update(UUID id, String email, UUID tokenId, Action action) {
        owned(id, email, true);
        transition(id, tokenId, action);
    }

    private void transition(UUID queueId, UUID tokenId, Action action) {
        Token token = jdbc.sql("SELECT * FROM tokens WHERE id = ? AND queue_id = ?")
                .params(tokenId, queueId).query(Token.class).optional().orElseThrow(QueueService::missing);
        boolean valid = switch (action) {
            case COMPLETE -> token.status().equals("SERVING");
            case SKIP -> token.status().equals("WAITING") || token.status().equals("SERVING");
            case CANCEL -> token.status().equals("WAITING");
        };
        if (!valid) {
            throw conflict("This action is unavailable for the current token status.");
        }
        String status = switch (action) {
            case COMPLETE -> "COMPLETED";
            case SKIP -> "SKIPPED";
            case CANCEL -> "CANCELLED";
        };
        jdbc.sql("""
                UPDATE tokens SET status = ?, completed_at = CASE WHEN ? = 'COMPLETED' THEN clock_timestamp() END
                WHERE id = ?
                """).params(status, status, tokenId).update();
    }

    private Queue owned(UUID id, String email, boolean lock) {
        return jdbc.sql("""
                SELECT q.* FROM queues q JOIN accounts a ON q.owner_id = a.id WHERE q.id = ? AND a.email = ?
                """ + (lock ? " FOR UPDATE OF q" : ""))
                .params(id, email).query(Queue.class).optional().orElseThrow(QueueService::missing);
    }

    private Queue byId(UUID id, boolean lock) {
        return jdbc.sql("SELECT * FROM queues WHERE id = ?" + (lock ? " FOR UPDATE" : ""))
                .param(id).query(Queue.class).optional().orElseThrow(QueueService::missing);
    }

    private Queue byCode(String code, boolean lock) {
        return jdbc.sql("SELECT * FROM queues WHERE public_code = ?" + (lock ? " FOR UPDATE" : ""))
                .param(code).query(Queue.class).optional().orElseThrow(QueueService::missing);
    }

    private Token privateToken(UUID id, String credential) {
        Token token = jdbc.sql("SELECT * FROM tokens WHERE id = ?").param(id)
                .query(Token.class).optional().orElseThrow(QueueService::missing);
        if (credential == null || credential.length() != 43 || !MessageDigest.isEqual(
                token.credentialHash().getBytes(StandardCharsets.US_ASCII), hash(credential).getBytes(StandardCharsets.US_ASCII))) {
            throw missing();
        }
        return token;
    }

    private Token serving(UUID queueId) {
        return jdbc.sql("SELECT * FROM tokens WHERE queue_id = ? AND status = 'SERVING'")
                .param(queueId).query(Token.class).optional().orElse(null);
    }

    private long waiting(UUID queueId, long before) {
        return jdbc.sql("SELECT count(*) FROM tokens WHERE queue_id = ? AND status = 'WAITING' AND number < ?")
                .params(queueId, before).query(Long.class).single();
    }

    private double averageSeconds(Queue queue) {
        return jdbc.sql("""
                SELECT CASE WHEN count(*) >= 3 THEN avg(seconds)::double precision END FROM (
                    SELECT extract(epoch FROM completed_at - started_at) AS seconds
                    FROM tokens WHERE queue_id = ? AND status = 'COMPLETED'
                    ORDER BY completed_at DESC LIMIT 10
                ) recent
                """).param(queue.id()).query(Double.class).optional().orElse(queue.serviceMinutes() * 60.0);
    }

    private long estimate(long ahead, double averageSeconds, Token serving) {
        double elapsed = serving == null ? 0 : Math.max(0, Instant.now().getEpochSecond() - serving.startedAt().getEpochSecond());
        double remaining = serving == null ? 0 : Math.max(0, averageSeconds - elapsed);
        return (long) Math.ceil((ahead * averageSeconds + remaining) / 60);
    }

    private Summary summarize(Queue queue) {
        return summarize(queue, serving(queue.id()), averageSeconds(queue));
    }

    private Summary summarize(Queue queue, Token serving, double averageSeconds) {
        long waiting = waiting(queue.id(), Long.MAX_VALUE);
        return new Summary(queue.id(), queue.name(), queue.description(), queue.publicCode(), queue.status(),
                queue.serviceMinutes(), waiting, serving == null ? null : serving.display(), estimate(waiting, averageSeconds, serving));
    }

    private Ticket ticket(Queue queue, Token token) {
        Token serving = serving(queue.id());
        double averageSeconds = averageSeconds(queue);
        Summary summary = summarize(queue, serving, averageSeconds);
        if (token.status().equals("WAITING")) {
            long ahead = waiting(queue.id(), token.number());
            return new Ticket(token.id(), token.display(), token.status(), ahead, ahead + 1,
                    estimate(ahead, averageSeconds, serving), summary);
        }
        return new Ticket(token.id(), token.display(), token.status(), null, null, null, summary);
    }

    private String secret(int bytes) {
        byte[] value = new byte[bytes];
        random.nextBytes(value);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value);
    }

    private static String hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Queue or token not found.");
    }

    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }
}
