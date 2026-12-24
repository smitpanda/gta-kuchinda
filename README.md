# GTA: Kuchinda — Shri Annapurna Edition

Playable React + Vite + Three.js (WebGL) open-world delivery game set in **Kuchinda, Sambalpur, Odisha (768222)**.

## Features

- **Data-Driven 3D Kuchinda World (`src/data/kuchinda_places.json`)**:
  - **58 places** including Shri Annapurna Sweets and Snacks (2 upper-floor shutters immediately left of Bindal Tyres and Lubricants on Kusmi Road), Rajiv Gandhi Chowk, Pancha Mukhi Chowk, Mandir Chowk, NAC Chowk, banks, hotels, petrol pumps, hospitals, court, bus stand, college, `spot_49`, **Kalu Field** (open drift ground), **Kuchinda Forest** (radius-culled low-poly trees), and **Tuta Hua Jhulta Steel Bridge** (broken suspension bridge with steel towers, snapped cables, and splash/respawn gap).
  - **5 water bodies**, **2 solid bridges with railings**, and **20 narrow residential shortcuts** (bikes, cycles, and compact cars can cut through; large SUVs restricted where `allowLargeCars: false`).
- **8 Drivable Vehicles**: Hero Splendor, Honda Activa, Bicycle (Cycle), Maruti Suzuki Swift Dzire, Maruti Suzuki Alto, Tata Safari, Mahindra XEV 9S, and Bajaj Dominar 400 — all parked right outside Shri Annapurna's packed dispatch zone.
- **Delivery Mode & Free Roam**:
  - Random orders with Odia customer names, countdown timer, cash (`₹`), fast-delivery tips, and **Delivery Streak bonuses**.
  - **Hunger / Energy bar** drains in both modes; refill exclusively at **Shri Annapurna Sweets and Snacks** (Chai, Idli, Biri Bara, Rosi Gola, Chena Podi).
  - Corner mini-map radar, distance readout, target name, and 3D waypoint beam.
- **Traffic, Police Chase & Extras**:
  - Red/Yellow/Green traffic signals (NPC traffic stops on Red), traffic police NPCs, whistle sound, 1–3 Star Wanted Level with pursuing patrol bikes/jeeps (15-second out-of-sight evade timer), horn (`H`), stuck respawn (`R`), speed boost (`Shift`), Radio (`Mute` / `Chill` / `Upbeat`), and Caught / Low-Energy reset banners.
- **Local Log Bag & MCP Reader**:
  - `src/utils/gameLogger.js` mounted behind the `Logs (L)` toggle button (collapsed by default) to view, copy, or download `logs/kuchinda-game.log`.
  - `mcp/kuchinda-log-mcp.js` — zero-dependency stdio JSON-RPC 2.0 MCP server exposing read-only tools for `logs/kuchinda-game.log` and `src/data/kuchinda_places.json`.

## Controls

- **PC**: `WASD` / Arrow keys (move/steer), `Space` (brake), `Shift` (boost/sprint), `F` (enter/exit vehicle), `H` (horn), `R` (stuck respawn), `L` (toggle logs).
- **Mobile**: Auto-detected responsive touch controls.

## Development & Build

```bash
npm install
npm run dev
npm run build
```

> On Windows PowerShell where script execution is disabled, use `npm.cmd install`, `npm.cmd run dev`, and `npm.cmd run build`.

Deploy the generated `dist/` folder directly to **Vercel** or **Cloudflare Pages** (configured with `base: './'` in `vite.config.js`).

## Wiring the Local MCP Server in Antigravity

Add this entry to `~/.gemini/config/mcp_config.json` (on Windows: `%USERPROFILE%\.gemini\config\mcp_config.json`):

```json
{
  "mcpServers": {
    "gta-kuchinda-log-mcp": {
      "command": "node",
      "args": [
        "c:/Users/rikip/OneDrive/Desktop/GTA kuchinda/mcp/kuchinda-log-mcp.js"
      ]
    }
  }
}
```

Inspect active tools via **Additional Options (...) > MCP Servers**:
- `read_game_log` — Read `logs/kuchinda-game.log` with optional `tailLines`, `category`, `search`, and `includeComments`.
- `get_log_summary` — Counts by category/level, size, modified time, and latest event.
- `read_kuchinda_places` — Read and filter `src/data/kuchinda_places.json`.
- `get_place_by_id` — Exact `id` lookup across `places`, `waterBodies`, `bridges`, and `shortcuts`.
