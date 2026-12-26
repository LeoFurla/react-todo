# Changelog

All notable changes to react-todo are documented here.

> Releases before 2.0.0 are not documented individually - the git history was squashed into an initial commit.

## [3.3.4] - 2026-12-26

UI polish from the ui-review-audit screenshots.

### Changed
- Columns now show "No matches for this filter" when a search or tag filter hides every card in a column, instead of a blank column.
- Board columns stretch to fill the row on desktop instead of leaving a gap on the right. At 768-991px they now shrink as equal flex shares instead of clipping into a horizontal scroll.
- Profile form is wider and centered on desktop, and the avatar picker is a styled button showing the chosen file name instead of the native file input.
- TagManager rename, delete, and Save actions are buttons instead of plain text links.
- Edit and TagManager modals center with `m-auto` and scroll from the top when taller than the viewport, instead of being pushed off-center.

## [3.3.3] - 2026-12-26

Fixes a drag-and-drop bug where the card's status stayed behind in the column it left.

### Fixed
- After a cross-column drop, the edit modal's **Status** select now shows the column the card landed in. Board state keeps a card's column in two places: `order` (updated live during the drag) and `todoMap[id].status` (refreshed only by `load()`). `onDragEnd` sent the new order but never synced the second one, so the modal opened with the status the drag had just replaced.
- This was not only cosmetic: **Save** in that modal sent the old status through `PATCH /api/todos/:id`, which moved the card back to the column it had just been dragged out of. Reproduced on the test account: after a Planned to Started drop, Save left `status = planned` in the database.
- The card's `⋮` menu showed the same stale status: it offered "Move to" the column the card was already in and omitted the one it left. It now lists the two columns the card is actually not in.
- The status is synced from the same order object that is POSTed to `/api/reorder`, so client and server cannot disagree about where the card is. On touch this matters beyond looks: `api.reorder(...).then(load)` would have needed the refetch to finish first, so a tap on the card right after a drop would still have seen the old status. The sync is local, so the very next tap is already correct.
- A drag that fails to save still rolls back: `load()` restores both the order and the statuses.

### Verified
- New uitest regression task `dnd-status-consistency.js` (mobile touch and desktop mouse paths): the card lands in the target column, `/api/board` agrees, the modal select agrees, Save without edits does not undo the move, and the `⋮` menu lists `Move to Planned` / `Move to Completed` only.
- Against the 3.3.2 image it fails 8 assertions (`modal=planned`, `server_after_save=planned`, `column_after_save=Planned` on both paths). Against this build: `RESULT pass` on both paths.

## [3.3.2] - 2026-12-09

Fixes for `scripts/restore-drill.sh` (added in 3.3.1), which did not work until someone actually ran it.

### Fixed
- The scratch database now mirrors production's user and database names (`todos` / `todos`). `pg_dump` output carries `ALTER TABLE public.todos OWNER TO todos` nine times, and **roles are cluster-level, so they are not in the dump** — restoring into a scratch user named `drill` stopped with `role "todos" does not exist`. A real restore into a fresh volume does have that role, which is precisely what the drill is meant to simulate.
- The readiness gate now waits for a successful query against the target database instead of `pg_isready`: the image's entrypoint starts Postgres, creates the user and `POSTGRES_DB`, then restarts it, and `pg_isready` answers successfully inside that window — the restore died with `database "todos" does not exist`. It now polls `select 1` for up to 60 s and fails with a clear message (pointing at `docker logs`) if it never becomes queryable.
- The drill deletes any leftover container and volume before starting, so it can never silently restore into a half-initialised volume from an earlier run.
- The restore's stdout is discarded (`-q -t` and `>/dev/null`): the dump's own `setval` / `set_config` SELECTs printed a wall of numbers over the report. `ON_ERROR_STOP=1` and `set -e` still fail the run on any error, and stderr stays visible.

### Verified
- `scripts/restore-drill.sh` on today's dump → pass: users 5, todos 31, tags 4, todo_tags 13, sessions 107 (160 rows).
- `scripts/restore-drill.sh todos-2026-12-01.sql.gz` → pass: users 4, todos 29, tags 4, todo_tags 12, sessions 67 (116 rows) — an older archive restoring smaller, as it should.
- Both runs removed their own container and volume on exit; the live container stayed `healthy` and was never touched.

