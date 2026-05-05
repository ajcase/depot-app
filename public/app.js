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

  function renderPanel() {
    const proj = getProject(selectedId);
    if (!proj) {
      $mainEmpty.style.display = '';
      $panel.style.display = 'none';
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
        if (msg.id === selectedId) updatePanelStatus(getProject(msg.id) || {});
      }

      if (msg.type === 'installing') {
        const proj = getProject(msg.id);
        if (proj) proj.installing = true;
        renderList();
        if (msg.id === selectedId) updatePanelStatus(getProject(msg.id) || {});
      }

      if (msg.type === 'installed') {
        const proj = getProject(msg.id);
        if (proj) { proj.installed = msg.installed; proj.installing = false; }
        renderList();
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
      }

      if (msg.type === 'project_removed') {
        projects = projects.filter(p => p.id !== msg.id);
        if (selectedId === msg.id) {
          selectedId = null;
          renderPanel();
        }
        renderList();
        updateRunningCount();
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
    $onboardGoBtn.disabled = false;
  }

  function showOnboarding() {
    $onboarding.style.display = 'flex';
    $folderInput.value = '';
    $pickFolderBtn.style.display = window.depot?.isElectron ? '' : 'none';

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
      $onboardGoBtn.disabled = false;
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
      $onboardGoBtn.disabled = false;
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
