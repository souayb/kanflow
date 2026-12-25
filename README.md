# Kanflow

A local-first Kanban task management application. Manage projects, columns, and tasks with drag-and-drop, time tracking, personal todos, AI-assisted task enhancement (via local [Ollama](https://ollama.com)), and per-project chat.

## Architecture

```
┌─────────────────────────────────────────────────────┐
│  Browser                                            │
│  React 19 + TypeScript + TailwindCSS v4             │
│  └── AI calls → Ollama :11434 (direct fetch)        │
└────────────────────┬────────────────────────────────┘
                     │ :3000 (Docker) / :3000 (dev)
          ┌──────────▼──────────┐
          │  Nginx (prod)       │  or  Vite dev server
          │  serves /dist       │
          └─────────────────────┘
                     │
          ┌──────────▼──────────┐
          │  Rust API (Axum)    │  :8080
          │  kanflow-server     │
          └──────┬──────┬───────┘
                 │      │
        ┌────────▼─┐  ┌─▼────────┐  ┌────────────┐
        │ Postgres │  │ MongoDB  │  │  Ollama    │
        │  :5432   │  │  :27017  │  │  :11434    │
        │ projects │  │ chat,cfg │  │ llama3.2   │
        └──────────┘  └──────────┘  └────────────┘
```

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, TypeScript, Vite 6, TailwindCSS v4 |
| Backend | Rust (Axum), sqlx + PostgreSQL, MongoDB |
| AI | Ollama (local, no API key needed) |
| Persistence | localStorage (projects with team metadata, tasks, per-project chat), Postgres + Mongo (API) |
| Containerization | Docker Compose |

---

## Prerequisites

### Docker path (recommended)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) or Docker Engine + Compose v2
- [Ollama](https://ollama.com/download) — only if running **outside** Docker

### Local dev path
- [Node.js](https://nodejs.org/) 22+
- [Rust](https://rustup.rs/) 1.88+ (`rustup update`)
- [Ollama](https://ollama.com/download)
- Docker (for Postgres + MongoDB only)

---

## Quick Start — Docker Compose

Everything runs in one command. The `ollama-pull` service automatically downloads the model on first start.

```bash
# 1. Clone and enter the repo
git clone <repo-url>
cd kanban

# 2. Copy and review environment variables
cp .env.example .env

# 3. Start all services (builds images on first run — takes a few minutes for Rust)
docker compose up --build

# Access points:
#   Frontend  →  http://localhost:3000
#   API       →  http://localhost:8080
#   Ollama    →  http://localhost:11434
#   Keycloak  →  http://localhost:8180  (admin console; app uses realm "kanflow")
```

### Development credentials (Keycloak)

Use **different** accounts for the Keycloak **admin console** (`master` realm) vs signing into the **Kanflow app** (`kanflow` realm).

| What | URL | Realm | Username | Password | Notes |
|------|-----|-------|----------|----------|--------|
| **Keycloak admin UI** | [http://localhost:8180](http://localhost:8180) | `master` | `admin` | `admin` | Manage realms, clients, users — set in `docker-compose.yml` (`KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD`). |
| **Kanflow app login** | [http://localhost:3000](http://localhost:3000) | `kanflow` | `demo` | `demo` | Normal user (`member` role), imported from `keycloak/kanflow-realm.json`. |
| **Kanflow app login** | [http://localhost:3000](http://localhost:3000) | `kanflow` | `admin` | `admin` | Elevated user (`admin` + `member` roles), same file — **not** the same account as Keycloak’s `master` admin unless you choose the same password by coincidence. |
| **Kanflow app login** | [http://localhost:3000](http://localhost:3000) | `kanflow` | `alex` | `kanflow` | Matches Postgres seed user Alex (`alex@example.com`); app id maps to seed UUID. |
| **Kanflow app login** | [http://localhost:3000](http://localhost:3000) | `kanflow` | `sam` | `kanflow` | Seed user Sam (`sam@example.com`). |
| **Kanflow app login** | [http://localhost:3000](http://localhost:3000) | `kanflow` | `jordan` | `kanflow` | Seed user Jordan (`jordan@example.com`). |

**Summary:** open the app at `:3000` and sign in with **`demo` / `demo`**, **`admin` / `admin`**, or **`alex` / `kanflow`** (same password for **sam** / **jordan**) in the **`kanflow`** realm. Use **`admin` / `admin`** on **`http://localhost:8180`** only for the **Keycloak** console (`master` realm).

These values are for **local development only**; change them for any shared or production deployment.

On subsequent starts (images already built):
```bash
docker compose up
```

To rebuild after code changes:
```bash
docker compose up --build frontend   # rebuild only frontend
docker compose up --build backend    # rebuild only backend
docker compose up --build            # rebuild everything
```

To stop and remove containers (volumes are preserved):
```bash
docker compose down
```

To also wipe all data volumes:
```bash
docker compose down -v
```

---

## Local Development (without Docker)

### 1. Start data stores

```bash
docker compose up postgres mongo ollama
```

### 2. Pull an Ollama model

```bash
ollama pull llama3.2
```

### 3. Backend

```bash
cd backend

# Copy and configure environment
cp ../.env.example .env   # or export vars in your shell

# Run (auto-applies migrations on startup)
cargo run
# API available at http://localhost:8080
```

### 4. Frontend

```bash
cd frontend

# Copy and configure environment
cp .env.example .env.local
# Edit .env.local if needed (defaults work with local Ollama on :11434)

# Install dependencies
npm install

# Start dev server (HMR enabled)
npm run dev
# App available at http://localhost:3000
```

---

## Environment Variables

### Root `.env` (backend + Docker Compose)

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `postgresql://kanflow:kanflow@localhost:5432/kanflow` | PostgreSQL connection string |
| `MONGO_URI` | `mongodb://localhost:27017` | MongoDB connection URI |
| `MONGO_DB` | `kanflow` | MongoDB database name |
| `KANFLOW_HOST` | `0.0.0.0` | API server bind host |
| `KANFLOW_PORT` | `8080` | API server port |
| `OLLAMA_MODEL` | `llama3.2` | Model for `ollama-pull` to download on first start |

### Frontend `frontend/.env.local`

| Variable | Default | Description |
|----------|---------|-------------|
| `VITE_OLLAMA_URL` | *(unset in dev)* | When unset, `npm run dev` uses same-origin `/ollama` (Vite proxy). Set `http://localhost:11434` only if you want the browser to call Ollama directly. |
| `VITE_OLLAMA_MODEL` | `llama3.2` | Model name for all AI features |

> **Note:** The Compose frontend image is built with `VITE_OLLAMA_URL=/ollama`. Nginx proxies `/ollama` to the `ollama` service so the browser does not need Docker host networking for the LLM.

### Ollama troubleshooting (Docker)

- **`ollama` unhealthy / `ollama-pull` never runs:** The published `ollama/ollama` image does not include `curl`. This repo’s healthcheck uses `ollama list` against the API instead. If the service was unhealthy before, run `docker compose up --build` after pulling the latest `docker-compose.yml`.
- **`POST /api/chat` returns 404:** Ollama often uses **404 for “model not found”**. Ensure `ollama-pull` completed (`docker compose logs ollama-pull`) or run `docker compose run --rm ollama-pull` / `ollama pull llama3.2` on the host. Match `VITE_OLLAMA_MODEL` / `OLLAMA_MODEL` to a pulled tag.

---

## Connect GitHub

Open **Integrations → GitHub → Connect** (or **Manage** for an existing connection). The connector has one repository slot for the Kanflow instance. Signing in to GitHub leaves your Kanflow account and current repository unchanged until you confirm the replacement.

- **Local GitHub CLI** — On a trusted single-user machine, sign in with `gh auth login --hostname github.com`. Run the backend directly with `KANFLOW_HOST=127.0.0.1`, Keycloak authentication, `GITHUB_CLI_EMAIL` set to your Kanflow account email and `FRONTEND_PUBLIC_URL` set to the exact local browser origin. Choose **Continue with GitHub CLI**, search the repository list and confirm. No GitHub App or token entry is needed. The server runs `gh api` under its own OS user and stores the GitHub account ID and Kanflow subject instead of an access token. Only that local login can sync or manage the CLI connection. Switching CLI accounts pauses synchronization. Disconnecting leaves the CLI signed in. Keep this option disabled on shared machines and servers.
- **Existing GitHub App** — Set `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET` and optionally `GITHUB_APP_SLUG` on the backend. Install the app on the repositories you want to use.
- **New private GitHub App** — Set `GITHUB_APP_SETUP=true` and restart the backend. A Keycloak administrator can select **Set up GitHub sign-in** and approve [GitHub's registration form](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest). Choose a unique name. Return to Kanflow and open **Install or manage repository access**. Install on selected repositories. The registration requests write access to contents, issues and pull requests. The setup option disappears after registration.
- **Personal token** — Choose **Use a personal access token** and enter a fine-grained token, owner and repository. Token setup also works without a registered app.

Set `FRONTEND_PUBLIC_URL` to the exact browser origin and `GITHUB_APP_CALLBACK_URL` to the browser-accessible backend route `/api/v1/integrations/github/callback`. With Compose, the frontend proxies that route. With separate development servers, use the backend port for the callback. Keep both URLs stable across restarts. Protect PostgreSQL and backups because they contain the connection token and, for in-app registration, the OAuth client secret. Environment credentials take precedence.

For GitHub App connections, select **Sign in with GitHub**, approve access, then choose the repository and confirm within ten minutes in the same tab. In-progress authorizations are held in memory on a single API instance. If a token expires, sign in again. Projects v2 requires additional project permissions. **Disconnect GitHub** stops synchronization and revokes the connected GitHub App user token. It leaves the app registration intact.

## Changing the AI Model

Any model available in the [Ollama library](https://ollama.com/library) can be used.

**With Docker Compose:**
```bash
OLLAMA_MODEL=mistral docker compose up --build frontend
```

**Locally:**
```bash
ollama pull mistral
# Set VITE_OLLAMA_MODEL=mistral in frontend/.env.local
npm run dev
```

Recommended models by use case:

| Model | Size | Best for |
|-------|------|----------|
| `llama3.2` | 2GB | Balanced — default |
| `mistral` | 4GB | Stronger reasoning |
| `qwen2.5` | 4GB | Code + structured JSON |
| `gemma3` | 5GB | Concise outputs |

---

## GPU Acceleration (Ollama)

Uncomment the `deploy` section in `docker-compose.yml` under the `ollama` service:

```yaml
ollama:
  # ...
  deploy:
    resources:
      reservations:
        devices:
          - driver: nvidia
            count: all
            capabilities: [gpu]
```

Requires [nvidia-container-toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/install-guide.html).

---

## API Endpoints

Base URL: `http://localhost:8080`

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Health check — returns `200` even without databases |
| `GET` | `/api/v1/projects` | List all projects |
| `POST` | `/api/v1/projects` | Create a project `{ name, description }` |
| `GET` | `/api/v1/projects/:id/chat` | List chat messages for a project |
| `POST` | `/api/v1/projects/:id/chat` | Append a chat message |
| `GET` | `/api/v1/config` | Get app config document (MongoDB) |
| `PUT` | `/api/v1/config` | Update app config document |
| `POST` | `/api/v1/blobs` | Store an unstructured blob (MongoDB) |

The API returns `503` for any route that requires a database when that database is not connected — it never crashes on startup.

---

## Running Tests

### Frontend

```bash
cd frontend
npm test          # run once
npm run test:watch  # watch mode
```

### Backend

```bash
cd backend
cargo test
```

Contract tests in `backend/crates/kanflow-server/tests/http_contract.rs` run without live databases (they use the test router).

---

## Project Structure

```
kanban/
├── docker-compose.yml        # All services: postgres, mongo, ollama, backend, frontend
├── .env.example              # Root env vars (backend + compose)
│
├── backend/
│   ├── Dockerfile
│   ├── Cargo.toml            # Workspace root
│   ├── migrations/           # sqlx SQL migrations (applied on startup)
│   └── crates/
│       └── kanflow-server/
│           ├── src/
│           │   ├── main.rs   # Entrypoint — connects DBs, runs migrations
│           │   ├── app.rs    # Router + CORS
│           │   ├── config.rs # ServerConfig from env
│           │   ├── state.rs  # AppState (PgPool + MongoDB)
│           │   ├── handlers/ # HTTP handlers (health, projects)
│           │   └── mongo_store.rs  # MongoDB handlers (chat, config, blobs)
│           └── tests/
│               └── http_contract.rs
│
└── frontend/
    ├── Dockerfile
    ├── nginx.conf            # SPA routing + asset caching
    ├── .env.example          # Frontend env vars
    ├── vite.config.ts
    ├── package.json
    └── src/
        ├── App.tsx           # Root — view routing
        ├── AppContext.tsx    # Global state (React Context + localStorage)
        ├── types.ts          # All TypeScript types
        ├── constants.ts      # Mock seed data
        ├── lib/
        │   ├── ai.ts         # Ollama client (enhanceTask, chat, SMART, summary)
        │   └── utils.ts      # cn, formatDate, avatar helpers
        └── components/
            ├── Layout.tsx
            ├── KanbanView.tsx
            ├── DashboardView.tsx
            ├── TaskModal.tsx
            ├── ReportingView.tsx
            ├── PersonalTodoView.tsx
            ├── TimeKeepingView.tsx
            ├── TeamChatDock.tsx    # Channels, DMs, Kanflow AI (localStorage)
            ├── ProfileDropdown.tsx
            ├── DashboardCustomizer.tsx
            └── Avatar.tsx          # Offline initials avatar
```

---

## Design System

The UI follows a Meta Store-inspired design system documented in [`DESIGN.md`](./DESIGN.md). Key tokens are defined as CSS custom properties in `frontend/src/index.css` under `@theme`.

All fonts are system fonts (`Helvetica Neue`, `Helvetica`, `Arial`) — no external font requests, fully offline-capable.

## Calendar

Choose **New event** for the selected date, double-click a date in Month, or click an empty slot in Week or Day. The all-day row creates an all-day event. The last day is inclusive. Open a Kanflow event in the agenda or timeline to edit or delete it. PostgreSQL stores these personal events under your signed-in account. Connected calendars remain read-only. Use Keycloak authentication for separate accounts, since unauthenticated development mode shares one identity.

Open **Calendar → Add calendar** to show read-only events beside Kanflow deadlines. Switch between Month, Week and Day without losing the selected date. Select a day to see its agenda. Week and Day use local time and keep all-day events and deadlines above the hourly schedule. The project filter applies to tasks. **Export tasks** downloads deadlines separately. Opening Calendar restores saved sources after a reload. Use the × beside a source to forget it. Refresh reloads the visible month, and removing a source leaves the original calendar unchanged.

- **On this Mac** works on macOS 14+ with a native backend. Sync any iCloud, Google or Exchange accounts in Apple Calendar first. Run `backend/calendar-macos/build.sh` from the repository root with Xcode command line tools installed. Start the API with Keycloak, `KANFLOW_HOST=127.0.0.1`, `KANFLOW_CALENDAR_HELPER=$PWD/backend/target/kanflow-calendar` (absolute path from repository root), `KANFLOW_CALENDAR_EMAIL` set to the signed-in user's email and `FRONTEND_PUBLIC_URL` set to the exact local frontend origin, such as `http://localhost:5188`. Use a separate API port and a trusted single-user Mac. macOS requests full calendar access for reading. Choose a calendar in the native window. Only titles, times and all-day flags for the requested range are returned. PostgreSQL stores the calendar identifier and display name against the signed-in Keycloak subject until removed. Event contents are fetched on demand. Revoke OS access in Privacy & Security → Calendars.
- **Google Calendar** reads the primary calendar. Enable Calendar API and register a web OAuth client with your frontend origin in Google Cloud. Set `VITE_GOOGLE_CALENDAR_CLIENT_ID`. Allow the `calendar.events.readonly` scope and add test users if required by your consent screen.
- **Microsoft Outlook** reads the default calendar. Register a Microsoft Entra single-page application with the redirect URI at your frontend origin plus `/calendar-auth.html` (for example `http://localhost:5188/calendar-auth.html`). Enable delegated Microsoft Graph `Calendars.ReadBasic` and set `VITE_MICROSOFT_CALENDAR_CLIENT_ID`.
- **Import .ics file** stores the full snapshot in browser IndexedDB, scoped to the signed-in account, and reads it locally in a worker. Use a trusted browser profile. Removing the source deletes the snapshot. Files are limited to 5 MB and large recurrence expansions are bounded. Import a fresh copy for changes.

Direct sign-in options appear when the corresponding public client ID is configured. Put IDs in `frontend/.env.local` for Vite or the root `.env` for Compose. Restart Vite or rebuild the frontend image after changes. Never put secrets in Vite settings. Direct Google and Microsoft sign-in uses tab session storage to survive reloads. Microsoft attempts silent renewal. You may need to sign in again after closing the tab, signing out or losing provider access. Google requires sign-in again when its access token expires.
