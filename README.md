# NextUp

NextUp is a virtual queue for places like a college service desk. Staff share a link or QR code. A visitor opens it on their phone, takes a ticket, and can check when it’s their turn.

[Try the live demo](https://nextup-6gx7.onrender.com/) · [Mobile screenshot](screenshots/landing-390.webp)

Click **Call next ticket** on the homepage to try the sample queue without an account. The hosted app may take about a minute to start after it’s been idle.

![NextUp homepage with the interactive queue demo](screenshots/landing-1440.webp)

## Run locally

Start Docker Desktop and run this from the repository root.

```sh
docker compose up --build
```

Open [http://localhost:8081](http://localhost:8081). Compose starts the app and PostgreSQL. Flyway creates the tables, and Docker keeps the data in a volume between runs.

To try the real flow, create a staff account and a queue. Open the queue’s join link in an incognito window and take a ticket. Back on the staff screen, click **Call next** and watch the customer ticket update.

## How it works

- React serves the staff and customer views. Spring Boot serves the built frontend and the REST API from the same origin.
- When two customers join at once, the backend locks the queue row while assigning a number. PostgreSQL enforces unique ticket numbers within a queue and allows only one ticket to be served at a time.
- The customer page polls every 3.5 seconds. Estimated waits use the configured service time until three tickets have been completed, then use the average of up to ten recent completed tickets.
- Staff sign in with sessions and CSRF protection. Customers can track their ticket with a random credential. PostgreSQL stores its hash.

## Hosting

Render builds the root Dockerfile and runs the app. Neon hosts PostgreSQL. For your own deployment, set the JDBC URL, username, and password in the hosting dashboard. The app accepts `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, and `SPRING_DATASOURCE_PASSWORD`. Set `SESSION_COOKIE_SECURE=true` for HTTPS. See [`.env.example`](.env.example) for local settings.
