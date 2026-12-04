package dev.nextup;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.http.*;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class QueuesController {
    private final QueueService service;

    QueuesController(QueueService service) {
        this.service = service;
    }

    record NewQueue(@NotBlank @Size(max = 100) String name, @NotNull @Size(max = 300) String description,
                    @Min(1) @Max(120) int serviceMinutes) {}
    record StatusChange(@NotNull QueueService.Availability status) {}
    record Customer(@NotBlank @Size(max = 80) String name) {}

    @GetMapping("/queues")
    List<QueueService.Summary> list(Principal admin) {
        return service.list(admin.getName());
    }

    @PostMapping("/queues")
    @ResponseStatus(HttpStatus.CREATED)
    QueueService.Summary create(Principal admin, @Valid @RequestBody NewQueue input) {
        return service.create(admin.getName(), input.name().strip(), input.description().strip(), input.serviceMinutes());
    }

    @GetMapping("/queues/{id}")
    QueueService.Control control(Principal admin, @PathVariable UUID id) {
        return service.control(id, admin.getName());
    }

    @PatchMapping("/queues/{id}/status")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void status(Principal admin, @PathVariable UUID id, @Valid @RequestBody StatusChange change) {
        service.availability(id, admin.getName(), change.status());
    }

    @PostMapping("/queues/{id}/next")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void next(Principal admin, @PathVariable UUID id) {
        service.next(id, admin.getName());
    }

    @PostMapping("/queues/{id}/tokens/{tokenId}/{action}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void update(Principal admin, @PathVariable UUID id, @PathVariable UUID tokenId,
                @PathVariable QueueService.Action action) {
        service.update(id, admin.getName(), tokenId, action);
    }

    @GetMapping("/public/queues/{code}")
    QueueService.Summary publicQueue(@PathVariable String code) {
        return service.publicQueue(code);
    }

    @PostMapping("/public/queues/{code}/join")
    @ResponseStatus(HttpStatus.CREATED)
    QueueService.JoinResult join(@PathVariable String code, @Valid @RequestBody Customer input) {
        return service.join(code, input.name().strip());
    }

    @GetMapping("/public/tokens/{id}")
    ResponseEntity<QueueService.Ticket> track(@PathVariable UUID id,
            @RequestHeader(name = "X-Ticket-Key", required = false) String credential) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.track(id, credential));
    }

    @PostMapping("/public/tokens/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void cancel(@PathVariable UUID id, @RequestHeader(name = "X-Ticket-Key", required = false) String credential) {
        service.cancel(id, credential);
    }
}

@Controller
class AppRoutes {
    @GetMapping({"/admin", "/admin/{id}", "/login", "/register", "/join", "/join/{code}"})
    String frontend() {
        return "forward:/index.html";
    }
}
