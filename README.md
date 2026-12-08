# Cricket Auction Simulator

A live IPL-style auction for an auctioneer and 2–3 teams. Create a room, share its code, retain up to six players per team, then run the auction with live bidding.

## Features

- Shared rooms with a host and up to three franchise teams.
- Live auction state synchronized through lightweight polling.
- Host controls for starting, stopping, selling, skipping, and deleting a room.
- Team purses, player retention, bid validation, and automatic timer expiry.
- PostgreSQL, Redis, and MySQL persistence options. Local development works in memory without a database.

## Requirements

- Node.js 20.19+ or 22.12+ (Vite 8 requirement)
- npm 10+

## Run locally

```sh
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite development server proxies `/api` requests to the API at `http://localhost:5000`. Rooms are held in memory by default and are lost when the API restarts.

To use durable storage locally, copy `backend/.env.example` to `backend/.env` and set one of:

- `DATABASE_URL` or `POSTGRES_URL` for PostgreSQL. If you set a custom `STORAGE` prefix when connecting Neon through Vercel, the backend also accepts `STORAGE_DATABASE_URL` and `STORAGE_POSTGRES_URL`.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for Redis REST
- `MYSQL_URL`, or `DB_HOST`, `DB_USER`, and `DB_NAME` for MySQL

The backend creates the required room table automatically for PostgreSQL and MySQL.

## Deploy to Vercel

Import this repository into Vercel with the repository root as the project root and the **Services** framework preset. The checked-in `vercel.json` builds the `frontend` and `backend` workspaces as separate services, routing `/` to the Vite app and `/api/*` to Express on the same public domain.

Vercel services do not share in-memory state across instances, so connect Neon Postgres (or another supported durable store) to the backend service before using the deployed app. The backend accepts `DATABASE_URL` or `POSTGRES_URL` for PostgreSQL, and also accepts the `STORAGE_DATABASE_URL` or `STORAGE_POSTGRES_URL` names if you configure Neon with a `STORAGE` prefix. It also accepts the Upstash Redis REST variables above. Without a database, the app reports that storage is not configured instead of creating rooms that disappear between requests.

## Auction rules

- Teams start with a 100 crore purse.
- Capped players have a 2 crore base price; uncapped players have a 0.2 crore base price.
- Each team can retain up to six players from its own franchise before the auction.
- A room supports two or three different IPL franchises.

## Useful commands

```sh
npm run build        # production frontend build
npm run format       # format project files with Prettier
npm run format:check # check formatting
npm start            # start the API
```
