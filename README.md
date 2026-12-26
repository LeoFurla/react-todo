# react-todo

A self-hosted, multi-user todo board with drag & drop, tags, due dates and per-user sessions. The Fastify server serves the prebuilt Vite bundle from `dist/`, which is baked into the Docker image at build time.

## Tech stack

| Layer | Tech |
|---|---|
| Frontend | React 19, Vite 7, Tailwind CSS 4, dnd-kit (drag & drop) |
| Backend | Node 22, Fastify 5, `@fastify/cookie`, `@fastify/helmet`, `@fastify/rate-limit` |
| ORM / DB | Drizzle ORM 0.36 + PostgreSQL 16 (`pg`) |
| Auth | bcryptjs password hashes, cookie session tokens stored hashed (no JWT) |
| Deploy | Docker Compose, multi-stage `node:22-alpine` + `postgres:16-alpine` |

## Features

- **Board view**: three status columns (Planned, Started, Completed), drag & drop within and across columns, manual reordering through `/api/reorder`
- **Todos**: title, description and due date. Create, edit in a modal, delete
- **Tags**: per-user tag manager, several tags per todo
- **Accounts**: register, login, logout. bcrypt-hashed passwords, server-side session tokens stored as SHA-256 hashes, with expiry and cleanup
- **Profile**: rename, password change, avatar upload (JPEG, PNG, WebP or GIF, verified against magic bytes)
- **Theme**: light or dark, saved on the account. The board topbar has a sun/moon button that flips it, and the profile page's Appearance dropdown also offers System default, which follows the device. A mirror cookie applies the theme before the first paint, so there is no wrong-theme flash.
- **Confirmations**: deleting a todo or a tag opens a themed in-app dialog (native `<dialog>`) instead of a browser prompt. Cancel is focused, Enter, Escape and clicking outside all cancel, and focus returns to the button you pressed.
- **Multi-user**: every todo, tag and session is scoped to its user
- **Schema**: `server/schema.sql` is idempotent and applied on every boot, extend it to evolve the schema. `server/schema.js` mirrors it for typed queries.
- Mobile responsive, used from a phone over Tailscale

## Project layout

```
src/            React frontend (pages/, components/board/, lib/)
server/         Fastify backend (routes/auth|todos|tags|profile, db.js, schema.js, schema.sql)
public/         Static files copied verbatim into dist/ (theme.js, the pre-paint theme bootstrap)
dist/           Vite output, baked into the image at build time and served by the server
test/           API tests (node --test, run against a scratch database)
scripts/        backup.sh (nightly pg_dump plus avatar tar), restore-drill.sh
Dockerfile      Multi-stage build: frontend build stage plus unprivileged runtime
compose.yml     App and Postgres on the compose project network
.env.example    Required env vars, copy to .env
```

## Getting started

1. Copy the env template and set a real DB password:
   ```sh
   cp .env.example .env
   ```
   `POSTGRES_PASSWORD` and `DATABASE_URL` must match, and `DATABASE_URL` points at the compose service name `react-todo-db`. Keep `ALLOW_REGISTRATION=false`; the first account can register regardless.
2. Start the stack:
   ```sh
   docker compose up -d
   ```
3. Open <http://localhost:8092> and register an account.

On a machine that has never run this app, create the two data volumes first. They are declared `external` on purpose (see Data safety), so compose will not create them:

```sh
docker volume create react-todo_pgdata
docker volume create react-todo_avatars
```

## Deploy

```sh
docker compose build react-todo    # bakes dist/ into the image, a local npm run build never goes live
docker compose up -d react-todo    # recreates the app container, the Postgres container stays up
```

Check both layers. A `200` on `/` only proves the static handler is up:

```sh
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8092/api/me   # 401 means server and Postgres are reachable
docker inspect --format '{{.State.Health.Status}}' react-todo           # healthy, compose healthcheck every 30 s
docker logs --tail 30 react-todo
```

## Data safety and backups

`react-todo_pgdata` and `react-todo_avatars` are declared `external: true` in `compose.yml`. Compose never creates and never removes an external volume, so `docker compose down -v` cannot reach them, and a missing volume makes `up -d` fail loudly instead of booting an empty database. Never run `down -v` here.

- Nightly cron (`scripts/backup.sh`, 03:30): a `pg_dump` of the database plus a tar of the avatars volume, since a Postgres dump alone does not cover uploaded profile pictures. 14-day retention, both archives verified with `gzip -t`, logged to `/DATA/AppData/backups/react-todo/cron.log`.
- `scripts/restore-drill.sh [dump]` restores one dump into a throwaway Postgres on `127.0.0.1:5544` with its own volume and reports the restored row counts per table. The live database is not touched.
- The dumps sit on the same physical disk as the data they protect: `/DATA` and `/var/lib/docker` are both on `nvme0n1p2`. They cover a deleted volume or a bad deploy, not a dead disk. An off-disk copy is still an open item.
- Manual restore if a volume is gone: `docker volume create react-todo_pgdata`, start the stack on the empty volume, then `gunzip -c todos-<date>.sql.gz | docker exec -i react-todo-db psql -U todos -d todos -v ON_ERROR_STOP=1`.

## Development

```sh
docker compose up -d react-todo-db   # database only
npm run dev                          # Vite dev server on :5173, proxies /api to :8092
node server/index.js                 # API on :8092, needs DATABASE_URL
```

API tests need a scratch Postgres: point `DATABASE_URL` at one, then `npm test`. Without it they skip.

## API (all JSON, cookie auth)

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/register` | create account `{username, password}`, only while `ALLOW_REGISTRATION=true` or for the very first account |
| POST | `/api/login` | login, sets session cookie, rate-limited |
| POST | `/api/logout` | invalidate session |
| GET | `/api/me` | current user `{id, username, avatar, theme}` |
| GET | `/api/board` | todos and tags for the current user |
| POST | `/api/todos` | create `{title, description, status, tagIds, dueDate}` |
| PATCH | `/api/todos/:id` | update, same fields |
| DELETE | `/api/todos/:id` | delete |
| POST | `/api/reorder` | persist drag & drop order |
| GET | `/api/tags` | list the current user's tags |
| POST | `/api/tags` | create tag `{name}` |
| PATCH | `/api/tags/:id` | rename tag `{name}` |
| DELETE | `/api/tags/:id` | delete tag |
| GET | `/api/profile` | current username, avatar and theme |
| PATCH | `/api/profile/username` | change username `{username}` |
| PATCH | `/api/profile/theme` | set theme, one of `system`, `light`, `dark`, also refreshes the mirror cookie |
| POST | `/api/profile/password` | change password `{current, next}` |
| POST | `/api/profile/avatar` | upload avatar, multipart field `file` |
| GET | `/avatars/:file` | serve an avatar image, login required |

Limits: title at most 200 characters, description at most 10 000, username 2-30 characters from `[A-Za-z0-9._]`, password 8-72 bytes.

## Notes

- `.env` is gitignored and holds a live DB password. Never commit it.
- Data lives in the named volume `react-todo_pgdata`, nightly dumps go to `/DATA/AppData/backups/react-todo`.
- The app runs on the compose project network `react-todo_default` and reaches no other service by container name. If that ever changes, add the network back rather than reusing the host's shared `ai` network.
- Upgrading from 2.x: the pre-existing `react-todo_avatars` volume is root-owned and the app runs unprivileged, so chown it once or avatar uploads stop working:
  ```sh
  docker run --rm -v react-todo_avatars:/av alpine chown -R 1000:1000 /av
  ```
