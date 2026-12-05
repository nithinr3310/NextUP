# NextUp

NextUp lets visitors join a service queue from a phone and see when their number is called. Staff can create and share queues, call customers in order, and complete, skip, or cancel tickets.

![Interactive ticket preview](screenshots/landing-1440.webp)

## Easiest local run

Install Docker Desktop and start it. From the project folder run:

    docker compose up --build

When the logs show Spring Boot has started, open http://localhost:8081. Create a staff account and queue, then open the queue join link in an incognito browser on the same computer. Join as a customer, return to the staff page, and press Call next. The customer page should update within a few seconds.

Stop the app with Ctrl+C. Queue data stays in a Docker volume. Run docker compose down -v if you want to erase it.

## Run frontend and backend separately

For development with hot reload, install Java 21, Maven 3.9+, Node.js 24, and PostgreSQL. Create a local database and user matching `.env.example`, or export the connection settings for your own database.

Flyway creates the schema on startup.

```bash
cd backend
mvn spring-boot:run
```

In another terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open the Vite URL and create a staff account. Create a queue, then open its join page in another tab or browser. Join, return to the staff dashboard, and click **Call next**. The ticket screen updates automatically. The customer ticket stays available when that tab is refreshed.

## Architecture

React calls Spring Boot REST endpoints. PostgreSQL stores accounts, queues, and tickets. The queue service locks the parent queue before assigning or changing tokens, and database constraints enforce distinct numbers per queue and at most one serving customer. Admins use session cookies and CSRF protection. Tickets use a random credential whose hash is stored in PostgreSQL. Customer screens poll every 3.5 seconds.

A paused queue blocks joins and allows staff to continue processing. To close a queue, first clear its active tickets. Wait estimates use configured service time until three services have completed, then use the mean of up to ten recent completed services.

## Deployment

The root Dockerfile builds React and packages it in Spring Boot for same-origin hosting. Configure a PostgreSQL JDBC URL, username and password through the backend environment variables in `.env.example`. Set `SESSION_COOKIE_SECURE=true` on HTTPS hosting. For a remote database, include the provider's required TLS options in the JDBC URL. Point the host at the application's `PORT`.

This build uses polling for live updates. The landing page includes an interactive sample queue that visitors can try without registering. Staff and customer queues use PostgreSQL. Analytics, WebSocket updates, and public deployment are pending.
