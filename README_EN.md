# PoE2 Market Atlas

> **[中文](./README.md) | [English](./README_EN.md)**

A full-stack **Path of Exile 2 (PoE2)** market analytics, currency arbitrage, crafting EV simulator, and Trade2 userscript workbench. Built with **Node.js 22 built-in SQLite (`node:sqlite`) + Express + React 19 + Tailwind CSS v4**, ready for local self-hosting, Docker deployment, and live browser ingestion via Tampermonkey.

---

## Key Features

### 1. Cross-Currency Arbitrage Radar
- Scans both **bidirectional (Bid/Ask)** and **triangular currency arbitrage cycles** (e.g. `Divine → Exalted → Chaos → Divine`).
- Configurable starting capital, Faustus Gold tax multiplier, and minimum liquidity (sample count) threshold.
- Calculates net profit, ROI, total Gold cost, and **Net Profit per 10k Gold**, with one-click copy of optimal exchange ratios.

### 2. Endgame Crafting EV Calculator
- Ships with PoE2 endgame crafting presets (Dualstring Bow, Expert Hexer's Robe, +3 All Skills Solar Amulet) and supports full custom stage editing.
- Supports both **Retry Step** and **Brick & Reset to Stage 1** failure rules, running a 2,000-trial deterministic Monte Carlo simulation to compute **Expected Value (EV)**, **P50**, and **P90 safe budget**.
- Automatically links to live market prices and outputs a clear **Craft vs. Buy** verdict alongside a cumulative hit-probability curve.

### 3. Pinnacle Bossing ROI Tracker
- Tracks all 6 PoE2 Pinnacle encounters (King in the Mists, Xesht, The Arbiter of Ash, Simulacrum, Olroth, and The Trialmaster).
- Aggregates ticket/fragment costs against weighted drop-pool expected revenue to compute per-run net EV, break-even thresholds, and estimated hourly profit.
- Automatically flags **Negative EV / Ticket Inversion** warnings in crimson whenever ticket inflation pushes expected profit below zero.

### 4. Market Spike & Price Alert Monitor
- Computes **1h / 4h / 24h** price movements from `price_snapshots` with filters for time window, direction, minimum change percentage, sample count, and category, plus interactive price history charts.
- Full CRUD management for custom price alerts (`below` / `above`) with live cross-currency evaluation and automatic trigger highlighting.
- Includes a one-click **Load Mock Market Data** action in the toolbar to immediately populate realistic PoE2 prices, snapshots, and alerts on an empty database.

### 5. Hosted Trade2 Tampermonkey Helper (`/atlas-helper.user.js`)
- Matches `https://www.pathofexile.com/trade2*` across both standard item searches and Bulk Exchange currency pages.
- **Auto-Pricing (`POST /api/helper/lookup`)**: Batch-queries main site averages and 24h changes; highlights listings ≥ 12% below average in green and ≥ +15% 24h spikes in amber, with inline **Alert** and **Analyze** actions.
- **Listing Ingestion (`POST /api/helper/ingest`)**: Floating bottom-right HUD syncs visible listings to the server, where a **trimmed median filter strips the lowest 20% price-fixers and highest 10% outliers** before updating `market_items` and recording `price_snapshots`.
- **Safe DOM Construction**: Built strictly with `document.createElement` and `textContent` (zero `innerHTML`).

---

## Quick Start

### Requirements
- **Node.js `>= 22.18.0`** (uses built-in `node:sqlite` and native TypeScript execution with zero native C++ build steps)

### Local Development

```bash
git clone <your-repo-url>
cd poe2-market-atlas
npm install
cp .env.example .env
npm run dev
```

Visit `http://localhost:3000` and click **Load Mock Data (载入仿真行情)** to populate sample PoE2 data immediately.

### Production Build & Run

```bash
npm run lint
npm run build
NODE_ENV=production npm start
```

---

## Environment Variables

Configure via `.env` or your hosting platform's secret manager:

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `3000` | HTTP server port |
| `ATLAS_INGEST_TOKEN` | No | Empty (local debug mode) | Write-protection token. When set, all write endpoints require the `X-Atlas-Token` header |
| `ATLAS_DB_PATH` | No | `./data/market-atlas.db` | Local SQLite database file path |
| `APP_URL` | No | — | Deployed public origin (added to CORS origin allowlist) |

---

## Docker Deployment

The repository includes a multi-stage `Dockerfile` based on `node:22-alpine`, running as a non-root user with a `/api/config` health check:

```bash
docker build -t poe2-market-atlas .

docker run -d \
  --name poe2-market-atlas \
  -p 3000:3000 \
  -e ATLAS_INGEST_TOKEN="change-me-to-a-strong-token" \
  -v poe2_atlas_data:/app/data \
  poe2-market-atlas
```

---

## Tampermonkey Userscript Setup

1. Install the [Tampermonkey](https://www.tampermonkey.net/) browser extension.
2. Open your deployed site and click **Install Userscript** in the top bar (or navigate directly to `https://<your-domain>/atlas-helper.user.js`).
3. Visit `https://www.pathofexile.com/trade2` — the floating HUD in the bottom-right corner automatically targets your deployment URL.
4. Enter your `ATLAS_INGEST_TOKEN` in the HUD if write authentication is enabled on the server, then toggle auto-tagging or click sync.

---

## API Reference

| Method & Route | Auth | Description |
| :--- | :--- | :--- |
| `GET /atlas-helper.user.js` | Public | Hosted Tampermonkey userscript pre-bound to current origin |
| `GET /api/external/leagues` | Public | Fetches live active PoE2 leagues from `poe.ninja` |
| `POST /api/market/sync-live` | Write Token | Syncs live PoE2 Currency, Ritual/Omens, Fragments, Essences, Soul Cores, Breach, Delirium & Expedition prices + sparkline snapshots from `poe.ninja` |
| `GET /api/market?league=...` | Public | Aggregated market items, live rates, source metadata, and league stats |
| `GET /api/market/history?league=...&item=...` | Public | Chronological snapshot series for an item |
| `POST /api/market/seed-mock` | Write Token | Seeds realistic PoE2 mock items, snapshots, and alerts |
| `GET / POST / PATCH / DELETE /api/alerts` | Write Token on mutations | Manage price alert rules with live trigger status |
| `POST /api/helper/lookup` | Public (CORS) | Batch lookup average price, 24h change, and alert status |
| `POST /api/helper/ingest` | Write Token (CORS) | Trimmed-median ingestion (drops bottom 20% & top 10%) |
| `POST /api/helper/alerts` | Write Token (CORS) | Create a price alert directly from a Trade2 listing |

---

## License

Released under the [MIT License](./LICENSE).
