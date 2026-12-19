# llm-harness

A private, Tailscale-only LLM & Termux shell harness running on an Android phone (Pixel 7 Pro) with a Vite + React + TypeScript + Tailwind CSS Mission Control portal hosted on GitHub Pages.

## Architecture

```text
llm-harness/
├── daemon/                  # Go + tsnet HTTPS backend + SQLite (runs on Android/Termux)
│   ├── main.go              # REST API, Tailscale WhoIs auth, WSS log broker
│   ├── store.go             # Pure-Go SQLite persistence (modernc.org/sqlite)
│   ├── android_cert.go      # Enables tsnet ListenTLS ACME certs on GOOS=android
│   └── build-android.ps1    # One-command ARM64 Android PIE build & SSH deploy
├── portal/                  # Vite + React + TypeScript + Tailwind CSS Mission Control UI
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts       # Port 8080 dev/preview + /llm-harness/ base path for Pages
│   ├── vitest.config.ts     # Vitest + jsdom + React Testing Library setup
│   ├── eslint.config.js     # ESLint 9 flat config (TS + React Hooks + Refresh)
│   └── src/
│       ├── main.tsx         # React entrypoint
│       ├── App.tsx          # Responsive Mission Control shell + resizable split view
│       ├── api.ts           # Typed daemon REST + WebSocket client
│       ├── store.tsx        # App state, WSS streaming, polling & keyboard shortcuts
│       └── components/      # TopBar, ActivityRail, JobSidebar, Scratchpad, Terminal, Plugins, Telemetry, Modals
└── .github/workflows/
    └── pages.yml            # Runs lint, test, and Vite build in portal/ and deploys to GitHub Pages
```

## Security Model
- The GitHub Pages site (`https://velumix.github.io/llm-harness/`) is static and holds **no credentials**.
- The phone daemon binds exclusively inside your private Tailnet (`https://harness-phone.<tailnet>.ts.net`) using `tsnet.Server.ListenTLS` (automatic Let's Encrypt certs).
- Every HTTP and WebSocket request is verified against `LocalClient.WhoIs` (`ALLOWED_EMAIL`) plus strict `Origin` checks.

## Local Portal Development (Port 8080)
```bash
cd portal
npm install
npm run dev          # Hot-reload Vite server on http://localhost:8080
npm run typecheck    # Strict TypeScript check
npm run lint         # ESLint 9 check
npm run test         # Vitest + React Testing Library suite
npm run build        # Production build to portal/dist/
```

## Build & Deploy Phone Daemon (Windows → Android ARM64)
```powershell
.\daemon\build-android.ps1 -Deploy
```