## [3.3.1] - 2026-12-09

Operational hardening: no application code changed, nothing visible in the UI.

### Changed
- **The data volumes are now `external`.** `react-todo_pgdata` and `react-todo_avatars` are declared `external: true` in `compose.yml`, so compose never creates and never removes them: `docker compose down -v` — the one command that would destroy this app — can no longer reach them. Verified against a scratch compose project: a normal declared volume is removed by `-v`, an external one survives with `PG_VERSION` and its data intact, and a missing external volume makes `up -d` fail with `external volume "react-todo_pgdata" not found` instead of silently booting an empty database. Before this, `react-todo_avatars` was compose-owned (removable) and `react-todo_pgdata` carried no compose labels at all — an accident of the `react-app` → `react-todo` rename, not a guarantee.
- `scripts/backup.sh` now backs up what the app actually owns: the nightly `pg_dump` **plus a tar of the `react-todo_avatars` volume** (uploaded profile pictures were not backed up at all), and both archives are `gzip -t`-verified before the run counts as a success. Each night now writes a one-line success record to `cron.log` — that log had been empty for a month, which is indistinguishable from the job not running.

### Added
- `healthcheck` on the app container: Node's own `fetch` against `/api/me` (`node:22-alpine` has no curl), and it is healthy only when that route answers **401** — the signal that the server *and* Postgres are both reachable (a dead DB answers 500 instead). 30 s interval, 3 retries, 15 s start period. Observability only: a compose healthcheck gates `depends_on` and makes `docker ps` truthful, but nothing on this host restarts an unhealthy container by itself.
- `scripts/restore-drill.sh` — restores a dump into a throwaway Postgres (its own volume, `127.0.0.1:5544`, the scratch port the API tests already use) with `ON_ERROR_STOP=1`, prints restored row counts per table next to the live counts, then tears itself down (`--keep` leaves it up for `npm test`). The live database is never touched.

### Known limit (recorded, not fixed here)
The dumps live on the same single nvme as the data they protect — the host has one disk and `/DATA` and `/var/lib/docker` are both `nvme0n1p2`. They cover a volume deleted by mistake or a bad deploy; they do not cover a failed disk or an `rm -rf /DATA`. An off-disk second copy is an open item.

## [3.3.0] - 2026-12-09

### Added
- **In-app confirmation dialogs** replace the three native `confirm()` prompts (card ⋮ menu, edit modal, tag manager). A single native `<dialog>` + `showModal()` lives in `App.jsx`; components ask it through a context: `if (await askConfirm({ title, message, confirmLabel, cancelLabel, restoreFocus })) …` (`src/lib/confirm.js`, `src/components/ConfirmDialog.jsx`). Modal presentation gives it the parts a hand-rolled overlay gets wrong for free — top layer (above the card menu's `z-50`), an inert page behind it, Escape, focus management — with no dependency and no focus trap.
- Keyboard rules for a destructive prompt: **Cancel is focused, Enter is Cancel** (Cancel is the `<form method="dialog">` submit button, Delete is `type="button"`, so it can only be clicked). Escape, Cancel or a click outside the card all mean no, the **focus goes back to the button you pressed**, and both buttons lock while the action runs. A promise queue means a second ask is answered instead of hanging.
- `role="alert"` on the board and profile error banners — announced by screen readers, and a stable `[role="alert"]` selector for the uitest tasks.
- Escape now also closes the edit modal and the tag manager (parity with the new dialog). The guard `document.querySelector('dialog[open]')` keeps the prompt's own Escape from also closing the modal behind it.
- uitest task `driver/tasks/react-todo/confirm-dialog.js`: all three call sites × Cancel / Escape / Enter / backdrop click / Confirm, focus return, the failure banner, both themes and phone width, plus `page.on('dialog')` as a gate so a native prompt can never come back.
- `.btn-danger`, and two tokens it needs: `--color-danger-hover` and `--color-danger-contrast`. The danger *fill* is a light red in dark mode, where white text reaches only 2.8:1, so the label flips to the dark ink there (7.3:1 on `red-400`, 10.6:1 on its hover; 6.5:1 / 8.3:1 in light).

### Changed
- A failed delete is now visible: the card-menu path reports in the board banner, the edit modal and the tag manager show their own inline error. Before, a rejected `DELETE /api/todos/:id` was an unhandled promise rejection — the delete silently did nothing.
- `dialog.confirm-dialog[open]` is unstyled by the theme's own tokens (the UA's background, border, padding, `margin: auto` and viewport-based max sizes are reset) and fills the viewport, because `::backdrop` is painted but is *not* an event target: only a full-size dialog makes "clicked outside the card" detectable. Its scrim is the same `--color-scrim` the hand-rolled overlays use, so it follows light/dark for free.
- The card menu closes before its delete prompt opens — a menu open behind a modal is undefined state, and the card may be gone when the answer comes back.

