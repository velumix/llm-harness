# llm-harness

A private, Tailscale-only LLM & shell harness running on an always-on Android phone (Pixel 7 Pro + Termux) with a Rust → WASM control portal hosted on GitHub Pages.

## Architecture

```text
llm-harness/
├── daemon/                  # Go + tsnet HTTPS backend + SQLite (runs on Android/Termux)
│   ├── main.go              # REST API, Tailscale WhoIs auth, WSS log broker
│   ├── store.go             # Pure-Go SQLite persistence (modernc.org/sqlite)
│   ├── android_cert.go      # Enables tsnet ListenTLS ACME certs on GOOS=android
│   └── build-android.ps1    # One-command ARM64 Android PIE build & SSH deploy
├── portal/                  # Rust -> WASM frontend (deploys to GitHub Pages)
│   ├── Cargo.toml
│   ├── index.html
│   └── src/lib.rs
└── .github/workflows/
    └── pages.yml            # Builds portal/ with Trunk and deploys to GitHub Pages
```

## Security Model
- The GitHub Pages site (`https://velumix.github.io/llm-harness/`) is static and holds **no credentials**.
- The phone daemon binds exclusively inside your private Tailnet (`https://harness-phone.<tailnet>.ts.net`) using `tsnet.Server.ListenTLS` (automatic Let's Encrypt certs).
- Every HTTP and WebSocket request is verified against `LocalClient.WhoIs` (`ALLOWED_EMAIL`) plus strict `Origin` checks.

## Build & Deploy Phone Daemon (Windows → Android ARM64)
```powershell
.\daemon\build-android.ps1 -Deploy
```
