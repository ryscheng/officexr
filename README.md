# OfficeXR

A 3D virtual office with real-time presence, proximity voice chat, and per-office characters. Offices are rendered in the browser from maps authored in the studio.

## Features

- **Google sign-in** — users sign in with Google; sessions live in Postgres and only emails or domains in the `login_allowlist` table may sign in
- **Real-time presence** — players see each other move via a WebSocket realtime server (`@officexr/realtime-server`)
- **World renderer** — offices render the studio map through `@officexr/world` (react-three-fiber + Rapier physics)
- **Characters** — each user picks a world character per office; the choice is stored server-side
- **Office chat** — text chat synced over the realtime channel
- **Proximity voice chat** — Jitsi as a Service (JaaS) rooms that form when players are near each other
- **Studio** — map, room, object, character and debug editors (`@officexr/studio`)

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Web framework | Vite + React 19 |
| 3D rendering | Three.js via react-three-fiber, Rapier physics |
| Realtime | WebSocket server (`ws`) |
| Database | Postgres (schema in `supabase/migrations`), read server-side via `pg` |
| Identity | Google sign-in, Postgres-backed sessions |
| Voice chat | Jitsi as a Service (JaaS) |
| Package manager | pnpm workspaces |

## Project Structure

```
officexr/
├── packages/
│   ├── web/              # @officexr/web — office app (React SPA)
│   ├── server/           # @officexr/server — web backend: /api, Google sign-in, realtime
│   ├── world/            # @officexr/world — renderer, physics, bots, maps/rooms
│   ├── studio/           # @officexr/studio — authoring editors
│   ├── studio-server/    # @officexr/studio-server — studio backend: /api, /models, /mcp, SPA
│   ├── sdk/              # @officexr/sdk — headless game state + realtime protocol
│   ├── core-refactor/    # @officexr/core-refactor — stack factory, office session, voice
│   └── realtime-server/  # @officexr/realtime-server — WebSocket relay + WsChannel
├── supabase/migrations/  # SQL migrations (applied with `pnpm db:migrate`)
├── tests/playwright/     # Playwright e2e specs
├── pnpm-workspace.yaml
└── package.json          # Root scripts
```

## Getting Started

### Prerequisites

- Node.js 22+
- pnpm (`npm install -g pnpm`)
- A Postgres database (e.g. a Supabase project or `supabase start` locally)
- A [JaaS](https://jaas.8x8.vc) account (for proximity voice chat)

### Installation

```bash
pnpm install
```

### Environment Variables

Copy and fill in `packages/server/.env.example`. `pnpm dev` reads it from `packages/web/.env`;
`pnpm --filter @officexr/server start` reads only the process environment:

```bash
cp packages/server/.env.example packages/web/.env
```

```env
SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
OFFICEXR_DEV_USER_LOGIN=you@example.com   # `pnpm dev` only; signs every request in as this user
OFFICEXR_DEV_USER_NAME=You                # `pnpm dev` only
# Production sign-in (`start` refuses to boot without all four):
# GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
# GOOGLE_CLIENT_SECRET=your-client-secret
# SESSION_SECRET=a-long-random-string     # signs the session cookie
# PUBLIC_URL=https://officexr.example.com # redirect URI: ${PUBLIC_URL}/auth/google/callback
# FRONTEND_ORIGINS=https://app.example.com # optional; see "Sign-in"
# COOKIE_DOMAIN=example.com                # optional; see "Sign-in"
VITE_JAAS_APP_ID=your-jaas-app-id                # public; served to browsers at /config.js
OFFICEXR_JAAS_API_KEY_ID=your-jaas-api-key-id    # server-only
OFFICEXR_JAAS_PRIVATE_KEY=your-jaas-private-key-base64  # server-only; PEM (\n escapes) or base64 of the PEM
```

### Voice (JaaS)

The backend signs each signed-in user's JaaS JWT at `GET /api/offices/:id/voice-token` (1-hour tokens; the
client refreshes before joining a call once a token is near expiry). The private key and API key id are
server-only env and are never served at `/config.js`; only the public `VITE_JAAS_APP_ID` is. Voice is on when
`/config.js` has the app id and the endpoint returns a token. `VITE_JAAS_API_KEY_ID` / `VITE_JAAS_PRIVATE_KEY`
are still read as a deprecated fallback for one release; set the `OFFICEXR_JAAS_*` names instead.

