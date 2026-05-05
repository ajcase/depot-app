const express = require('express');
const { WebSocketServer } = require('ws');
const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const net = require('net');
const chokidar = require('chokidar');
const os = require('os');

const APP_PORT = 4321;
const CONFIG_PATH = path.join(os.homedir(), '.depot', 'config.json');

// Resolve the user's full shell PATH so Electron inherits nvm/fnm/brew bins
function resolveShellPath() {
  const shell = process.env.SHELL || '/bin/zsh';
  const home = os.homedir();
  const MARK = '__DEPOT_PATH__';
  const quietEnv = { ...process.env, TERM: 'dumb', BASH_SILENCE_DEPRECATION_WARNING: '1' };

  // Strategy 1: interactive login shell — sources .zshrc/.bashrc where nvm/fnm live
  try {
    const out = execSync(`${shell} -i -l -c 'echo ${MARK}$PATH'`,
      { timeout: 5000, env: quietEnv, stdio: ['pipe', 'pipe', 'ignore'] }).toString();
    const idx = out.lastIndexOf(MARK);
    if (idx !== -1) {
      const p = out.slice(idx + MARK.length).split('\n')[0].trim();
      if (p.includes(':')) return p;
    }
  } catch {}

  // Strategy 2: login shell (non-interactive) — sources .zprofile/.bash_profile
  try {
    const out = execSync(`${shell} -l -c 'echo ${MARK}$PATH'`,
      { timeout: 3000, env: quietEnv }).toString();
    const idx = out.lastIndexOf(MARK);
    if (idx !== -1) {
      const p = out.slice(idx + MARK.length).split('\n')[0].trim();
      if (p.includes(':')) return p;
    }
  } catch {}

  // Strategy 3: manually probe known locations
  const extra = [];

  // nvm: follow alias chain default -> lts/name -> vX.Y.Z
  try {
    const nvmDir = process.env.NVM_DIR || path.join(home, '.nvm');
    let alias = fs.readFileSync(path.join(nvmDir, 'alias', 'default'), 'utf8').trim();
    for (let i = 0; i < 5 && !alias.startsWith('v'); i++) {
      alias = fs.readFileSync(path.join(nvmDir, 'alias', alias), 'utf8').trim();
    }
    if (alias.startsWith('v')) extra.push(path.join(nvmDir, 'versions', 'node', alias, 'bin'));
  } catch {}

  // fnm
  try {
    const fnmOut = execSync('fnm env --shell bash', { timeout: 2000 }).toString();
    const m = fnmOut.match(/export PATH="([^"]+)"/);
    if (m) extra.push(...m[1].split(':').filter(Boolean));
  } catch {}

  // Homebrew (Apple Silicon + Intel)
  extra.push('/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/local/sbin');

  return [...extra, process.env.PATH || '/usr/bin:/bin'].join(':');
}
const SHELL_PATH = resolveShellPath();

// --- Config ---
function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
  catch { return {}; }
}

function saveConfig(config) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
}

