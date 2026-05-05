# Depot

A local dev launcher for your GitHub folder. Browse all your Node projects in one place, start and stop npm scripts with one click, and watch logs in real time — without ever opening a terminal.

![Depot screenshot](docs/screenshot.png)

---

## What it does

- **Scans** your chosen projects folder for Node projects automatically
- **Detects** already-running processes and their ports on startup
- **Starts / stops** any npm script with one click
- **Streams logs** live via WebSocket
- **Auto-detects ports** from process output and links directly to `localhost:PORT`
- **Branch switching** — check out any git branch and optionally restart the process
- **Install detection** — shows an "Install & Start" button when `node_modules` is missing or stale
- **Port conflicts** — automatically bumps to the next free port if one is in use
- **Nested projects** — finds `package.json` one level deep for monorepos

---

## Setup

```bash
cd ~/Documents/GitHub/depot   # or wherever you cloned this
npm install
npm start
```

Then open [http://localhost:4321](http://localhost:4321).

---

## Sidebar sections

| Section | What's in it |
|---|---|
| **Running** | Active processes — green tinted, with a clickable `:port` badge |
| **Recent** | Last 5 projects you opened |
| **All projects** | Every discovered project, sorted alphabetically |

---

## Panel controls

| Control | Description |
|---|---|
| Script dropdown | Pick any `npm run <script>` from the project's `package.json` |
| Port override | Force a specific port via `PORT=` env var (auto-bumps if taken) |
| ▶ Start | Run the selected script |
| ⬇ Install & Start | Run `npm install` first, then start |
| ■ Stop | Kill the process |
| ↗ Open | Open `localhost:PORT` in the browser |
| ⎇ Branch | Switch git branches; restarts the process if it was running |

---

## How projects are discovered

Depot scans your configured projects folder on startup and on every **⟳ Rescan**. A folder is included if it has a `package.json`. If there is no `package.json` at the root, one level of subdirectories is checked (useful for monorepos).

Projects are listed by **directory name**, not the `name` field in `package.json`, so duplicates across different folders are always distinguishable.

---

## Requirements

- Node.js 18+
- macOS (Linux works but auto-detection uses `lsof`)
