# VJU Vision AI

VJU Vision AI is an MVC web application for authorized educational chart and screen analysis.

## Requirements

- Node.js 20 or later
- PostgreSQL 14 or later

## Setup

1. Copy `.env.example` to `.env`.
2. Configure PostgreSQL using either `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`. For a remote database that requires TLS, set `DB_SSL=true` (certificate verification remains enabled).
3. Start PostgreSQL and create the database: `CREATE DATABASE vju_vision_ai;`
4. Run `database/rebuild.sql` in the database.
5. Run `pnpm install`.
6. Run `pnpm start`. The server verifies that PostgreSQL is reachable and the `users` table exists before listening.
7. Open `http://localhost:<PORT>/login`, using the `PORT` value from `.env` (defaults to `3000`).

## Database rebuild

```powershell
psql -U postgres -d vju_vision_ai -f database/rebuild.sql
```

## Safety boundaries

The application is educational only. It does not execute trades or generate personalized live buy or sell instructions.