let config = loadConfig();
let GITHUB_DIR = config.projectsDir || null;

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Reject requests from any origin other than localhost
app.use((req, res, next) => {
  const host = req.headers.host || '';
  if (!host.startsWith('localhost:') && !host.startsWith('127.0.0.1:')) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// State
const projects = new Map();
const processes = new Map();
const installs = new Map();
const clients = new Set();
let watcher = null;

function broadcast(data) {
  const msg = JSON.stringify(data);
  for (const client of clients) {
    if (client.readyState === 1) client.send(msg);
  }
}

function getProjectId(dir) {
  return Buffer.from(dir).toString('base64').replace(/[^a-zA-Z0-9]/g, '');
}

function checkInstalled(dir) {
  const nm = path.join(dir, 'node_modules');
  if (!fs.existsSync(nm)) return false;
  const nmTime = fs.statSync(nm).mtimeMs;
  for (const lock of ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']) {
    try {
      if (fs.statSync(path.join(dir, lock)).mtimeMs > nmTime) return 'stale';
    } catch { /* no lock file */ }
  }
  return true;
}

function detectStack(deps, devDeps) {
  const all = { ...deps, ...devDeps };
  const has = (...pkgs) => pkgs.some(p => all[p]);
  if (has('@nestjs/core'))                          return 'nestjs';
  if (has('next'))                                  return 'nextjs';
  if (has('@remix-run/react', '@remix-run/node'))   return 'remix';
  if (has('nuxt', '@nuxt/core', '@nuxt/kit'))       return 'nuxt';
  if (has('@sveltejs/kit'))                         return 'sveltekit';
  if (has('svelte'))                                return 'svelte';
  if (has('astro'))                                 return 'astro';
  if (has('@angular/core'))                         return 'angular';
  if (has('vue'))                                   return 'vue';
  if (has('react'))                                 return 'react';
  if (has('electron'))                              return 'electron';
  if (has('express', 'fastify', 'koa', 'hono'))    return 'node';
  if (has('vite'))                                  return 'vite';
  if (has('typescript'))                            return 'typescript';
  return 'javascript';
}

function readProject(dir) {
  const pkgPath = path.join(dir, 'package.json');
  if (!fs.existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const rawScripts = pkg.scripts || {};
    const scripts = Object.keys(rawScripts);
    const ranked = ['start', 'dev', 'serve', 'develop'];
    const preferredScript = scripts.find(s => ranked.includes(s)) || scripts[0] || null;
    const dirName = path.basename(dir);
    const pkgName = pkg.name || dirName;
    return {
      id: getProjectId(dir),
      name: dirName,
      packageName: pkgName !== dirName ? pkgName : null,
      dir,
      scripts,
      defaultScript: preferredScript,
      runnable: scripts.length > 0,
      installed: checkInstalled(dir),
      description: pkg.description || '',
      stack: detectStack(pkg.dependencies || {}, pkg.devDependencies || {}),
    };
  } catch { return null; }
}

function scanProjects() {
  if (!GITHUB_DIR || !fs.existsSync(GITHUB_DIR)) return;
  const entries = fs.readdirSync(GITHUB_DIR, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const dir = path.join(GITHUB_DIR, entry.name);
    const proj = readProject(dir);
    if (proj) { projects.set(proj.id, proj); continue; }
    try {
      for (const child of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!child.isDirectory() || child.name === 'node_modules' || child.name.startsWith('.')) continue;
        const childProj = readProject(path.join(dir, child.name));
        if (childProj) projects.set(childProj.id, childProj);
      }
    } catch { /* unreadable */ }
  }
}

function startWatcher() {
  if (watcher) watcher.close();
  if (!GITHUB_DIR) return;
  watcher = chokidar
    .watch(GITHUB_DIR, { depth: 0, ignoreInitial: true })
    .on('addDir', (p) => {
      const proj = readProject(p);
      if (proj) { projects.set(proj.id, proj); broadcast({ type: 'project_added', project: proj }); }
    })
    .on('unlinkDir', (p) => {
      const id = getProjectId(p);
      if (projects.has(id)) { projects.delete(id); broadcast({ type: 'project_removed', id }); }
    });
}

const PORT_PATTERNS = [
  /localhost:(\d{4,5})/i, /127\.0\.0\.1:(\d{4,5})/i, /0\.0\.0\.0:(\d{4,5})/i,
  /port[:\s]+(\d{4,5})/i, /PORT[=\s]+(\d{4,5})/, /running on.*:(\d{4,5})/i,
  /listening.*:(\d{4,5})/i, /started.*:(\d{4,5})/i, /server.*:(\d{4,5})/i, /:(\d{4,5})\//,
];

function detectPort(text) {
  for (const pattern of PORT_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      const port = parseInt(match[1]);
      if (port > 1023 && port < 65536) return port;
    }
  }
  return null;
}

