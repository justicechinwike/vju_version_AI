# VJU Vision AI

VJU Vision AI is an MVC web application for authorized educational chart and screen analysis.

## Requirements

- Node.js 20 or later
- PostgreSQL 14 or later

## Setup

1. Copy `.env.example` to `.env`.
2. Configure PostgreSQL using either `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`. For a remote database that requires TLS, set `DB_SSL=true` (certificate verification remains enabled).
3. Set `OPENAI_API_KEY` in `.env` to enable AI chat and live voice analysis. The key must have access to OpenAI's Live API. `OPENAI_MODEL` defaults to `gpt-4o-mini`; `OPENAI_LIVE_MODEL` defaults to `gpt-live-1.2`.
4. Start PostgreSQL and create the database: `CREATE DATABASE vju_vision_ai;`
5. Run `database/rebuild.sql` in the database.
6. Run `pnpm install`.
7. Run `pnpm start`. The server verifies that PostgreSQL is reachable and the `users` table exists before listening.
8. Open `http://localhost:<PORT>/login`, using the `PORT` value from `.env` (defaults to `3000`).

## App sharing, recording, and voice

- On the screen assistant page, choose an app window, browser tab, or screen with the browser's sharing picker. Start voice chat to discuss the shared view with VJUTECH. The browser asks separately for screen and microphone permission.
- Screen sharing and microphone audio are sent to the configured OpenAI Live model only while voice chat is active. Share only content you are authorized to share; provider usage may incur charges.
- Screen recordings are captured in the browser and downloaded to the device as WebM. The recordings library stores session details, not the video file. System audio capture depends on browser and operating-system support.
- Browser APIs require HTTPS on deployed sites; localhost is supported for development.

## Database rebuild

```powershell
psql -U postgres -d vju_vision_ai -f database/rebuild.sql
```

## Safety boundaries

The application is educational only. It does not execute trades or generate personalized live buy or sell instructions.
