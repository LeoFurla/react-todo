# react-todo

A self-hosted, multi-user todo board with drag & drop, tags, due dates and per-user sessions. The Fastify server serves the prebuilt Vite bundle from `dist/`, which is baked into the Docker image at build time.

## Tech stack

| Layer | Tech |
|---|---|
| Frontend | React 19, Vite 7, Tailwind CSS 4, dnd-kit (drag & drop) |
| Backend | Node 22, Fastify 5, `@fastify/cookie`, `@fastify/helmet`, `@fastify/rate-limit` |
| ORM / DB | Drizzle ORM 0.36 + PostgreSQL 16 (`pg`) |
| Auth | bcryptjs password hashes, cookie session tokens stored hashed (no JWT) |
| Deploy | Docker (Compose), multi-stage `node:22-alpine` + `postgres:16-alpine` |

## Features

- **Board view** — three status columns (Planned / Started / Completed), drag & drop within and across columns, manual reordering (`/api/reorder`)
- **Todos** — title, description, due date; create, edit (modal), delete
- **Tags** — per-user tag manager; assign multiple tags per todo
- **Accounts** — register / login / logout, bcrypt-hashed passwords, server-side session tokens (stored as SHA-256 hashes) with expiry and cleanup
- **Profile** — rename, password change, avatar upload (JPEG/PNG/WebP/GIF, magic-byte verified)
- **Theme** — light / dark, saved on the account (System default / Light / Dark): a sun/moon button in the board topbar flips it, the profile page's **Appearance** dropdown also offers *System default* (follow the device). Applied before first paint from a mirror cookie, so there is no wrong-theme flash
- **Confirmations** — deleting a todo or a tag asks in a themed in-app dialog (native `<dialog>`), not a browser prompt: Cancel is focused, Enter / Escape / clicking outside all cancel, focus returns to the button you pressed
- **Multi-user** — every todo, tag and session is scoped to its user
- **Schema** — idempotent `server/schema.sql` applied on every boot (extend it to evolve the schema); Drizzle `schema.js` mirrors it for typed queries
- Mobile-responsive (used from a phone over Tailscale)

## Project layout

```
src/            React frontend (pages/, components/board/, lib/)
public/         Static files copied verbatim into dist/ (theme.js — pre-paint theme bootstrap)
server/         Fastify backend (routes/auth|todos|tags|profile, db.js, schema.js, schema.sql)
test/           API tests (node --test, run against a scratch database)
scripts/        backup.sh (nightly pg_dump + avatar tar) · restore-drill.sh (prove a dump restores)
public build -> dist/   Vite output, baked into the image, served by the server
Dockerfile      Multi-stage build (frontend build + unprivileged runtime)
compose.yml     App + Postgres, on the external "ai" docker network
.env.example    Required env vars (copy to .env)
```

## Getting started

1. Copy the env template and set a real DB password:
   ```sh
   cp .env.example .env
   ```
   Both `POSTGRES_PASSWORD` and `DATABASE_URL` must match; `DATABASE_URL` points at the compose service name `react-todo-db`.
2. Start the stack (requires the external `ai` docker network):
   ```sh
   docker compose build && docker compose up -d
   ```
3. Open <http://localhost:8092> and register an account.

The frontend is compiled into the image — after frontend changes, rebuild with
`docker compose build && docker compose up -d`.

## Deploy

```sh
docker compose build react-todo    # bakes dist/ into the image: a local npm run build never goes live
docker compose up -d react-todo    # recreates the app container; the Postgres container stays up
```

Then prove it is actually alive — a `200` on `/` only means the static handler is up:

```sh
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8092/api/me   # 401 = server AND Postgres reachable
docker inspect --format '{{.State.Health.Status}}' react-todo          # healthy (compose healthcheck, every 30 s)
docker logs --tail 30 react-todo
```

**Data safety.** `react-todo_pgdata` and `react-todo_avatars` are declared `external: true` in `compose.yml`: compose never creates and never removes an external volume, so `docker compose down -v` — the one command that would wipe this app — cannot reach them, and a missing volume makes `up -d` fail loudly instead of booting an empty database. Verified against a scratch compose project (2026-12-09), including the awkward case: a volume that compose itself created and labelled survives `down -v` once the file declares it `external`, so the volumes did not have to be recreated or copied. Never run `down -v` here.