function detectExternalProcesses() {
  try {
    const cwdRaw = execSync('lsof -c node -a -d cwd -Fpn 2>/dev/null', { encoding: 'utf8' });
    const pidCwd = {};
    let pid = null;
    for (const line of cwdRaw.split('\n')) {
      if (line[0] === 'p') pid = line.slice(1).trim();
      else if (line[0] === 'n' && pid) { pidCwd[pid] = line.slice(1).trim(); pid = null; }
    }
    const portRaw = execSync('lsof -i TCP -sTCP:LISTEN -Fpn 2>/dev/null', { encoding: 'utf8' });
    const pidPort = {};
    pid = null;
    for (const line of portRaw.split('\n')) {
      if (line[0] === 'p') pid = line.slice(1).trim();
      else if (line[0] === 'n' && pid) {
        const m = line.match(/:(\d+)$/);
        if (m) { pidPort[pid] = parseInt(m[1]); pid = null; }
      }
    }
    let detected = 0;
    for (const [pid, cwd] of Object.entries(pidCwd)) {
      const proj = [...projects.values()].find(p => cwd === p.dir || cwd.startsWith(p.dir + '/'));
      if (!proj || processes.has(proj.id)) continue;
      const port = pidPort[pid] || null;
      processes.set(proj.id, { proc: null, pid: parseInt(pid), logs: [], port, script: 'detected', external: true });
      broadcast({ type: 'status', id: proj.id, running: true, port, script: 'detected', external: true });
      detected++;
    }
    if (detected) console.log(`Auto-detected ${detected} running project(s)`);
  } catch { /* lsof unavailable */ }
}

function findFreePort(startPort) {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(startPort, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', () => {
      if (startPort >= 65534) return reject(new Error('No free port found'));
      resolve(findFreePort(startPort + 1));
    });
  });
}

function getProcessState(id) {
  const p = processes.get(id);
  if (!p) return { running: false, port: null, script: null, external: false, logs: [] };
  return { running: true, port: p.port, script: p.script, external: p.external || false, logs: p.logs.slice(-200) };
}

function getGitMeta(dir) {
  try {
    const branch = execSync('git rev-parse --abbrev-ref HEAD 2>/dev/null', { cwd: dir, encoding: 'utf8' }).trim();
    const remote = execSync('git remote get-url origin 2>/dev/null', { cwd: dir, encoding: 'utf8' }).trim();
    const githubUrl = remote.replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '');
    return { branch, remoteUrl: remote, githubUrl: githubUrl.includes('github.com') ? githubUrl : null };
  } catch { return { branch: null, remoteUrl: null, githubUrl: null }; }
}

async function startProject(id, script, portOverride) {
  const proj = projects.get(id);
  if (!proj) return { error: 'Project not found' };
  if (processes.has(id)) return { error: 'Already running' };
  const env = { ...process.env, PATH: SHELL_PATH };
  let assignedPort = null;
  if (portOverride) {
    assignedPort = await findFreePort(portOverride);
    env.PORT = String(assignedPort);
    if (assignedPort !== portOverride)
      broadcast({ type: 'log', id, line: `[Port ${portOverride} in use — using :${assignedPort} instead]` });
  }
  const proc = spawn('npm', ['run', script], { cwd: proj.dir, env, shell: true });
  const state = { proc, logs: [], port: assignedPort, script };
  processes.set(id, state);
  broadcast({ type: 'status', id, running: true, port: state.port, script });
  const handleData = (chunk) => {
    for (const line of chunk.toString().split('\n').filter(Boolean)) {
      state.logs.push(line);
      if (state.logs.length > 500) state.logs.shift();
      const detected = detectPort(line);
      if (detected && detected !== state.port) {
        state.port = detected;
        broadcast({ type: 'status', id, running: true, port: state.port, script });
      }
      broadcast({ type: 'log', id, line });
    }
  };
  proc.stdout.on('data', handleData);
  proc.stderr.on('data', handleData);
  proc.on('close', (code) => {
    processes.delete(id);
    broadcast({ type: 'status', id, running: false, port: null, script: null });
    broadcast({ type: 'log', id, line: `\n[Process exited with code ${code}]` });
  });
  proc.on('error', (err) => {
    processes.delete(id);
    broadcast({ type: 'status', id, running: false, port: null, script: null });
    broadcast({ type: 'log', id, line: `\n[Error: ${err.message}]` });
  });
  return { ok: true };
}

