# AIO Testing App

Cross-platform **Local Web App** (Windows & macOS) untuk perekaman langkah otomasi web, pengujian Playwright, API testing, BDD/Gherkin export, dan reporting.

## Quick Start
```bash
npm install
npx playwright install chromium   # sekali saja di tiap mesin
npm run build
npm start                         # buka http://127.0.0.1:4170
```

## Struktur Monorepo
- `packages/shared` — Shared types, `call_scenario` expander, exploratory status, variable interpolation, 10 device emulation presets, `.aio-testing` bundle, BDD/Gherkin generator.
- `packages/server` — Express API, `node:sqlite` (WAL) + JSON backup + folder mirror, Playwright Runner & Recorder, Extension WS server (`127.0.0.1:8765`), API Runner (SSRF-guarded), Playwright Exporter, HTML/PDF Report generator.
- `packages/web` — React 19 + Vite + Zustand + Lucide IDE.
- `packages/extension` — Chrome Extension Manifest V3 companion (`Load unpacked` via `chrome://extensions`).