- **Nightly cron** (`scripts/backup.sh`): a `pg_dump` of the database **plus a tar of the avatars volume** (a Postgres dump alone does not cover uploaded profile pictures), 14-day retention, both archives `gzip -t`-verified, success logged to `/DATA/AppData/backups/react-todo/cron.log`.
- **Prove the backups work**: `scripts/restore-drill.sh [dump]` restores one into a throwaway Postgres on `127.0.0.1:5544` with its own volume — the live database is never touched — and reports the restored row counts per table.
- **Honest limit**: the dumps sit on the same physical disk as the data they protect (single nvme; `/DATA` and `/var/lib/docker` are both `nvme0n1p2`). They cover a deleted volume or a bad deploy, not a dead disk — an off-disk copy is still an open item.
- **Last-resort manual restore**: create the volume (`docker volume create react-todo_pgdata`), start the stack on the empty volume, then `gunzip -c todos-<date>.sql.gz | docker exec -i react-todo-db psql -U todos -d todos -v ON_ERROR_STOP=1`.

## Development

```sh
docker compose up -d react-todo-db   # database only
npm run dev                          # Vite dev server on :5173, proxies /api -> :8092
node server/index.js                 # API on :8092 (needs DATABASE_URL)
```

## API (all JSON, cookie auth)

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/register` | create account `{username, password}` — only while `ALLOW_REGISTRATION=true`, or for the very first account |
| POST | `/api/login` | login, sets session cookie (rate-limited) |
| POST | `/api/logout` | invalidate session |
| GET | `/api/me` | current user `{id, username, avatar, theme}` |
| GET | `/api/board` | todos + tags for the current user |
| POST | `/api/todos` | create `{title, description, status, tagIds, dueDate}` |
| PATCH | `/api/todos/:id` | update (same fields) |
| DELETE | `/api/todos/:id` | delete |
| POST | `/api/reorder` | persist drag & drop order |
| GET | `/api/tags` | list the current user's tags |
| POST | `/api/tags` | create tag `{name}` |
| PATCH | `/api/tags/:id` | rename tag `{name}` |
| DELETE | `/api/tags/:id` | delete tag |
| GET | `/api/profile` | current username, avatar and theme |
| PATCH | `/api/profile/username` | change username `{username}` |
| PATCH | `/api/profile/theme` | set theme `{theme}` — `system` / `light` / `dark`, also refreshes the mirror cookie |
| POST | `/api/profile/password` | change password `{current, next}` |
| POST | `/api/profile/avatar` | upload avatar (multipart field `file`) |
| GET | `/avatars/:file` | serve an avatar image (login required) |

Limits: title ≤ 200 chars, description ≤ 10 000 chars, username 2–30 chars `[A-Za-z0-9._]`, password 8–72 bytes.

## Notes

- `.env` is gitignored and contains a live DB password — never commit it.
- Data lives in the named volume `react-todo_pgdata`; nightly dumps go to `/DATA/AppData/backups/react-todo` (`scripts/backup.sh`, 14-day retention).
- Upgrading from 2.x: the pre-existing `react-todo_avatars` volume is root-owned, and the app now runs unprivileged — chown it once so avatar uploads keep working:
  ```sh
  docker run --rm -v react-todo_avatars:/av alpine chown -R 1000:1000 /av
  ```
- API tests: point `DATABASE_URL` at a scratch Postgres, then `npm test`.
- Colours are semantic tokens in `src/index.css` (`bg-canvas`, `bg-surface`, `text-ink-muted`, …) with light values in `@theme static` and dark overrides under `.dark` — components never hardcode a palette colour. Translucent surfaces carry their alpha inside the token value, because an opacity modifier on a token (`bg-surface/60`) compiles to a static hex the `.dark` override cannot reach.
- The delete prompt is a native `<dialog>` (`src/components/ConfirmDialog.jsx`) styled in `src/index.css` as `dialog.confirm-dialog[open]`, **unlayered** so it outranks the UA sheet. Two gotchas: `display` is set on `[open]` only (an author `display` on the element outranks the UA rule that hides closed dialogs), and it fills the viewport because `::backdrop` is painted but is *not* an event target — a backdrop click is only observable as a click on the dialog itself.
- The theme lives in `users.theme` plus a `react-todo.theme` cookie (not httpOnly on purpose — `public/theme.js` reads it before the first paint). Logging out clears the cookie so the next account on that browser does not inherit it.
