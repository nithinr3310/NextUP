CREATE TABLE accounts (
    id uuid PRIMARY KEY,
    name varchar(80) NOT NULL,
    email varchar(254) NOT NULL UNIQUE,
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE queues (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id),
    name varchar(100) NOT NULL,
    description varchar(300) NOT NULL,
    public_code varchar(32) NOT NULL UNIQUE,
    status text NOT NULL CHECK (status IN ('OPEN', 'PAUSED', 'CLOSED')),
    service_minutes integer NOT NULL CHECK (service_minutes BETWEEN 1 AND 120),
    next_number bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tokens (
    id uuid PRIMARY KEY,
    queue_id uuid NOT NULL REFERENCES queues(id),
    number bigint NOT NULL,
    customer_name varchar(80) NOT NULL,
    credential_hash text NOT NULL,
    status text NOT NULL CHECK (status IN ('WAITING', 'SERVING', 'COMPLETED', 'CANCELLED', 'SKIPPED')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    completed_at timestamptz,
    UNIQUE (queue_id, number)
);

CREATE INDEX queues_owner ON queues (owner_id);
CREATE INDEX tokens_queue_status_number ON tokens (queue_id, status, number);
CREATE UNIQUE INDEX one_serving_per_queue ON tokens (queue_id) WHERE status = 'SERVING';
