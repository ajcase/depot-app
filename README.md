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

## Running as a desktop app (Electron)

To run Depot as a native desktop app without a browser:

```bash
npm install
npm run electron
```

This opens Depot as a standalone macOS window with a system tray icon.

---

## Building a local DMG

To build a distributable DMG for your own machine:

```bash
npm install
npm run build
```

The DMG is written to `dist/`. Install it by opening the DMG and dragging Depot to `/Applications`.

> **Note for macOS Gatekeeper:** If you share the DMG with someone and they see a "damaged" error, they can bypass Gatekeeper by running this in Terminal after copying the app:
> ```
> xattr -cr /Applications/Depot.app
> ```
> This is expected for apps that aren't signed with an Apple Developer certificate. For your own machine the DMG will open without this step.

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