function stopProject(id) {
  const state = processes.get(id);
  if (!state) return { error: 'Not running' };
  try {
    if (state.external) {
      process.kill(state.pid, 'SIGTERM');
      processes.delete(id);
      broadcast({ type: 'status', id, running: false, port: null, script: null });
    } else {
      process.kill(-state.proc.pid, 'SIGTERM');
    }
  } catch { if (state.proc) state.proc.kill('SIGTERM'); }
  return { ok: true };
}

// --- Config API ---
const COMMON_PROJECT_DIRS = [
  'Documents/GitHub', 'GitHub', 'Projects', 'Code',
  'Developer', 'dev', 'repos', 'workspace', 'src', 'code',
].map(p => path.join(os.homedir(), p));

function getGhToken() {
  try {
    return execSync('gh auth token', { timeout: 3000, env: { ...process.env, PATH: SHELL_PATH } }).toString().trim() || null;
  } catch { return null; }
}

app.get('/api/system-check', (req, res) => {
  function run(cmd) {
    try { return execSync(cmd, { timeout: 3000, env: { ...process.env, PATH: SHELL_PATH } }).toString().trim(); } catch { return null; }
  }
  const nodeRaw = run('node --version');
  const npmRaw  = run('npm --version');
  const gitRaw  = run('git --version');
  const ghRaw   = run('gh --version');           // e.g. "gh version 2.49.0 ..."
  const ghAuthed = !!getGhToken();

  const nodeMajor = nodeRaw ? parseInt(nodeRaw.replace('v', '')) : 0;
  const ghVersion = ghRaw ? ghRaw.split('\n')[0].replace('gh version ', '').split(' ')[0] : null;
  res.json({
    node: { version: nodeRaw, ok: nodeMajor >= 18, required: '≥ 18' },
    npm:  { version: npmRaw,  ok: !!npmRaw },
    git:  { version: gitRaw ? gitRaw.replace('git version ', '') : null, ok: !!gitRaw },
    gh:   { version: ghVersion, installed: !!ghRaw, authed: ghAuthed, ok: !!ghRaw && ghAuthed, optional: true },
  });
});

app.get('/api/config/suggest', (req, res) => {
  const suggestions = COMMON_PROJECT_DIRS.filter(d => {
    try { return fs.statSync(d).isDirectory(); } catch { return false; }
  });
  res.json({ suggestions });
});

app.get('/api/config', (req, res) => res.json(loadConfig()));

app.post('/api/config', (req, res) => {
  const { projectsDir } = req.body;
  if (!projectsDir || typeof projectsDir !== 'string') return res.status(400).json({ error: 'projectsDir required' });
  const resolved = path.resolve(projectsDir);
  if (!resolved.startsWith(os.homedir()) && !resolved.startsWith('/Users') && !resolved.startsWith('/home'))
    return res.status(400).json({ error: 'Projects folder must be within your home directory' });
  config = { ...loadConfig(), projectsDir };
  saveConfig(config);
  GITHUB_DIR = projectsDir;
  projects.clear();
  scanProjects();
  detectExternalProcesses();
  startWatcher();
  broadcast({ type: 'config_saved', projectsDir });
  res.json({ ok: true, projectCount: projects.size });
});

// --- Project API ---
app.get('/api/projects', (req, res) => {
  const list = [...projects.values()].map(p => ({ ...p, ...getProcessState(p.id) }));
  list.sort((a, b) => a.name.localeCompare(b.name));
  res.json(list);
});

