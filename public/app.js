(() => {
  let projects = [];
  let selectedId = null;
  let ws = null;
  let autoScroll = true;

  const $list = document.getElementById('project-list');
  const $search = document.getElementById('search');
  const $runningCount = document.getElementById('running-count');
  const $mainEmpty = document.getElementById('main-empty');
  const $panel = document.getElementById('project-panel');
  const $panelName = document.getElementById('panel-name');
  const $panelDesc = document.getElementById('panel-desc');
  const $scriptSelect = document.getElementById('script-select');
  const $portInput = document.getElementById('port-input');
  const $startBtn = document.getElementById('start-btn');
  const $installStartBtn = document.getElementById('install-start-btn');
  const $installBtn = document.getElementById('install-btn');
  const $stopBtn = document.getElementById('stop-btn');
  const $openBtn = document.getElementById('open-btn');
  const $statusDot = document.getElementById('status-dot');
  const $statusText = document.getElementById('status-text');
  const $portLink = document.getElementById('port-link');
  const $logOutput = document.getElementById('log-output');
  const $clearBtn = document.getElementById('clear-btn');
  const $rescanBtn = document.getElementById('rescan-btn');
  const $logoHome  = document.getElementById('logo-home');
  const $gitMeta = document.getElementById('git-meta');
  const $gitBranch = document.getElementById('git-branch');
  const $branchCombo = document.getElementById('branch-combo');
  const $branchTrigger = document.getElementById('branch-combo-trigger');
  const $branchLabel = document.getElementById('branch-combo-label');
  const $branchPanel = document.getElementById('branch-combo-panel');
  const $branchSearch = document.getElementById('branch-combo-search');
  const $branchList = document.getElementById('branch-combo-list');
  const $branchSpinner = document.getElementById('branch-spinner');
  const $gitRepoLink = document.getElementById('git-repo-link');
  const $gitRepoName = document.getElementById('git-repo-name');

  // --- Recents ---
  const RECENTS_KEY = 'nw_recents';
  const RECENTS_MAX = 5;

  function getRecents() {
    try { return JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]'); } catch { return []; }
  }

  function pushRecent(id) {
    const list = getRecents().filter(x => x !== id);
    list.unshift(id);
    localStorage.setItem(RECENTS_KEY, JSON.stringify(list.slice(0, RECENTS_MAX)));
  }

  // --- Data ---
  async function loadProjects() {
    const res = await fetch('/api/projects');
    projects = await res.json();
    renderList();
    updateRunningCount();
    renderDashboard();
  }

  function getProject(id) {
    return projects.find(p => p.id === id);
  }

  // --- Rendering ---
  function filterProjects() {
    const q = $search.value.toLowerCase();
    return projects.filter(p => !q || p.name.toLowerCase().includes(q));
  }

  function makeProjectItem(proj, variant = '') {
    const li = document.createElement('li');
    li.className = 'project-item' +
      (proj.running ? ' running' : '') +
      (proj.id === selectedId ? ' active' : '') +
      (variant ? ` variant-${variant}` : '');
    li.dataset.id = proj.id;

    const isRunning = proj.running;

    const portBadge = isRunning && proj.port
      ? `<a class="port-badge" href="http://localhost:${proj.port}" target="_blank" title="Open in browser">:${proj.port}</a>`
      : '';

    const canRun = proj.runnable !== false;
    const pkgSub = proj.packageName
      ? `<div class="proj-pkg">${esc(proj.packageName)}</div>`
      : '';

    li.innerHTML = `
      <div class="proj-dot"></div>
      <div class="proj-info">
        <div class="proj-name">${esc(proj.name)}</div>
        ${pkgSub}
        ${portBadge}
      </div>
      ${canRun
        ? `<button class="proj-quick-play ${isRunning ? 'stop-mode' : ''}" title="${isRunning ? 'Stop' : 'Start'}">${isRunning ? '■' : '▶'}</button>`
        : `<span class="proj-no-scripts" title="No scripts in package.json">—</span>`
      }
    `;

    li.addEventListener('click', (e) => {
      if (e.target.classList.contains('proj-quick-play')) {
        e.stopPropagation();
        isRunning ? stopProject(proj.id) : quickStart(proj.id);
      } else if (e.target.classList.contains('proj-no-scripts')) {
        e.stopPropagation();
      } else if (e.target.classList.contains('port-badge')) {
        e.stopPropagation();
      } else {
        selectProject(proj.id);
      }
    });

    return li;
  }

  function addSection(label, count, variant = '') {
    const header = document.createElement('li');
    header.className = 'list-section-header' + (variant ? ` section-${variant}` : '');
    header.innerHTML = `<span class="section-label">${label}</span>` +
      (count != null ? `<span class="section-count">${count}</span>` : '');
    $list.appendChild(header);
  }

  function renderList() {
    const q = $search.value.toLowerCase();
    const filtered = projects.filter(p => !q || p.name.toLowerCase().includes(q));
    $list.innerHTML = '';

    if (!q) {
      // Running — top, most prominent
      const running = projects.filter(p => p.running);
      if (running.length > 0) {
        addSection('Running', running.length, 'running');
        for (const proj of running) {
          $list.appendChild(makeProjectItem(proj, 'running'));
        }
      }

      // Recent
      const recentIds = getRecents().filter(id => {
        const p = projects.find(p => p.id === id);
        return p && !p.running; // skip if already shown in running
      });
      if (recentIds.length > 0) {
        addSection('Recent', null, 'recent');
        for (const id of recentIds) {
          const proj = projects.find(p => p.id === id);
          if (proj) $list.appendChild(makeProjectItem(proj, 'recent'));
        }
      }

      addSection('All projects', projects.length);
    }

    for (const proj of filtered) {
      $list.appendChild(makeProjectItem(proj));
    }
  }

  function updateRunningCount() {
    const running = projects.filter(p => p.running);
    if (running.length === 0) {
      $runningCount.innerHTML = `${projects.length} projects`;
    } else {
      $runningCount.innerHTML = `<span>${running.length} running</span> · ${projects.length} total`;
    }
  }

  // --- Dashboard ---
  const $dashGreeting    = document.getElementById('dash-greeting');
  const $dashStats       = document.getElementById('dash-stats');
  const $dashRunningSec  = document.getElementById('dash-running-section');
  const $dashRunningCards= document.getElementById('dash-running-cards');
  const $dashRecentSec   = document.getElementById('dash-recent-section');
  const $dashRecentCards = document.getElementById('dash-recent-cards');
  const $dashAllSec      = document.getElementById('dash-all-section');
  const $dashAllCards    = document.getElementById('dash-all-cards');

  function greeting() {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  const STACK_ICONS = {
    react: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="24" cy="24" rx="22" ry="8.5" stroke="#61DAFB" stroke-width="2.5"/>
      <ellipse cx="24" cy="24" rx="22" ry="8.5" stroke="#61DAFB" stroke-width="2.5" transform="rotate(60 24 24)"/>
      <ellipse cx="24" cy="24" rx="22" ry="8.5" stroke="#61DAFB" stroke-width="2.5" transform="rotate(120 24 24)"/>
      <circle cx="24" cy="24" r="3.5" fill="#61DAFB"/>
    </svg>`,

    nextjs: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="24" cy="24" r="23" fill="#000"/>
      <path d="M14 34V14h3l16 20.5V14h3v20h-3L17 13.5V34h-3z" fill="white"/>
    </svg>`,

    vue: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M24 42L2 8h8.5L24 31 37.5 8H46L24 42z" fill="#42B883"/>
      <path d="M24 42L13 8h7l4 9 4-9h7L24 42z" fill="#35495E"/>
    </svg>`,

    svelte: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M38.5 8.5C34.2 2.3 26.1 0.7 20 4.8L10.2 11.2C7.2 13.2 5.3 16.3 4.8 19.7c-.4 2.7.2 5.4 1.6 7.7-1 1.5-1.6 3.2-1.8 5-.4 3.4.8 6.8 3.2 9.1 4.3 6.2 12.4 7.8 18.5 3.7l9.8-6.4c3-2 4.9-5.1 5.4-8.5.4-2.7-.2-5.4-1.6-7.7 1-1.5 1.6-3.2 1.8-5 .4-3.4-.8-6.8-3.2-9.1z" fill="#FF3E00"/>
      <path d="M21.8 39.5c-3.7.7-7.5-1-9.3-4.4-.7-1.3-.9-2.8-.7-4.3.1-.3.1-.6.2-.9l.2-.6.5.4c1.3 1 2.7 1.7 4.3 2.1l.4.1-.1.4c-.1.6 0 1.2.3 1.7.6 1.2 1.9 1.8 3.2 1.5.3-.1.6-.2.8-.3l9.6-6.1c.6-.4 1-.9 1.2-1.5.2-.6.1-1.3-.2-1.8-.6-1.2-1.9-1.8-3.2-1.5-.3.1-.6.2-.8.3l-3.7 2.3c-.8.5-1.6.8-2.5 1-3.7.7-7.5-1-9.3-4.4-.7-1.3-.9-2.8-.7-4.3.2-1.4.8-2.7 1.8-3.8.9-1 2.1-1.8 3.4-2.2l9.6-6.1c.8-.5 1.6-.8 2.5-1 3.7-.7 7.5 1 9.3 4.4.7 1.3.9 2.8.7 4.3-.1.3-.1.6-.2.9l-.2.6-.5-.4c-1.3-1-2.7-1.7-4.3-2.1l-.4-.1.1-.4c.1-.6 0-1.2-.3-1.7-.6-1.2-1.9-1.8-3.2-1.5-.3.1-.6.2-.8.3l-9.6 6.1c-.6.4-1 .9-1.2 1.5-.2.6-.1 1.3.2 1.8.6 1.2 1.9 1.8 3.2 1.5.3-.1.6-.2.8-.3l3.7-2.3c.8-.5 1.6-.8 2.5-1 3.7-.7 7.5 1 9.3 4.4.7 1.3.9 2.8.7 4.3-.2 1.4-.8 2.7-1.8 3.8-.9 1-2.1 1.8-3.4 2.2l-9.6 6.1c-.8.5-1.7.9-2.5 1z" fill="white"/>
    </svg>`,

    sveltekit: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M38.5 8.5C34.2 2.3 26.1 0.7 20 4.8L10.2 11.2C7.2 13.2 5.3 16.3 4.8 19.7c-.4 2.7.2 5.4 1.6 7.7-1 1.5-1.6 3.2-1.8 5-.4 3.4.8 6.8 3.2 9.1 4.3 6.2 12.4 7.8 18.5 3.7l9.8-6.4c3-2 4.9-5.1 5.4-8.5.4-2.7-.2-5.4-1.6-7.7 1-1.5 1.6-3.2 1.8-5 .4-3.4-.8-6.8-3.2-9.1z" fill="#FF3E00"/>
      <path d="M21.8 39.5c-3.7.7-7.5-1-9.3-4.4-.7-1.3-.9-2.8-.7-4.3.1-.3.1-.6.2-.9l.2-.6.5.4c1.3 1 2.7 1.7 4.3 2.1l.4.1-.1.4c-.1.6 0 1.2.3 1.7.6 1.2 1.9 1.8 3.2 1.5.3-.1.6-.2.8-.3l9.6-6.1c.6-.4 1-.9 1.2-1.5.2-.6.1-1.3-.2-1.8-.6-1.2-1.9-1.8-3.2-1.5-.3.1-.6.2-.8.3l-3.7 2.3c-.8.5-1.6.8-2.5 1-3.7.7-7.5-1-9.3-4.4-.7-1.3-.9-2.8-.7-4.3.2-1.4.8-2.7 1.8-3.8.9-1 2.1-1.8 3.4-2.2l9.6-6.1c.8-.5 1.6-.8 2.5-1 3.7-.7 7.5 1 9.3 4.4.7 1.3.9 2.8.7 4.3-.1.3-.1.6-.2.9l-.2.6-.5-.4c-1.3-1-2.7-1.7-4.3-2.1l-.4-.1.1-.4c.1-.6 0-1.2-.3-1.7-.6-1.2-1.9-1.8-3.2-1.5-.3.1-.6.2-.8.3l-9.6 6.1c-.6.4-1 .9-1.2 1.5-.2.6-.1 1.3.2 1.8.6 1.2 1.9 1.8 3.2 1.5.3-.1.6-.2.8-.3l3.7-2.3c.8-.5 1.6-.8 2.5-1 3.7-.7 7.5 1 9.3 4.4.7 1.3.9 2.8.7 4.3-.2 1.4-.8 2.7-1.8 3.8-.9 1-2.1 1.8-3.4 2.2l-9.6 6.1c-.8.5-1.7.9-2.5 1z" fill="white"/>
    </svg>`,

    angular: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M24 3L4 10l3 27 17 8 17-8 3-27L24 3z" fill="#DD0031"/>
      <path d="M24 3v42l17-8 3-27L24 3z" fill="#C3002F"/>
      <path d="M24 8.5L13 35h4l2.2-5.5h9.6L31 35h4L24 8.5zm0 7.5l3.7 9.5h-7.4L24 16z" fill="white"/>
    </svg>`,

    nuxt: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M27.5 10L16 30h23L27.5 10z" fill="#00DC82"/>
      <path d="M20 18L9 38h22L20 18z" fill="#00DC82" opacity="0.6"/>
    </svg>`,

    astro: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="48" height="48" rx="8" fill="#17191E"/>
      <path d="M19 33c-1.3-.7-2-2-2-3.8 0-1 .2-2 .5-3l4.5-14.5 4.5 14.5c.3 1 .5 2 .5 3 0 1.8-.7 3.1-2 3.8l-2 1-2-1h-1.5z" fill="white"/>
      <path d="M19 33c1 .5 3 .5 5 0" stroke="#FF5D01" stroke-width="2" stroke-linecap="round"/>
      <ellipse cx="24" cy="20" rx="5" ry="2" fill="none" stroke="#FF5D01" stroke-width="1.5"/>
    </svg>`,

    vite: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M44 8L25.5 43 20 31 38 8H44z" fill="#646CFF"/>
      <path d="M4 8l19.5 35L25.5 43 8 8H4z" fill="#646CFF" opacity="0.5"/>
      <path d="M20 8l4 14-4 9-8-23h8z" fill="#FFBD2E"/>
    </svg>`,

    nestjs: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M27.5 5C21 5 17 9.5 17 9.5S13.5 5 8 7c0 0 4 2 4 9 0 4-4 7-4 7s3 1 6 0c0 0-1 5 3 8l-2 3h19l-2-3c4-3 3-8 3-8 3 1 6 0 6 0s-4-3-4-7c0-7 4-9 4-9-5.5-2-9 2.5-9 2.5s-1.5-12-5.5-12z" fill="#E0234E"/>
      <path d="M19 30c0 0 2 4 5 4s5-4 5-4H19z" fill="white" opacity="0.3"/>
    </svg>`,

    remix: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="48" height="48" rx="8" fill="#121212"/>
      <path d="M12 36v-5c0-3 1.5-5 5-5.5H12V14h13c5 0 8 2.5 8 7 0 3-1.5 5-4 6.3 2 .7 3 2.3 3.2 5l.3 3.7H27l-.3-3.5c-.2-2-1-3-3-3h-6V36H12zm5-13.5h7c2 0 3.5-.7 3.5-2.8 0-2-1.5-2.7-3.5-2.7H17v5.5z" fill="white"/>
      <path d="M30 36c-.2-1-1-5-1-5h5.5s.5 2 .5 5H30z" fill="white" opacity="0.5"/>
    </svg>`,

    electron: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="24" cy="24" rx="21" ry="8" stroke="#47848F" stroke-width="2.5"/>
      <ellipse cx="24" cy="24" rx="21" ry="8" stroke="#47848F" stroke-width="2.5" transform="rotate(60 24 24)"/>
      <ellipse cx="24" cy="24" rx="21" ry="8" stroke="#47848F" stroke-width="2.5" transform="rotate(120 24 24)"/>
      <circle cx="24" cy="24" r="4" fill="#47848F"/>
    </svg>`,

    node: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M24 4L6 14v20l18 10 18-10V14L24 4z" fill="#339933"/>
      <path d="M24 4L6 14l18 10 18-10L24 4z" fill="#6CC24A"/>
      <path d="M22 20v10l-5-3V17l5 3zm4 0v10l5-3V17l-5 3z" fill="white" opacity="0.9"/>
    </svg>`,

    typescript: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="48" height="48" rx="4" fill="#3178C6"/>
      <path d="M10 22h10v3H17v13h-4V25H10v-3zm16 0h12v3h-4v13h-4V25h-4v-3z" fill="none"/>
      <path d="M8 22h12v3H17v13h-4V25H8v-3z" fill="white"/>
      <path d="M26 31c.6.9 1.5 1.4 2.7 1.4 1 0 1.6-.5 1.6-1.2 0-.8-.6-1-1.7-1.4l-.6-.2c-1.7-.6-2.8-1.6-2.8-3.3 0-1.7 1.4-2.9 3.5-2.9 1.4 0 2.5.5 3.2 1.6l-1.9 1.2c-.4-.6-.9-1-1.5-1-.6 0-1 .3-1 .9 0 .5.4.8 1.4 1.2l.6.2c2 .8 3 1.7 3 3.5 0 1.9-1.5 3-3.8 3-1.7 0-3-.7-3.8-1.9L26 31z" fill="white"/>
    </svg>`,

    javascript: `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="48" height="48" rx="4" fill="#F7DF1E"/>
      <path d="M13 35.5c.7 1.3 1.8 2.2 3.5 2.2 2 0 3.2-1 3.2-2.9V22h-4v12.6c0 .8-.4 1.2-1 1.2-.6 0-1-.5-1.4-1L13 35.5z" fill="#323330"/>
      <path d="M24.5 35.2c.9 1.4 2.2 2.3 4.3 2.3 2.3 0 4-1.2 4-3.3 0-1.9-1.1-2.8-3-3.6l-.8-.4c-.9-.4-1.3-.8-1.3-1.5 0-.6.5-1 1.2-1 .7 0 1.2.4 1.7 1.1l2-1.4c-.9-1.5-2.2-2.1-3.7-2.1-2.3 0-3.7 1.4-3.7 3.2 0 1.9 1.1 2.8 2.8 3.5l.8.4c1.1.5 1.5.8 1.5 1.6 0 .7-.6 1.2-1.6 1.2-1.1 0-1.8-.6-2.3-1.5l-2.1 1.5z" fill="#323330"/>
    </svg>`,
  };

  function stackIcon(stack) {
    return STACK_ICONS[stack] || STACK_ICONS.javascript;
  }

  function makeDashCard(proj, variant = '') {
    const card = document.createElement('div');
    card.className = 'dash-card' + (proj.running ? ' dash-card-running' : '') + (variant ? ` dash-card-${variant}` : '');
    card.dataset.id = proj.id;

    const portChip = proj.running && proj.port
      ? `<a class="dash-port" href="http://localhost:${proj.port}" target="_blank">:${proj.port}</a>`
      : '';
    const scriptLabel = proj.running && proj.script
      ? `<span class="dash-script">${esc(npmCmd(proj.script))}</span>`
      : (proj.defaultScript ? `<span class="dash-script muted">${esc(npmCmd(proj.defaultScript))}</span>` : '');

    const actionBtn = proj.running
      ? `<button class="dash-btn dash-stop" data-id="${proj.id}" title="Stop">■</button>`
      : (proj.runnable !== false
          ? `<button class="dash-btn dash-start" data-id="${proj.id}" title="Start">▶</button>`
          : '');

    card.innerHTML = `
      <div class="dash-card-icon">${stackIcon(proj.stack)}</div>
      <div class="dash-card-top">
        <div class="dash-card-name">${esc(proj.name)}</div>
        ${portChip}
      </div>
      <div class="dash-card-meta">
        ${scriptLabel}
        <div class="dash-card-actions">${actionBtn}</div>
      </div>
    `;

    card.addEventListener('click', e => {
      if (e.target.closest('.dash-btn')) return;
      if (e.target.closest('.dash-port')) return;
      selectProject(proj.id);
    });
    card.querySelector('.dash-stop')?.addEventListener('click', e => {
      e.stopPropagation();
      stopProject(proj.id);
    });
    card.querySelector('.dash-start')?.addEventListener('click', e => {
      e.stopPropagation();
      quickStart(proj.id);
    });

    return card;
  }

  function renderDashboard() {
    if (selectedId) return;

    $dashGreeting.textContent = greeting();

    const running = projects.filter(p => p.running);
    const recentIds = getRecents().filter(id => {
      const p = projects.find(p => p.id === id);
      return p && !p.running;
    });
    const recentProjects = recentIds.map(id => projects.find(p => p.id === id)).filter(Boolean);
    const allSorted = [...projects].sort((a, b) => a.name.localeCompare(b.name));

    $dashStats.innerHTML = [
      `<div class="dash-stat"><span class="dash-stat-num">${projects.length}</span><span class="dash-stat-label">projects</span></div>`,
      running.length > 0
        ? `<div class="dash-stat running"><span class="dash-stat-num">${running.length}</span><span class="dash-stat-label">running</span></div>`
        : '',
    ].join('');

    // Running section
    if (running.length > 0) {
      $dashRunningCards.innerHTML = '';
      running.forEach(p => $dashRunningCards.appendChild(makeDashCard(p, 'run')));
      $dashRunningSec.style.display = '';
    } else {
      $dashRunningSec.style.display = 'none';
    }

    // Recent section
    if (recentProjects.length > 0) {
      $dashRecentCards.innerHTML = '';
      recentProjects.forEach(p => $dashRecentCards.appendChild(makeDashCard(p)));
      $dashRecentSec.style.display = '';
    } else {
      $dashRecentSec.style.display = 'none';
    }

    // All projects grid
    if (allSorted.length > 0) {
      $dashAllCards.innerHTML = '';
      allSorted.forEach(p => $dashAllCards.appendChild(makeDashCard(p)));
      $dashAllSec.style.display = '';
    } else {
      $dashAllSec.style.display = 'none';
    }
  }

  function renderPanel() {
    const proj = getProject(selectedId);
    if (!proj) {
      $mainEmpty.style.display = '';
      $panel.style.display = 'none';
      renderDashboard();
      return;
    }
    $mainEmpty.style.display = 'none';
    $panel.style.display = 'flex';

    $panelName.textContent = proj.name;
    const descParts = [];
    if (proj.packageName) descParts.push(proj.packageName);
    if (proj.description) descParts.push(proj.description);
    $panelDesc.textContent = descParts.join(' · ') || proj.dir || '';

    // Scripts dropdown
    $scriptSelect.innerHTML = '';
    if (proj.runnable === false) {
      $scriptSelect.style.display = 'none';
      $startBtn.disabled = true;
      $startBtn.title = 'No scripts defined in package.json';
    } else {
      $scriptSelect.style.display = '';
      $startBtn.disabled = false;
      $startBtn.title = '';
      for (const s of proj.scripts) {
        const opt = document.createElement('option');
        opt.value = s;
        opt.textContent = npmCmd(s);
        if (s === proj.defaultScript) opt.selected = true;
        $scriptSelect.appendChild(opt);
      }
    }
    if (proj.running) {
      // Lock to running script
      for (const opt of $scriptSelect.options) {
        if (opt.value === proj.script) opt.selected = true;
      }
    }

    updatePanelStatus(proj);
  }

  function updatePanelStatus(proj) {
    // Hide all action buttons first, selectively show below
    $startBtn.style.display = 'none';
    $installStartBtn.style.display = 'none';
    $installBtn.style.display = 'none';
    $stopBtn.style.display = 'none';
    $openBtn.style.display = 'none';
    $portLink.style.display = 'none';

    if (proj.installing) {
      $statusDot.className = 'status-dot installing';
      $statusText.textContent = 'Installing…';
      return;
    }

    if (proj.running) {
      $stopBtn.style.display = '';
      $statusDot.className = 'status-dot running';
      const scriptLabel = proj.external ? 'external process' : (proj.script ? npmCmd(proj.script) : '');
      $statusText.textContent = `Running · ${scriptLabel}`;

      if (proj.port) {
        const url = `http://localhost:${proj.port}`;
        $portLink.textContent = `localhost:${proj.port}`;
        $portLink.href = url;
        $portLink.style.display = '';
        $openBtn.href = url;
        $openBtn.style.display = '';
      }
      return;
    }

    // Stopped
    $statusDot.className = 'status-dot';
    const installed = proj.installed;

    if (!proj.runnable) {
      $statusText.textContent = 'No scripts — cannot run';
      if (installed === false) $installBtn.style.display = '';
      return;
    }

    if (installed === false) {
      $statusText.textContent = 'Not installed';
      $installStartBtn.style.display = '';
      $statusDot.className = 'status-dot warn';
    } else if (installed === 'stale') {
      $statusText.textContent = 'Dependencies may be outdated';
      $startBtn.style.display = '';
      $installStartBtn.style.display = '';
      $statusDot.className = 'status-dot warn';
    } else {
      $statusText.textContent = 'Stopped';
      $startBtn.style.display = '';
    }
  }

  function appendLog(line) {
    const span = document.createElement('span');
    span.className = 'log-line ' + classifyLine(line);
    span.textContent = line + '\n';
    $logOutput.appendChild(span);
    if (autoScroll) $logOutput.scrollTop = $logOutput.scrollHeight;

    // Keep DOM lean
    while ($logOutput.children.length > 1000) {
      $logOutput.removeChild($logOutput.firstChild);
    }
  }

  function classifyLine(line) {
    const l = line.toLowerCase();
    if (/error|err\b|fail|exception/i.test(line)) return 'error';
    if (/warn/i.test(line)) return 'warn';
    if (/success|ready|compiled|listening|started|running on/i.test(line)) return 'success';
    if (/info\b|http|get |post |put |delete /i.test(line)) return 'info';
    if (/^\s*$/.test(line)) return 'dim';
    return '';
  }

  // --- Git meta ---
  function clearGitMeta() {
    $gitMeta.style.display = 'none';
    $gitBranch.style.display = 'none';
    $gitRepoLink.style.display = 'none';
    $branchLabel.textContent = '';
    $branchList.innerHTML = '';
  }

  // --- Branch combobox ---
  let branchData = { local: [], remote: [], current: '' };
  let comboOpen = false;

  function openCombo() {
    $branchPanel.style.display = '';
    $branchSearch.value = '';
    renderBranchList('');
    $branchSearch.focus();
    comboOpen = true;
  }

  function closeCombo() {
    $branchPanel.style.display = 'none';
    comboOpen = false;
  }

  $branchTrigger.addEventListener('click', () => comboOpen ? closeCombo() : openCombo());

  $branchSearch.addEventListener('input', () => renderBranchList($branchSearch.value));

  $branchSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeCombo();
    if (e.key === 'Enter') {
      const first = $branchList.querySelector('.branch-option');
      if (first) first.click();
    }
  });

  document.addEventListener('click', (e) => {
    if (comboOpen && !$branchCombo.contains(e.target)) closeCombo();
  });

  function renderBranchList(q) {
    const filter = q.toLowerCase();
    $branchList.innerHTML = '';

    const all = [
      ...branchData.local.map(b => ({ name: b, remote: false })),
      ...branchData.remote
        .filter(b => !branchData.local.includes(b))
        .map(b => ({ name: b, remote: true })),
    ].filter(b => !filter || b.name.toLowerCase().includes(filter));

    if (all.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'branch-empty';
      empty.textContent = 'No branches found';
      $branchList.appendChild(empty);
      return;
    }

    let lastSection = null;
    for (const { name, remote } of all) {
      const section = remote ? 'Remote' : 'Local';
      if (section !== lastSection) {
        const hdr = document.createElement('li');
        hdr.className = 'branch-group-header';
        hdr.textContent = section;
        $branchList.appendChild(hdr);
        lastSection = section;
      }
      const li = document.createElement('li');
      li.className = 'branch-option' + (name === branchData.current ? ' current' : '');
      li.innerHTML = `<span class="branch-option-name">${esc(name)}</span>` +
        (name === branchData.current ? '<span class="branch-option-check">✓</span>' : '') +
        (remote ? '<span class="branch-option-remote">↓</span>' : '');
      li.addEventListener('click', () => checkoutBranch(name));
      $branchList.appendChild(li);
    }
  }

  async function checkoutBranch(branch) {
    if (branch === branchData.current) return closeCombo();
    closeCombo();
    const proj = getProject(selectedId);
    if (!proj) return;
    $branchTrigger.disabled = true;
    $branchSpinner.style.display = '';
    const res = await fetch(`/api/projects/${selectedId}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch, restart: proj.running }),
    });
    const data = await res.json();
    $branchTrigger.disabled = false;
    $branchSpinner.style.display = 'none';
    if (data.ok) {
      branchData.current = branch;
      $branchLabel.textContent = branch;
    }
  }

  function loadGitMeta(id) {
    clearGitMeta();
    branchData = { local: [], remote: [], current: '' };

    fetch(`/api/projects/${id}/git`)
      .then(r => r.json())
      .then(({ branch, githubUrl }) => {
        if (id !== selectedId) return;
        let any = false;
        if (branch) {
          branchData.current = branch;
          $branchLabel.textContent = branch;
          $gitBranch.style.display = '';
          any = true;
        }
        if (githubUrl) {
          const repoName = githubUrl.replace('https://github.com/', '');
          $gitRepoName.textContent = repoName;
          $gitRepoLink.href = githubUrl;
          $gitRepoLink.style.display = '';
          any = true;
        }
        if (any) $gitMeta.style.display = '';
      });

    // Load local branches first (fast)
    fetch(`/api/projects/${id}/branches`)
      .then(r => r.json())
      .then(({ branches, current }) => {
        if (id !== selectedId) return;
        branchData.local = branches;
        if (current) { branchData.current = current; $branchLabel.textContent = current; }
        $gitBranch.style.display = '';
        $gitMeta.style.display = '';
      });

    // Then fetch GitHub branches in background (may be slower)
    fetch(`/api/projects/${id}/github-branches`)
      .then(r => r.json())
      .then(({ branches }) => {
        if (id !== selectedId || !branches?.length) return;
        branchData.remote = branches;
      });
  }

  // --- Actions ---
  function selectProject(id) {
    selectedId = id;
    pushRecent(id);
    $logOutput.innerHTML = '';
    renderList();
    renderPanel();
    loadGitMeta(id);

    // Load existing logs
    fetch(`/api/projects/${id}/logs`)
      .then(r => r.json())
      .then(data => {
        for (const line of data.logs) appendLog(line);
      });
  }

  async function installProject(id, andStart = false) {
    const proj = getProject(id);
    if (!proj) return;
    const script = id === selectedId ? $scriptSelect.value : proj.defaultScript;
    proj.installing = true;
    renderList();
    if (id === selectedId) updatePanelStatus(proj);
    await fetch(`/api/projects/${id}/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ andStart, script }),
    });
  }

  async function quickStart(id) {
    const proj = getProject(id);
    if (!proj) return;
    if (proj.installed === false) {
      return installProject(id, true);
    }
    await fetch(`/api/projects/${id}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ script: proj.defaultScript }),
    });
  }

  async function stopProject(id) {
    await fetch(`/api/projects/${id}/stop`, { method: 'POST' });
  }

  // --- Controls ---
  $startBtn.addEventListener('click', async () => {
    if (!selectedId) return;
    const script = $scriptSelect.value;
    const port = $portInput.value ? parseInt($portInput.value) : null;
    await fetch(`/api/projects/${selectedId}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ script, port }),
    });
  });

  $installStartBtn.addEventListener('click', () => {
    if (selectedId) installProject(selectedId, true);
  });

  $installBtn.addEventListener('click', () => {
    if (selectedId) installProject(selectedId, false);
  });

  $stopBtn.addEventListener('click', () => {
    if (selectedId) stopProject(selectedId);
  });

  $clearBtn.addEventListener('click', () => {
    $logOutput.innerHTML = '';
  });

  $logoHome.addEventListener('click', () => {
    selectedId = null;
    renderList();
    renderPanel();
  });

  $rescanBtn.addEventListener('click', async () => {
    $rescanBtn.textContent = '↻';
    await fetch('/api/rescan', { method: 'POST' });
    await loadProjects();
    if (selectedId) renderPanel();
    setTimeout(() => ($rescanBtn.textContent = '⟳'), 800);
  });

  $search.addEventListener('input', renderList);

  $logOutput.addEventListener('scroll', () => {
    const el = $logOutput;
    autoScroll = el.scrollTop + el.clientHeight >= el.scrollHeight - 20;
  });

  // --- WebSocket ---
  function connectWS() {
    ws = new WebSocket(`ws://${location.host}`);

    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);

      if (msg.type === 'log') {
        if (msg.id === selectedId) appendLog(msg.line);
      }

      if (msg.type === 'status') {
        const proj = getProject(msg.id);
        if (proj) {
          proj.running = msg.running;
          proj.port = msg.port;
          proj.script = msg.script;
          proj.external = msg.external || false;
        }
        renderList();
        updateRunningCount();
        renderDashboard();
        if (msg.id === selectedId) updatePanelStatus(getProject(msg.id) || {});
      }

      if (msg.type === 'installing') {
        const proj = getProject(msg.id);
        if (proj) proj.installing = true;
        renderList();
        renderDashboard();
        if (msg.id === selectedId) updatePanelStatus(getProject(msg.id) || {});
      }

      if (msg.type === 'installed') {
        const proj = getProject(msg.id);
        if (proj) { proj.installed = msg.installed; proj.installing = false; }
        renderList();
        renderDashboard();
        if (msg.id === selectedId) updatePanelStatus(getProject(msg.id) || {});
      }

      if (msg.type === 'branch') {
        if (msg.id === selectedId) {
          branchData.current = msg.branch;
          $branchLabel.textContent = msg.branch;
        }
      }

      if (msg.type === 'project_added') {
        projects.push(msg.project);
        renderList();
        updateRunningCount();
        renderDashboard();
      }

      if (msg.type === 'project_removed') {
        projects = projects.filter(p => p.id !== msg.id);
        if (selectedId === msg.id) {
          selectedId = null;
          renderPanel();
        }
        renderList();
        updateRunningCount();
        renderDashboard();
      }
    };

    ws.onclose = () => setTimeout(connectWS, 2000);
  }

  const NPM_SHORTHANDS = new Set(['start', 'stop', 'test', 'restart']);
  function npmCmd(script) {
    return NPM_SHORTHANDS.has(script) ? `npm ${script}` : `npm run ${script}`;
  }

  function esc(str) {
    return str.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // --- Onboarding ---
  const $onboarding = document.getElementById('onboarding');
  const $folderInput = document.getElementById('folder-input');
  const $pickFolderBtn = document.getElementById('pick-folder-btn');
  const $folderHint = document.getElementById('folder-hint');
  const $folderSuggestions = document.getElementById('folder-suggestions');
  const $onboardGoBtn = document.getElementById('onboard-go-btn');

  function setFolder(val) {
    $folderInput.value = val;
    $folderHint.textContent = '✓ Looks good';
    $folderHint.className = 'onboarding-hint ok';
    if (syscheckPassed) $onboardGoBtn.disabled = false;
  }

  const $syscheck = document.getElementById('syscheck');
  let syscheckPassed = false;

  function showOnboarding() {
    $onboarding.style.display = 'flex';
    $folderInput.value = '';
    $pickFolderBtn.style.display = window.depot?.isElectron ? '' : 'none';

    fetch('/api/system-check')
      .then(r => r.json())
      .then(({ node, npm, git, gh }) => {
        const required = [
          { label: 'Node.js', detail: node.version || 'not found', ok: node.ok, note: node.ok ? '' : `requires ${node.required}` },
          { label: 'npm',     detail: npm.version  || 'not found', ok: npm.ok  },
          { label: 'git',     detail: git.version  || 'not found', ok: git.ok  },
        ];
        const ghDetail = !gh.installed ? 'not installed'
          : !gh.authed ? 'not authenticated — run: gh auth login'
          : `authenticated`;
        const ghNote = !gh.installed ? 'install from cli.github.com for branch features'
          : !gh.authed ? 'run gh auth login to enable remote branch listing'
          : '';
        const optional = [
          { label: 'GitHub CLI', detail: gh.version ? `v${gh.version} · ${ghDetail}` : ghDetail, ok: gh.ok, note: ghNote },
        ];
        const allOk = required.every(c => c.ok);

        function renderRow(c) {
          const state = c.ok ? 'ok' : (c.optional ? 'warn' : 'fail');
          const icon  = c.ok ? '✓' : (c.optional ? '○' : '✕');
          return `<li class="syscheck-item ${state}">
            <span class="syscheck-icon">${icon}</span>
            <span class="syscheck-label">${c.label}</span>
            <span class="syscheck-detail">${c.detail}${c.note ? ` — ${c.note}` : ''}</span>
          </li>`;
        }

        $syscheck.innerHTML = `
          <div class="syscheck-title">Requirements</div>
          <ul class="syscheck-list">
            ${required.map(renderRow).join('')}
          </ul>
          <div class="syscheck-title syscheck-title-optional">Optional</div>
          <ul class="syscheck-list">
            ${optional.map(c => renderRow({ ...c, optional: true })).join('')}
          </ul>
          ${allOk ? '' : '<p class="syscheck-warn">Install missing requirements before continuing.</p>'}
        `;
        syscheckPassed = allOk;
        if (!allOk) $onboardGoBtn.disabled = true;
        else if ($folderInput.value.trim().length >= 3) $onboardGoBtn.disabled = false;
      });

    fetch('/api/config/suggest')
      .then(r => r.json())
      .then(({ suggestions }) => {
        $folderSuggestions.innerHTML = '';
        if (suggestions.length === 0) return;

        // Pre-fill with the best match
        setFolder(suggestions[0]);

        // Show all as clickable chips if more than one
        if (suggestions.length > 1) {
          const label = document.createElement('p');
          label.className = 'suggestions-label';
          label.textContent = 'Detected folders:';
          $folderSuggestions.appendChild(label);

          const chips = document.createElement('div');
          chips.className = 'suggestion-chips';
          for (const s of suggestions) {
            const chip = document.createElement('button');
            chip.className = 'suggestion-chip' + (s === suggestions[0] ? ' active' : '');
            chip.textContent = s.replace(window.__home || '', '~');
            chip.addEventListener('click', () => {
              document.querySelectorAll('.suggestion-chip').forEach(c => c.classList.remove('active'));
              chip.classList.add('active');
              setFolder(s);
            });
            chips.appendChild(chip);
          }
          $folderSuggestions.appendChild(chips);
        }
      });
  }

  function hideOnboarding() {
    $onboarding.style.display = 'none';
  }

  function validateFolder(val) {
    if (!val || val.trim().length < 3) {
      $folderHint.textContent = '';
      $folderHint.className = 'onboarding-hint';
      $onboardGoBtn.disabled = true;
      return;
    }
    $folderHint.textContent = 'Checking…';
    $folderHint.className = 'onboarding-hint';
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectsDir: val.trim(), dryRun: true }),
    }).then(() => {
      $folderHint.textContent = '✓ Looks good';
      $folderHint.className = 'onboarding-hint ok';
      if (syscheckPassed) $onboardGoBtn.disabled = false;
    }).catch(() => {
      $folderHint.textContent = 'Could not read that folder';
      $folderHint.className = 'onboarding-hint err';
      $onboardGoBtn.disabled = true;
    });
    $onboardGoBtn.disabled = false;
    $folderHint.textContent = '';
  }

  $folderInput.addEventListener('input', () => validateFolder($folderInput.value));

  $pickFolderBtn?.addEventListener('click', async () => {
    const folder = await window.depot.pickFolder();
    if (folder) {
      $folderInput.value = folder;
      $folderHint.textContent = '✓ Looks good';
      $folderHint.className = 'onboarding-hint ok';
      if (syscheckPassed) $onboardGoBtn.disabled = false;
    }
  });

  $onboardGoBtn?.addEventListener('click', async () => {
    const dir = $folderInput.value.trim();
    if (!dir) return;
    $onboardGoBtn.disabled = true;
    $onboardGoBtn.textContent = 'Setting up…';
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectsDir: dir }),
    });
    const data = await res.json();
    if (data.ok) {
      hideOnboarding();
      await loadProjects();
      connectWS();
    }
  });

  // Flag Electron so CSS can adjust for the traffic-light buttons
  if (window.depot?.isElectron) {
    document.body.classList.add('is-electron');
  }

  // --- Init ---
  fetch('/api/config')
    .then(r => r.json())
    .then(cfg => {
      if (!cfg.projectsDir) {
        showOnboarding();
      } else {
        hideOnboarding();
        loadProjects().then(connectWS);
      }
    });
})();