No new dependencies, no API or schema change, no data migration. Regression gate: `grep -rnE "\b(alert|confirm|prompt)\(" src/` returns nothing.

## [3.2.0] - 2026-12-09

### Added
- Light / dark theme, saved **on the account** so it follows the user to every device. A sun/moon button in the board topbar flips light ↔ dark; the profile page's new **Appearance** card offers a dropdown (**System default / Light / Dark**) with copy explaining what each option does and that *System* follows each device's own setting.
- `users.theme` column (`system` / `light` / `dark`, default `system` — existing accounts keep the default) and `PATCH /api/profile/theme`; `theme` is now returned by `/api/me` and `/api/profile`.
- `public/theme.js` — a pre-paint bootstrap loaded from `index.html`. The theme is mirrored into a `react-todo.theme` cookie (set at login/register and on every change, cleared at logout) so the theme is known before any JavaScript runs: no wrong-theme flash, no server-side HTML templating. The `react-todo.theme` prefix avoids the cookie-name collision that a bare name has across apps on this host.
- Semantic colour tokens in `src/index.css` (Tailwind v4 `@theme static` + `@custom-variant dark`): `canvas`, `surface`, `column`, `raised`, `edge*`, `ink*`, `accent*`, `danger*`, `warning`, `success`, `scrim`, `drop`. Every component now colours itself through a role, so a theme is a CSS-variable swap instead of ~130 hardcoded palette utilities.
- API test for the theme endpoint (`test/theme.test.js`): allowed values only, value really stored on the account, cookie mirror set/cleared, session required.

### Changed
- Board topbar gained the theme button (left of the avatar); the logout button now shares the new `.btn-icon` style.
- `.input`, `.btn-primary` and `.btn-secondary` are built from the tokens. Translucent surfaces (`column`, `drop`, `scrim`, `danger-bg`) carry their alpha inside the token value — Tailwind compiles an opacity *modifier* on a token (`bg-surface/60`) into a static hex that a `.dark` override cannot reach.
- Light mode uses its own ramp instead of inverted dark values (body `slate-900`, muted `slate-600`, danger `red-700`, warning `amber-700`, success `emerald-700`) so text stays above WCAG AA on light surfaces.
- `npm test` runs test files serially (`--test-concurrency=1`): two test files applying the schema to one scratch database raced each other (`pg_type_typname_nsp_index`).

No breaking change; no data migration (the new column applies itself on boot).

## [3.1.1] - 2026-11-27

### Changed
- Column headers no longer show the colored top accent border (Planned/Started/Completed); the unused `accent` field was removed from the status definitions

## [3.1.0] - 2026-11-25

### Added
- Mobile-only column collapse: below the `md` (768 px) breakpoint each column header gets a fold button that hides the card list; the state persists per browser in `localStorage`
- Dropping a card onto a collapsed column expands it mid-drag so the drop lands inside (the folded header acts as the drop target)

### Changed
- Completed cards no longer show the red overdue due-date color — the date is muted instead

## [3.0.0] - 2026-11-12

Security and hardening release following the v2.2.0 project analysis. One breaking change: all existing sessions are invalidated — every user must log in once.

### Added
- Rate limiting: login max 10/min, register max 5/10 min (`@fastify/rate-limit`)
- Registration gate: sign-ups only while `ALLOW_REGISTRATION=true`; the very first account can always be created
- Shared account rules: username 2–30 chars `[A-Za-z0-9._]`, password 8–72 bytes — enforced identically by register, rename and password change
- Todo field limits: title ≤ 200 chars, description ≤ 10 000 chars
- Security headers via `@fastify/helmet` (CSP, nosniff, frame protection, referrer policy)
- Nightly database backup: `scripts/backup.sh` (pg_dump, 14-day retention), cron 03:30, dumps in `/DATA/AppData/backups/react-todo`
- API test suite: `npm test` (node --test, cross-user ownership rules; skips when `DATABASE_URL` is not set)