app.post('/api/projects/:id/start', async (req, res) => {
  const { script, port } = req.body;
  const proj = projects.get(req.params.id);
  if (!proj) return res.status(404).json({ error: 'Not found' });
  const resolvedScript = script || proj.defaultScript;
  if (resolvedScript && !proj.scripts.includes(resolvedScript))
    return res.status(400).json({ error: 'Unknown script' });
  const resolvedPort = port ? parseInt(port, 10) : undefined;
  if (resolvedPort !== undefined && (isNaN(resolvedPort) || resolvedPort < 1024 || resolvedPort > 65535))
    return res.status(400).json({ error: 'Invalid port' });
  res.json(await startProject(req.params.id, resolvedScript, resolvedPort));
});

app.post('/api/projects/:id/stop', (req, res) => res.json(stopProject(req.params.id)));

app.get('/api/projects/:id/logs', (req, res) => {
  const state = processes.get(req.params.id);
  res.json({ logs: state ? state.logs : [] });
});

app.get('/api/projects/:id/git', (req, res) => {
  const proj = projects.get(req.params.id);
  if (!proj) return res.status(404).json({ error: 'Not found' });
  res.json(getGitMeta(proj.dir));
});

function githubApiGet(urlPath, token) {
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: 'api.github.com',
      path: urlPath,
      headers: {
        'User-Agent': 'Depot-App',
        'Accept': 'application/vnd.github.v3+json',
        ...(token ? { Authorization: `token ${token}` } : {}),
      },
    };
    https.get(opts, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: [] }); }
      });
    }).on('error', reject);
  });
}