### Sign-in

Production signs users in with Google (create a Web application OAuth client and add
`${PUBLIC_URL}/auth/google/callback` as an authorized redirect URI). Only emails or
domains in the `login_allowlist` table may sign in; manage it with SQL (values lowercase).
When `PUBLIC_URL` is https the session cookie is Secure, so the TLS terminator in front of
the server must send `X-Forwarded-Proto: https`, or login loops back to Google:

```sql
insert into login_allowlist (kind, value) values ('domain', 'example.com');
insert into login_allowlist (kind, value) values ('email', 'someone@gmail.com');
```

To serve the SPAs from other origins, set `FRONTEND_ORIGINS` to their comma-separated exact origins
(`https://app.example.com`, no path), or https wildcards like `https://*.officexr.pages.dev` whose `*` matches
exactly one DNS label (Cloudflare Pages preview and branch URLs); the first entry must be exact. They may then call the API with credentials and pass an absolute
`?next=` on one of them to `/auth/google`; the first origin is the default landing page and where
`login_error` redirects go. Unset means same-origin only. The frontends must be same-site with
`PUBLIC_URL` (same registrable domain), because the session cookie is `SameSite=Lax`. Set `COOKIE_DOMAIN`
(e.g. `example.com`, a domain `PUBLIC_URL`'s host is on or under) to share the cookie across subdomains.
Turning it on signs existing users out once; the server clears the old host-only cookie on the next sign-in or sign-out.

For local development the `OFFICEXR_DEV_USER_*` variables skip Google entirely.

### Calendar and Slack (optional)

Both integrations are off until their server-only env is set. Neither needs a new app for players: people sign in with
Google as before, and a workspace admin installs one Slack app.

```env
# Google Calendar status: the Google sign-in settings above, plus
CALENDAR_ENCRYPTION_SECRET=a-long-random-string   # at least 16 characters; encrypts stored refresh tokens
# Slack pings and statuses:
SLACK_BOT_TOKEN=xoxb-...                          # the installed app's bot token
SLACK_SIGNING_SECRET=...                          # the app's signing secret
```

Both also need `PUBLIC_URL` and `SESSION_SECRET` (Google sign-in must be configured).

**Calendar.** A signed-in user opts in under Settings, Integrations, Connect. The server asks Google for the read-only
free/busy scope `https://www.googleapis.com/auth/calendar.freebusy` with offline access. It never reads event titles or
attendees. The refresh token is stored AES-256-GCM encrypted (key derived from `CALENDAR_ENCRYPTION_SECRET`, bound to the
login) in `calendar_links` (migration `025_calendar_links.sql`). Disconnect deletes the row and revokes the token. The
server computes "busy until" or "free until" over the next 8 hours, caches it per login for 3 minutes and adds it to the
desk-claims payload as `calendar: { busy, until }`. A frozen avatar then shows "In a meeting until 15:00" or "Free until
16:00" in the viewer's own time zone, else "Away".

Owner setup in Google Cloud Console (the project that holds the sign-in client):
1. Under Google Auth Platform, Data Access, add the scope `.../auth/calendar.freebusy`. Enable the Google Calendar API.
2. Add `${PUBLIC_URL}/auth/google/calendar/callback` to the OAuth client's authorized redirect URIs.
3. The consent screen needs the scope listed; an Internal app (one Workspace) needs no verification.

**Slack.** See [`docs/slack/README.md`](docs/slack/README.md). A frozen person's card gets a Ping button; the server sends
them a Slack DM with "Open office" and "I'll be there in 5" buttons. The reply reaches the pinger in the office chat (or by
Slack DM if they left). Pings are limited to one per sender and target per 2 minutes. With the `users.profile:read` scope,
a frozen tag shows the person's Slack status when they have no calendar status.

### Database

The web server reads Postgres directly; the browser makes no database calls.
The web server runs migrations with `pnpm db:migrate` (reads `SUPABASE_DB_URL` from the shell environment, not `packages/web/.env`); run it before
`pnpm --filter @officexr/server start`.

### Run

```bash
pnpm dev   # web dev server at http://localhost:5173, with the API and realtime in-process
```

`pnpm dev` mounts the backend (`@officexr/server`) and its own realtime office in the
Vite dev server, so it no longer shares an office with `pnpm bots:start` or the studio.

In production the backend is one process, `pnpm --filter @officexr/server start`:

- `PORT` (default 4173) serves `/api/*`, `/auth/*`, `/config.js`, `/models/*`, the realtime
  `/health` and `/rooms/:id/sessions`, and the `/ws` WebSocket. It serves no SPA (`GET /`
  is a 404); host `packages/web/dist` separately.
- `ADMIN_PORT` (default 8787) serves only `PUT /admin/world-constants`, guarded by
  `OFFICEXR_REALTIME_ADMIN_TOKEN`; keep it off the public network. The default clashes with a
  locally running realtime CLI or `pnpm bots:start`, so set `ADMIN_PORT` to run both.
- It refuses to boot without valid Google sign-in config.

Both backends run their TypeScript sources on plain Node (>= 22.18; Node's built-in type
stripping, plus the extension-resolving hook in `packages/server/ts-hooks.mjs`), so a
production image needs neither tsx/esbuild nor pnpm at runtime. After the full install,
bake and builds, swap the dev tree for the backends' production dependencies:

```bash
rm -rf node_modules packages/*/node_modules
pnpm install --prod --frozen-lockfile --offline \
  --filter @officexr/server... --filter @officexr/studio-server...
# and run them without pnpm:
(cd packages/server && node --import ./ts-hooks.mjs src/main.ts)
(cd packages/studio-server && node --import @officexr/server/ts-hooks src/main.ts)
```

That install leaves out every devDependency (vite, esbuild, vitest, the `supabase` CLI, …)
and the web/studio front-end packages, and keeps the build outputs the backends serve
(`packages/studio/dist`, `packages/studio/public/models`, `packages/world/baked-layouts`).
It does not cover `pnpm db:migrate` (the `supabase` CLI, a devDependency of `@officexr/web`)
or `pnpm --filter @officexr/world bots:start` (still runs on tsx); run those from an image or
stage that has the full install.

The studio backend is a separate process, `pnpm --filter @officexr/studio-server start`
(after `pnpm --filter @officexr/studio build`):

- `PORT` (default 5174) serves the studio SPA at `/studio/` (`/` redirects there), read/write `/api/*`, `/models/*` and `/mcp`,
  and proxies `/health` and `/ws` like `PUBLIC_PORT`. It is unauthenticated; keep it inside the
  cluster.
- `PUBLIC_PORT` (default 5175) serves `/api/*` and `/models/*`, and proxies `/health` and the
  `/ws` WebSocket to `REALTIME_SERVER_TARGET` (default `http://127.0.0.1:8787`). Every request and
  `/ws` upgrade needs the web backend's sign-in session for a login on `studio_allowlist`
  (401 without a session, 403 when not allowed); `GET /api/me` returns `{ login, name }`.
  It reads the session with the web backend's `SESSION_SECRET`, `SUPABASE_DB_URL` and `COOKIE_DOMAIN`,
  which must match it; the whole process refuses to start without the first two. `FRONTEND_ORIGINS` allowlists the
  studio SPA's origin for credentialed CORS; its first origin sets whether the cookie is Secure and must be
  on or under `COOKIE_DOMAIN`. A studio user must be on both `login_allowlist` (to sign in) and
  `studio_allowlist` (lookups are cached for 60 s):

  ```sql
  insert into studio_allowlist (kind, value) values ('email', 'someone@example.com');
  ```

  `admin_allowlist` (same shape) lists who may authorize MCP clients:

  ```sql
  insert into admin_allowlist (kind, value) values ('email', 'someone@example.com');
  ```

  The public port also serves an MCP OAuth server (`/.well-known/oauth-authorization-server`, `/authorize`,
  `/token`, `/register`, `/revoke`) when both `STUDIO_PUBLIC_URL` (this port's external origin, e.g.
  `https://officexr-studio-api.karibalabs.co`; tokens are issued for `${STUDIO_PUBLIC_URL}/mcp`) and
  `OFFICEXR_WEB_PUBLIC_URL` (the web backend's `PUBLIC_URL`) are set, each as a plain origin; with neither it is off,
  and with only one the process refuses to start. Admins sign in through the web backend's `/auth/google`, so its
  `FRONTEND_ORIGINS` must include `STUDIO_PUBLIC_URL` for the sign-in to return to `/authorize`. With the OAuth server on, the public port also serves the studio MCP at `/mcp`,
  reachable only with a bearer token issued to an `admin_allowlist` login (no session cookie needed).
  `OFFICEXR_WEB_PUBLIC_URL` is also the issuer of the web backend's preview tokens (see "Cloudflare Pages"), so with
  it set, and the same `SESSION_SECRET`, the public port accepts them in place of the session cookie.

## Building

```bash
pnpm build                  # outputs the SPA to packages/web/dist/
```

### Cloudflare Pages

Host the SPA on Pages with the backend on another origin. Git-integration settings:

- Build command `pnpm build:pages` (web app at `/`, studio at `/studio/`), output directory `packages/web/dist`.
- Environment variables `NODE_VERSION=22`, `PNPM_VERSION=10.33.0`, `VITE_API_ORIGIN=https://api.example.com`
  (the backend's origin; unset means same-origin; see `packages/web/.env.example`),
  `VITE_ASSET_BASE_URL=https://officexr-assets.oso.xyz` (where the studio loads models and baked layouts from), and
  `VITE_STUDIO_API_ORIGIN=https://studio-api.example.com` (the studio backend's public port, which the studio calls
  with credentials for its API, realtime and in-browser bake; unset means same-origin and no sign-in gate).

The studio's Debug mode then loads baked layouts from that CDN, which can be up to 5 minutes stale.
`build:pages` copies the whole studio `dist`, so `dist/studio/models` ships unused (ponytail: trim it if Pages size limits bite).
Without `VITE_ASSET_BASE_URL` the Pages studio gets HTML for every model. With `VITE_STUDIO_API_ORIGIN` set, the
studio asks signed-out users to sign in through the web backend, so the studio backend must list the Pages origin in
its frontend origins, and `VITE_API_ORIGIN` must be set too since the sign-in link points at it.

The backend must allow the Pages origin as a frontend origin (CORS and sign-in `next`) and set
`OFFICEXR_ASSET_BASE_URL`, since it doesn't serve `/baked-layouts/*` itself. To let preview deployments
call the API too, add `https://*.<project>.pages.dev` to the web backend's `FRONTEND_ORIGINS`. A `pages.dev`
preview is cross-site with the backend, so the `SameSite=Lax` session cookie never reaches it. Instead, a sign-in
returning to an allowlisted origin outside `COOKIE_DOMAIN` (or `PUBLIC_URL`'s host without one) gets a 10-minute
JWT in the URL fragment (`#officexr_token=…`), signed with a key derived from `SESSION_SECRET`. The web SPA keeps
it in `sessionStorage` and sends it as `Authorization: Bearer`; once it expires, the user signs in again. The
studio does the same with its studio API (and puts the token in the `/ws` query string, since a WebSocket can't carry
headers). The studio backend verifies it with the web backend's `SESSION_SECRET` and its `PUBLIC_URL` as the issuer,
which it reads from `OFFICEXR_WEB_PUBLIC_URL` (so its MCP OAuth server must be on), and treats it like a session
cookie: the login must be on `studio_allowlist`. For a studio preview, also add `https://*.<project>.pages.dev` to the
studio backend's `FRONTEND_ORIGINS`. Files the studio's 3D loaders fetch from the studio API (baked layouts, and
models when baking in the browser) don't carry the token, so on a preview they still fail (ponytail: they'd need a
token-carrying loader). The `/ws` connection keeps the token it opened with, so reconnects after it expires fail until
the user signs in again.

## License

MIT