### Changed (breaking)
- Session tokens are stored as SHA-256 hashes; the raw token only lives in the cookie — pre-existing sessions stop working, log in once
- Multi-stage Dockerfile on Node 22, unprivileged `node` runtime user; the frontend is baked into the image, so frontend changes now require `docker compose build && docker compose up -d`

### Fixed
- `PATCH /api/todos/:id` is atomic: tags are validated before writing, row update and tag replacement run in one transaction
- Login timing no longer reveals whether a username exists (dummy-hash compare for unknown users)
- A failed `/api/me` (e.g. network error) no longer kicks a valid session to the login page; only a 401 does
- Unknown `/api/...` paths return a JSON 404 instead of the SPA index page
- README: corrected API table (PATCH not PUT, missing tags/profile/avatar endpoints), deployment steps and env vars

## [2.2.0] - 2026-11-11

### Added
- Board topbar: round avatar button (uploaded avatar or first-letter placeholder) that opens the profile page, plus a logout icon button. On mobile the avatar sits on the title line; search and active tags move to the lines below.
- Profile page: new **Tags** card listing the user's tags with a **Manage** button that opens the tag manager (add/rename/delete).
- `GET /api/tags` endpoint returning the user's tag list.

### Changed
- `"Manage tags"`, username, `"Profile"` and `"Log out"` text buttons removed from the board topbar.
- `avatar` field added to the `/api/me`, `/api/login` and `/api/register` responses so the board can render the avatar without an extra request.
- The board re-reads the user (avatar, username) when returning from the profile page, so profile changes show up immediately.

## [2.1.1] - 2026-11-11

### Fixed
- Mobile: touching a card and swiping started a drag instead of scrolling the page. Cards no longer use `touch-action: none`, so native touch scrolling works again.
- Mobile: dragging now activates by **holding a card for 250 ms** (finger within 8 px); quick swipes scroll instead of dragging, and taps still open the edit modal.
- Mobile: once a drag was active, moving the finger immediately cancelled it (the browser's native pan gesture took over via `pointercancel`). The `TouchSensor` now suppresses `touchmove` while dragging, so the gesture stays with the app.
- Desktop: mouse drag activates instantly on click-move (4 px), as before - no hold required.

### Changed
- Drag & drop sensors replaced with `MouseSensor` + `TouchSensor`; the dragged card fades to 40% opacity and the drag preview animates in (fade + scale).

## [2.1.0] - 2026-10-18

### Added
- Profile page (`/profile`): change username, change password (current password required, minimum 8 characters), and upload a profile avatar (JPEG/PNG/WebP/GIF, max 5 MB).
- Avatars are stored server-side under cryptographically random filenames in a dedicated `avatars` Docker volume (`/avatars`) and served by an authenticated, content-type-whitelisted endpoint.

### Security
- Password change invalidates all other sessions of the user (the current device stays logged in).
- Avatar uploads are validated by magic bytes (not just the client-sent mimetype) and are rejected when content does not match the declared image type.
- Avatar delivery requires a session and sends `cache-control: private`.
- Migrated all `bcryptjs` calls from blocking `*Sync` variants to the async API (login, register, password change).
- Old avatar files are deleted only after the database update succeeds, so a failed update can never leave a user with a missing avatar.

## [2.0.1] - 2026-10-18

### Added
- `CHANGELOG.md` with versioning discipline (semver in `package.json`, dated English entries).

### Changed
- Package name corrected from `react-app` to `react-todo` (metadata only).

## [2.0.0] - 2026-10-18

### Added
- Multi-user todo board: three status columns (Planned / Started / Completed) with drag & drop within and across columns and manual reordering.
- Todos with title, description and due date; create, edit (modal) and delete.
- Per-user tag manager; multiple tags assignable per todo.
- Accounts: register / login / logout with bcrypt-hashed passwords and server-side cookie session tokens (expiry + automatic cleanup).
- Multi-user scoping: every todo, tag and session belongs to its user.
- Idempotent schema applied on every boot (`server/schema.sql`), mirrored by the Drizzle schema for typed queries.
- Mobile-responsive UI (used from a phone over Tailscale).
- README: tech stack, features, API reference, usage.