app.get('/api/projects/:id/branches', (req, res) => {
  const proj = projects.get(req.params.id);
  if (!proj) return res.status(404).json({ error: 'Not found' });
  try {
    const raw = execSync('git branch -a 2>/dev/null', { cwd: proj.dir, encoding: 'utf8' });
    const current = (raw.split('\n').find(b => b.startsWith('*')) || '').replace(/^\*\s+/, '').trim();
    const branches = [...new Set(
      raw.split('\n').map(b => b.replace(/^\*?\s+/, '').trim())
        .filter(b => b && !b.includes('HEAD') && !b.includes('->'))
        .map(b => b.replace(/^remotes\/origin\//, ''))
    )].sort();
    res.json({ branches, current });
  } catch { res.json({ branches: [], current: null }); }
});

app.get('/api/projects/:id/github-branches', async (req, res) => {
  const proj = projects.get(req.params.id);
  if (!proj) return res.status(404).json({ error: 'Not found' });

  const meta = getGitMeta(proj.dir);
  if (!meta.githubUrl) return res.json({ branches: [], error: 'No GitHub remote' });

  const match = meta.githubUrl.match(/github\.com\/([^/]+)\/([^/]+)/);
  if (!match) return res.json({ branches: [], error: 'Could not parse remote URL' });

  const [, owner, repo] = match;
  const token = loadConfig().githubToken || getGhToken() || null;

  try {
    // Fetch up to 3 pages (300 branches)
    let all = [];
    for (let page = 1; page <= 3; page++) {
      const { status, body } = await githubApiGet(
        `/repos/${owner}/${repo}/branches?per_page=100&page=${page}`, token
      );
      if (status === 401 || status === 403) return res.json({ branches: [], error: 'auth_required' });
      if (!Array.isArray(body) || body.length === 0) break;
      all = all.concat(body.map(b => b.name));
      if (body.length < 100) break;
    }
    res.json({ branches: all, owner, repo });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Valid git branch names: allow letters, digits, /, -, _, ., @, but no shell metacharacters
function isValidBranchName(b) {
  return typeof b === 'string' && /^[a-zA-Z0-9/_.\-@]+$/.test(b) && b.length <= 255;
}

app.post('/api/projects/:id/checkout', async (req, res) => {
  const proj = projects.get(req.params.id);
  if (!proj) return res.status(404).json({ error: 'Not found' });
  const { branch, restart } = req.body;
  if (!isValidBranchName(branch)) return res.status(400).json({ error: 'Invalid branch name' });
  const wasRunning = processes.has(proj.id);
  const prevScript = processes.get(proj.id)?.script;
  const prevPort = processes.get(proj.id)?.port;
  if (wasRunning) { stopProject(proj.id); await new Promise(r => setTimeout(r, 400)); }
  try {
    let out = '';
    try {
      out = execSync(`git checkout "${branch}" 2>&1`, { cwd: proj.dir, encoding: 'utf8' });
    } catch {
      // Branch may only exist on remote — fetch then checkout
      broadcast({ type: 'log', id: proj.id, line: `[Fetching ${branch} from origin…]` });
      execSync(`git fetch origin "${branch}" 2>&1`, { cwd: proj.dir, encoding: 'utf8' });
      out = execSync(`git checkout "${branch}" 2>&1`, { cwd: proj.dir, encoding: 'utf8' });
    }
    broadcast({ type: 'branch', id: proj.id, branch });
    broadcast({ type: 'log', id: proj.id, line: `[Switched to branch: ${branch}]` });
    if (out.trim()) broadcast({ type: 'log', id: proj.id, line: out.trim() });
    if (restart && wasRunning && prevScript && prevScript !== 'detected')
      await startProject(proj.id, prevScript, prevPort);
    res.json({ ok: true, branch });
  } catch (e) {
    const msg = e.stdout || e.message;
    broadcast({ type: 'log', id: proj.id, line: `[Checkout failed: ${msg}]` });
    res.status(500).json({ error: msg });
  }
});

app.post('/api/projects/:id/install', async (req, res) => {
  const proj = projects.get(req.params.id);
  if (!proj) return res.status(404).json({ error: 'Not found' });
  if (installs.has(proj.id)) return res.status(409).json({ error: 'Already installing' });
  const { andStart, script } = req.body;
  res.json({ ok: true });
  broadcast({ type: 'installing', id: proj.id });
  broadcast({ type: 'log', id: proj.id, line: '[Running npm install…]' });
  const proc = spawn('npm', ['install'], { cwd: proj.dir, env: { ...process.env, PATH: SHELL_PATH }, shell: true });
  installs.set(proj.id, proc);
  const handleData = (chunk) => {
    for (const line of chunk.toString().split('\n').filter(Boolean))
      broadcast({ type: 'log', id: proj.id, line });
  };
  proc.stdout.on('data', handleData);
  proc.stderr.on('data', handleData);
  proc.on('close', async (code) => {
    installs.delete(proj.id);
    if (code === 0) {
      proj.installed = true;
      broadcast({ type: 'log', id: proj.id, line: '[npm install complete]' });
      broadcast({ type: 'installed', id: proj.id, installed: true });
      if (andStart && script) await startProject(proj.id, script);
    } else {
      broadcast({ type: 'log', id: proj.id, line: `[npm install failed — code ${code}]` });
      broadcast({ type: 'installed', id: proj.id, installed: false });
    }
  });
  proc.on('error', (err) => {
    installs.delete(proj.id);
    broadcast({ type: 'log', id: proj.id, line: `[npm install error: ${err.message}]` });
    broadcast({ type: 'installed', id: proj.id, installed: false });
  });
});

app.post('/api/rescan', (req, res) => {
  scanProjects();
  detectExternalProcesses();
  res.json({ ok: true, count: projects.size });
});

// WebSocket
wss.on('connection', (ws) => {
  clients.add(ws);
  ws.on('close', () => clients.delete(ws));
});

// Boot
if (GITHUB_DIR) {
  scanProjects();
  detectExternalProcesses();
  startWatcher();
}

const ready = findFreePort(APP_PORT).then((port) => new Promise((resolve) => {
  server.listen(port, '127.0.0.1', () => {
    if (port !== APP_PORT) console.log(`Port ${APP_PORT} in use — using ${port} instead`);
    console.log(`Depot running at http://localhost:${port}`);
    if (GITHUB_DIR) console.log(`Watching: ${GITHUB_DIR} (${projects.size} projects)`);
    else console.log('No projects folder configured — open the app to set one up');
    resolve(port);
  });
}));

module.exports = { server, app, ready };
