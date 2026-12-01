/* =========================================================
   ASTRAL OS — Core Kernel, Window Manager, Apps & Auto-Updater
   ========================================================= */

(function () {
  'use strict';

  const CURRENT_BUILD = '2026-12-01.1';
  const STORAGE_KEYS = {
    FS: 'astral_os_fs_v1',
    PREFS: 'astral_os_prefs_v1',
    GAMES: 'astral_os_games_v1',
    ICONS: 'astral_os_icons_v1'
  };

  /* ================= STATE & PREFERENCES ================= */
  const defaultPrefs = {
    wallpaper: 'nebula',
    accent: 'nebula',
    starfield: true,
    highContrast: false,
    chimes: true
  };

  let prefs = Object.assign({}, defaultPrefs, safeJSONParse(localStorage.getItem(STORAGE_KEYS.PREFS), {}));

  function savePrefs() {
    localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify(prefs));
    applyPrefs();
  }

  function applyPrefs() {
    document.documentElement.setAttribute('data-accent', prefs.accent);
    document.documentElement.setAttribute('data-contrast', prefs.highContrast ? 'high' : 'normal');

    const wpLayer = document.getElementById('wallpaper-layer');
    wpLayer.className = 'wallpaper-layer wallpaper-' + prefs.wallpaper;

    const sfCanvas = document.getElementById('starfield-canvas');
    sfCanvas.style.display = prefs.starfield ? 'block' : 'none';

    document.getElementById('qs-starfield-toggle')?.classList.toggle('active', prefs.starfield);
    document.getElementById('qs-glass-toggle')?.classList.toggle('active', prefs.highContrast);
    document.getElementById('qs-sound-toggle')?.classList.toggle('active', prefs.chimes);
  }

  function safeJSONParse(str, fallback) {
    try {
      return str ? JSON.parse(str) : fallback;
    } catch {
      return fallback;
    }
  }

  /* ================= OPTIONAL CHIME AUDIO ================= */
  function playChime(freq = 520, duration = 0.08) {
    if (!prefs.chimes) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.03, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {
      // Blocked by school audio policy; ignore silently
    }
  }

  /* ================= TOAST NOTIFICATIONS ================= */
  function notify(message, timeout = 3500) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 250);
    }, timeout);
  }

  /* ================= VIRTUAL FILE SYSTEM ================= */
  const defaultFS = {
    '/': { type: 'folder', children: ['Desktop', 'Documents', 'Media', 'Downloads'] },
    '/Desktop': { type: 'folder', children: ['Welcome.txt'] },
    '/Documents': { type: 'folder', children: ['Project_Notes.md'] },
    '/Media': { type: 'folder', children: [] },
    '/Downloads': { type: 'folder', children: [] },
    '/Desktop/Welcome.txt': {
      type: 'file',
      mime: 'text/plain',
      content: 'Welcome to Astral OS!\n\nBuilt for GitHub Pages and school-managed Chromebooks.\n\nTips:\n- Right-click the desktop to create new files or folders.\n- Drag local files directly into File Explorer.\n- Open Astral Terminal to explore commands (type "help").'
    },
    '/Documents/Project_Notes.md': {
      type: 'file',
      mime: 'text/markdown',
      content: '# Astral Web OS\n\n- Build Version: ' + CURRENT_BUILD + '\n- Theme: Deep Space\n- Storage: Local persistent virtual drive + local file upload.'
    }
  };

  let vfs = safeJSONParse(localStorage.getItem(STORAGE_KEYS.FS), null) || defaultFS;

  function saveFS() {
    try {
      localStorage.setItem(STORAGE_KEYS.FS, JSON.stringify(vfs));
    } catch (e) {
      notify('Storage limit reached! Large media files stay in session memory.');
    }
  }

  // Session-only blob URLs for large local files (audio/video/PDFs) so Chromebooks don't hit localStorage quota
  const sessionBlobs = {};

  function normalizePath(path) {
    if (!path || path === '/') return '/';
    return path.replace(/\/+/g, '/').replace(/\/$/, '');
  }

  function getParentPath(path) {
    const clean = normalizePath(path);
    if (clean === '/') return '/';
    const idx = clean.lastIndexOf('/');
    return idx <= 0 ? '/' : clean.slice(0, idx);
  }

  function getBaseName(path) {
    const clean = normalizePath(path);
    if (clean === '/') return '/';
    return clean.slice(clean.lastIndexOf('/') + 1);
  }

  function fsCreateFolder(parentPath, name) {
    const parent = normalizePath(parentPath);
    const cleanName = name.trim().replace(/[\/\\]/g, '_');
    if (!cleanName || !vfs[parent] || vfs[parent].type !== 'folder') return false;
    const fullPath = parent === '/' ? '/' + cleanName : parent + '/' + cleanName;
    if (vfs[fullPath]) return false;
    vfs[fullPath] = { type: 'folder', children: [] };
    vfs[parent].children.push(cleanName);
    saveFS();
    return fullPath;
  }

  function fsWriteFile(parentPath, name, content, mime = 'text/plain', blobUrl = null) {
    const parent = normalizePath(parentPath);
    const cleanName = name.trim().replace(/[\/\\]/g, '_');
    if (!cleanName || !vfs[parent] || vfs[parent].type !== 'folder') return false;
    const fullPath = parent === '/' ? '/' + cleanName : parent + '/' + cleanName;
    if (!vfs[fullPath]) {
      vfs[parent].children.push(cleanName);
    }
    if (blobUrl) {
      sessionBlobs[fullPath] = blobUrl;
      vfs[fullPath] = { type: 'file', mime, isSessionBlob: true };
    } else {
      vfs[fullPath] = { type: 'file', mime, content };
    }
    saveFS();
    return fullPath;
  }

  function fsDelete(path) {
    const clean = normalizePath(path);
    if (clean === '/' || !vfs[clean]) return false;
    if (vfs[clean].type === 'folder') {
      [...vfs[clean].children].forEach(child => {
        fsDelete(clean === '/' ? '/' + child : clean + '/' + child);
      });
    }
    const parent = getParentPath(clean);
    const base = getBaseName(clean);
    if (vfs[parent]) {
      vfs[parent].children = vfs[parent].children.filter(c => c !== base);
    }
    delete vfs[clean];
    delete sessionBlobs[clean];
    saveFS();
    return true;
  }

  /* ================= APPLICATION REGISTRY ================= */
  const APPS = [
    { id: 'explorer', name: 'File Explorer', icon: '📁', width: 680, height: 440, desktop: true },
    { id: 'editor', name: 'Text Editor', icon: '📝', width: 620, height: 430, desktop: true },
    { id: 'calculator', name: 'Calculator', icon: '🧮', width: 320, height: 450, desktop: true },
    { id: 'image', name: 'Image Viewer', icon: '🖼️', width: 600, height: 440, desktop: true },
    { id: 'media', name: 'Media Player', icon: '🎬', width: 600, height: 430, desktop: true },
    { id: 'pdf', name: 'PDF Viewer', icon: '📕', width: 660, height: 480, desktop: true },
    { id: 'games', name: 'Game Launcher', icon: '🕹️', width: 680, height: 460, desktop: true },
    { id: 'terminal', name: 'Astral Terminal', icon: '⌨️', width: 600, height: 390, desktop: true },
    { id: 'settings', name: 'Settings', icon: '⚙️', width: 560, height: 420, desktop: true }
  ];

  /* ================= WINDOW MANAGER ================= */
  let windows = [];
  let topZ = 20;
  let winCounter = 0;
  const dirtyEditors = new Set(); // Tracks unsaved text editors for safe auto-reload

  function createWindow(appId, launchData = {}) {
    const app = APPS.find(a => a.id === appId);
    if (!app) return;

    winCounter++;
    const winId = 'win-' + winCounter;
    const container = document.getElementById('windows-container');

    const offset = (windows.length % 7) * 26;
    const maxW = container.clientWidth || window.innerWidth;
    const maxH = container.clientHeight || (window.innerHeight - 46);
    const width = Math.min(app.width, maxW - 20);
    const height = Math.min(app.height, maxH - 20);
    const left = Math.max(10, Math.min(60 + offset, maxW - width - 10));
    const top = Math.max(10, Math.min(35 + offset, maxH - height - 10));

    const winEl = document.createElement('section');
    winEl.className = 'os-window active';
    winEl.id = winId;
    winEl.style.width = width + 'px';
    winEl.style.height = height + 'px';
    winEl.style.left = left + 'px';
    winEl.style.top = top + 'px';
    winEl.style.zIndex = ++topZ;

    winEl.innerHTML = `
      <header class="window-header">
        <div class="window-title-wrap">
          <span>${app.icon}</span>
          <span class="window-title-text">${launchData.title || app.name}</span>
        </div>
        <div class="window-controls">
          <button class="win-btn min" title="Minimize">─</button>
          <button class="win-btn max" title="Maximize">□</button>
          <button class="win-btn close" title="Close">✕</button>
        </div>
      </header>
      <div class="window-body"></div>
      <div class="window-resize-handle"></div>
    `;

    container.appendChild(winEl);

    const winObj = {
      id: winId,
      appId: app.id,
      title: launchData.title || app.name,
      icon: app.icon,
      el: winEl,
      minimized: false,
      maximized: false
    };

    windows.push(winObj);
    focusWindow(winId);
    setupWindowEvents(winObj);
    renderTaskbar();
    playChime(580, 0.06);

    const bodyEl = winEl.querySelector('.window-body');
    mountApp(app.id, bodyEl, winObj, launchData);
    return winObj;
  }

  function focusWindow(winId) {
    windows.forEach(w => {
      const isTarget = w.id === winId;
      w.el.classList.toggle('active', isTarget);
      if (isTarget) {
        w.minimized = false;
        w.el.classList.remove('minimized');
        w.el.style.zIndex = ++topZ;
      }
    });
    renderTaskbar();
  }

  function closeWindow(winId) {
    const idx = windows.findIndex(w => w.id === winId);
    if (idx === -1) return;
    if (dirtyEditors.has(winId)) {
      if (!confirm('You have unsaved changes in this document. Close anyway?')) return;
      dirtyEditors.delete(winId);
    }
    windows[idx].el.remove();
    windows.splice(idx, 1);
    renderTaskbar();
    playChime(380, 0.06);
  }

  function toggleMinimize(winId) {
    const win = windows.find(w => w.id === winId);
    if (!win) return;
    win.minimized = !win.minimized;
    win.el.classList.toggle('minimized', win.minimized);
    if (!win.minimized) focusWindow(winId);
    else renderTaskbar();
  }

  function toggleMaximize(winId) {
    const win = windows.find(w => w.id === winId);
    if (!win) return;
    win.maximized = !win.maximized;
    win.el.classList.toggle('maximized', win.maximized);
    focusWindow(winId);
  }

  function setupWindowEvents(winObj) {
    const el = winObj.el;
    const header = el.querySelector('.window-header');
    const resizeHandle = el.querySelector('.window-resize-handle');
    const snapPreview = document.getElementById('snap-preview');

    el.addEventListener('mousedown', () => focusWindow(winObj.id));

    el.querySelector('.min').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMinimize(winObj.id);
    });
    el.querySelector('.max').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMaximize(winObj.id);
    });
    el.querySelector('.close').addEventListener('click', (e) => {
      e.stopPropagation();
      closeWindow(winObj.id);
    });

    header.addEventListener('dblclick', () => toggleMaximize(winObj.id));

    // Dragging + Edge Snapping
    let isDragging = false;
    let startX, startY, origLeft, origTop, snapSide = null;

    header.addEventListener('mousedown', (e) => {
      if (e.target.closest('.window-controls') || winObj.maximized) return;
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origLeft = el.offsetLeft;
      origTop = el.offsetTop;
      document.body.style.cursor = 'grabbing';
    });

    // Resizing
    let isResizing = false;
    let startW, startH;

    resizeHandle.addEventListener('mousedown', (e) => {
      if (winObj.maximized) return;
      e.stopPropagation();
      isResizing = true;
      startX = e.clientX;
      startY = e.clientY;
      startW = el.offsetWidth;
      startH = el.offsetHeight;
    });

    window.addEventListener('mousemove', (e) => {
      if (isDragging) {
        const container = document.getElementById('windows-container');
        const maxLeft = container.clientWidth - 80;
        const maxTop = container.clientHeight - 38;
        const newLeft = Math.max(-el.offsetWidth + 80, Math.min(origLeft + (e.clientX - startX), maxLeft));
        const newTop = Math.max(0, Math.min(origTop + (e.clientY - startY), maxTop));
        el.style.left = newLeft + 'px';
        el.style.top = newTop + 'px';

        // Edge snap detection
        if (e.clientX <= 12) {
          snapSide = 'left';
          snapPreview.classList.remove('hidden');
          snapPreview.style.left = '6px';
          snapPreview.style.right = '50%';
        } else if (e.clientX >= window.innerWidth - 12) {
          snapSide = 'right';
          snapPreview.classList.remove('hidden');
          snapPreview.style.left = '50%';
          snapPreview.style.right = '6px';
        } else {
          snapSide = null;
          snapPreview.classList.add('hidden');
        }
      } else if (isResizing) {
        const newW = Math.max(300, startW + (e.clientX - startX));
        const newH = Math.max(200, startH + (e.clientY - startY));
        el.style.width = newW + 'px';
        el.style.height = newH + 'px';
      }
    });

    window.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        document.body.style.cursor = '';
        snapPreview.classList.add('hidden');
        if (snapSide === 'left') {
          el.style.left = '0px';
          el.style.top = '0px';
          el.style.width = '50%';
          el.style.height = '100%';
        } else if (snapSide === 'right') {
          el.style.left = '50%';
          el.style.top = '0px';
          el.style.width = '50%';
          el.style.height = '100%';
        }
        snapSide = null;
      }
      if (isResizing) {
        isResizing = false;
      }
    });
  }

  function renderTaskbar() {
    const bar = document.getElementById('taskbar-apps');
    bar.innerHTML = '';
    windows.forEach(w => {
      const btn = document.createElement('button');
      btn.className = 'taskbar-app-item' + (!w.minimized && w.el.classList.contains('active') ? ' active' : '');
      btn.innerHTML = `<span>${w.icon}</span><span>${w.title}</span>`;
      btn.addEventListener('click', () => {
        if (w.minimized || !w.el.classList.contains('active')) {
          focusWindow(w.id);
        } else {
          toggleMinimize(w.id);
        }
      });
      bar.appendChild(btn);
    });
  }

  /* ================= DESKTOP ICONS & START MENU ================= */
  function renderDesktopIcons() {
    const container = document.getElementById('desktop-icons');
    container.innerHTML = '';
    const savedPositions = safeJSONParse(localStorage.getItem(STORAGE_KEYS.ICONS), {});

    let col = 0;
    let row = 0;
    const maxRows = Math.max(1, Math.floor((window.innerHeight - 70) / 96));

    APPS.filter(a => a.desktop).forEach((app) => {
      const iconEl = document.createElement('div');
      iconEl.className = 'desktop-icon';
      iconEl.dataset.appId = app.id;

      const pos = savedPositions[app.id] || {
        left: 14 + col * 94,
        top: 14 + row * 94
      };
      iconEl.style.left = pos.left + 'px';
      iconEl.style.top = pos.top + 'px';

      row++;
      if (row >= maxRows) {
        row = 0;
        col++;
      }

      iconEl.innerHTML = `
        <div class="desktop-icon-glyph">${app.icon}</div>
        <div class="desktop-icon-label">${app.name}</div>
      `;

      iconEl.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.desktop-icon').forEach(i => i.classList.remove('selected'));
        iconEl.classList.add('selected');
      });

      iconEl.addEventListener('dblclick', () => createWindow(app.id));

      // Draggable Desktop Icon
      let dragging = false, sx, sy, ol, ot;
      iconEl.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        dragging = true;
        sx = e.clientX;
        sy = e.clientY;
        ol = iconEl.offsetLeft;
        ot = iconEl.offsetTop;
      });
      window.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        const nl = Math.max(4, Math.min(ol + (e.clientX - sx), window.innerWidth - 90));
        const nt = Math.max(4, Math.min(ot + (e.clientY - sy), window.innerHeight - 135));
        iconEl.style.left = nl + 'px';
        iconEl.style.top = nt + 'px';
      });
      window.addEventListener('mouseup', () => {
        if (!dragging) return;
        dragging = false;
        const current = safeJSONParse(localStorage.getItem(STORAGE_KEYS.ICONS), {});
        current[app.id] = { left: iconEl.offsetLeft, top: iconEl.offsetTop };
        localStorage.setItem(STORAGE_KEYS.ICONS, JSON.stringify(current));
      });

      container.appendChild(iconEl);
    });
  }

  function renderStartMenu(filter = '') {
    const grid = document.getElementById('start-apps-grid');
    grid.innerHTML = '';
    const q = filter.trim().toLowerCase();
    APPS.filter(a => a.name.toLowerCase().includes(q)).forEach(app => {
      const tile = document.createElement('button');
      tile.className = 'start-app-tile';
      tile.innerHTML = `<span>${app.icon}</span><span>${app.name}</span>`;
      tile.addEventListener('click', () => {
        createWindow(app.id);
        closeFlyouts();
      });
      grid.appendChild(tile);
    });
  }

  function closeFlyouts() {
    document.getElementById('start-menu').classList.add('hidden');
    document.getElementById('quick-settings').classList.add('hidden');
    document.getElementById('context-menu').classList.add('hidden');
  }

  /* ================= HELPER: OPEN FILE IN APPROPRIATE APP ================= */
  function openVirtualFile(fullPath) {
    const entry = vfs[fullPath];
    if (!entry) return;
    if (entry.type === 'folder') {
      createWindow('explorer', { path: fullPath });
      return;
    }
    const name = getBaseName(fullPath);
    const ext = name.split('.').pop().toLowerCase();

    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext) || (entry.mime && entry.mime.startsWith('image/'))) {
      createWindow('image', { title: name, filePath: fullPath });
    } else if (['mp3', 'wav', 'ogg', 'mp4', 'webm'].includes(ext) || (entry.mime && (entry.mime.startsWith('audio/') || entry.mime.startsWith('video/')))) {
      createWindow('media', { title: name, filePath: fullPath });
    } else if (ext === 'pdf' || entry.mime === 'application/pdf') {
      createWindow('pdf', { title: name, filePath: fullPath });
    } else {
      createWindow('editor', { title: name, filePath: fullPath });
    }
  }

  function handleImportedLocalFiles(fileList, targetFolder = '/Downloads') {
    Array.from(fileList).forEach(file => {
      const ext = file.name.split('.').pop().toLowerCase();
      const isText = file.type.startsWith('text/') || ['txt', 'md', 'json', 'js', 'html', 'css', 'csv'].includes(ext);

      if (isText) {
        const reader = new FileReader();
        reader.onload = () => {
          fsWriteFile(targetFolder, file.name, reader.result, file.type || 'text/plain');
          notify(`Imported "${file.name}" to ${targetFolder}`);
          window.dispatchEvent(new Event('astral-fs-updated'));
        };
        reader.readAsText(file);
      } else {
        const blobUrl = URL.createObjectURL(file);
        fsWriteFile(targetFolder, file.name, '', file.type || 'application/octet-stream', blobUrl);
        notify(`Loaded "${file.name}" into ${targetFolder}`);
        window.dispatchEvent(new Event('astral-fs-updated'));
      }
    });
  }

  /* ================= APPLICATION IMPLEMENTATIONS ================= */
  function mountApp(appId, bodyEl, winObj, launchData) {
    switch (appId) {
      case 'explorer': return mountExplorer(bodyEl, launchData);
      case 'editor': return mountEditor(bodyEl, winObj, launchData);
      case 'calculator': return mountCalculator(bodyEl);
      case 'image': return mountImageViewer(bodyEl, launchData);
      case 'media': return mountMediaPlayer(bodyEl, launchData);
      case 'pdf': return mountPdfViewer(bodyEl, launchData);
      case 'games': return mountGameLauncher(bodyEl);
      case 'terminal': return mountTerminal(bodyEl);
      case 'settings': return mountSettings(bodyEl);
    }
  }

  /* --- 1. FILE EXPLORER --- */
  function mountExplorer(bodyEl, launchData) {
    let currentPath = launchData.path || '/Desktop';

    bodyEl.innerHTML = `
      <div class="app-toolbar">
        <button class="app-btn" data-act="up">⬆️ Up</button>
        <input type="text" class="app-input" id="fe-path-input" style="flex:1" readonly />
        <button class="app-btn" data-act="new-folder">+ Folder</button>
        <button class="app-btn" data-act="new-file">+ Text File</button>
        <label class="app-btn primary" style="cursor:pointer;">
          📂 Open Local Files
          <input type="file" multiple hidden id="fe-file-input" />
        </label>
        <label class="app-btn" style="cursor:pointer;" title="Select a local folder">
          🗂️ Open Folder
          <input type="file" webkitdirectory directory multiple hidden id="fe-folder-input" />
        </label>
      </div>
      <div class="fe-layout">
        <div class="fe-sidebar">
          <button class="fe-nav-btn" data-nav="/">🌌 Root (/)</button>
          <button class="fe-nav-btn" data-nav="/Desktop">🖥️ Desktop</button>
          <button class="fe-nav-btn" data-nav="/Documents">📄 Documents</button>
          <button class="fe-nav-btn" data-nav="/Media">🎬 Media</button>
          <button class="fe-nav-btn" data-nav="/Downloads">⬇️ Downloads</button>
        </div>
        <div class="fe-main fe-dropzone" id="fe-dropzone">
          <div class="fe-grid" id="fe-grid"></div>
        </div>
      </div>
    `;

    const grid = bodyEl.querySelector('#fe-grid');
    const pathInput = bodyEl.querySelector('#fe-path-input');
    const dropzone = bodyEl.querySelector('#fe-dropzone');

    function render() {
      if (!vfs[currentPath]) currentPath = '/';
      pathInput.value = currentPath;
      bodyEl.querySelectorAll('.fe-nav-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.nav === currentPath);
      });

      grid.innerHTML = '';
      const children = vfs[currentPath]?.children || [];
      if (children.length === 0) {
        grid.innerHTML = `<div style="grid-column:1/-1;color:var(--text-secondary);padding:20px;text-align:center;">Folder is empty. Drag & drop local files here or click "Open Local Files".</div>`;
        return;
      }

      children.forEach(name => {
        const full = currentPath === '/' ? '/' + name : currentPath + '/' + name;
        const item = vfs[full];
        if (!item) return;

        let icon = '📄';
        if (item.type === 'folder') icon = '📁';
        else if (/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(name)) icon = '🖼️';
        else if (/\.(mp3|wav|ogg|mp4|webm)$/i.test(name)) icon = '🎬';
        else if (/\.pdf$/i.test(name)) icon = '📕';

        const card = document.createElement('div');
        card.className = 'fe-item';
        card.innerHTML = `
          <div class="fe-item-icon">${icon}</div>
          <div class="fe-item-name">${name}</div>
        `;
        card.addEventListener('dblclick', () => {
          if (item.type === 'folder') {
            currentPath = full;
            render();
          } else {
            openVirtualFile(full);
          }
        });
        card.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (confirm(`Delete "${name}"?`)) {
            fsDelete(full);
            render();
          }
        });
        grid.appendChild(card);
      });
    }

    bodyEl.querySelector('[data-act="up"]').addEventListener('click', () => {
      currentPath = getParentPath(currentPath);
      render();
    });

    bodyEl.querySelector('[data-act="new-folder"]').addEventListener('click', () => {
      const name = prompt('New folder name:');
      if (name && fsCreateFolder(currentPath, name)) render();
    });

    bodyEl.querySelector('[data-act="new-file"]').addEventListener('click', () => {
      const name = prompt('New file name (e.g. notes.txt):', 'untitled.txt');
      if (name && fsWriteFile(currentPath, name, '')) render();
    });

    bodyEl.querySelectorAll('.fe-nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        currentPath = btn.dataset.nav;
        render();
      });
    });

    bodyEl.querySelector('#fe-file-input').addEventListener('change', (e) => {
      if (e.target.files.length) handleImportedLocalFiles(e.target.files, currentPath);
    });

    bodyEl.querySelector('#fe-folder-input').addEventListener('change', (e) => {
      if (e.target.files.length) handleImportedLocalFiles(e.target.files, currentPath);
    });

    // Drag and Drop support
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer.files.length) {
        handleImportedLocalFiles(e.dataTransfer.files, currentPath);
      }
    });

    window.addEventListener('astral-fs-updated', render);
    render();
  }

  /* --- 2. TEXT EDITOR --- */
  function mountEditor(bodyEl, winObj, launchData) {
    let activePath = launchData.filePath || null;
    const initialContent = activePath && vfs[activePath] ? (vfs[activePath].content || '') : '';

    bodyEl.innerHTML = `
      <div class="app-toolbar">
        <button class="app-btn" data-act="new">New</button>
        <label class="app-btn" style="cursor:pointer;">
          Open Local
          <input type="file" accept=".txt,.md,.js,.html,.css,.json,.csv,text/*" hidden id="ed-open-local" />
        </label>
        <button class="app-btn primary" data-act="save">Save to Astral</button>
        <button class="app-btn" data-act="download">Download File</button>
      </div>
      <textarea class="editor-textarea" placeholder="Start typing in Astral Text Editor..."></textarea>
      <div class="editor-status">
        <span id="ed-file-label">${activePath || 'Unsaved Document'}</span>
        <span id="ed-counts">0 chars</span>
      </div>
    `;

    const textarea = bodyEl.querySelector('.editor-textarea');
    const fileLabel = bodyEl.querySelector('#ed-file-label');
    const counts = bodyEl.querySelector('#ed-counts');
    textarea.value = initialContent;

    function updateStatus(isDirty = false) {
      counts.textContent = `${textarea.value.length} chars | ${textarea.value.split('\n').length} lines`;
      fileLabel.textContent = (activePath || 'Unsaved Document') + (isDirty ? ' *' : '');
      if (isDirty) dirtyEditors.add(winObj.id);
      else dirtyEditors.delete(winObj.id);
    }

    textarea.addEventListener('input', () => updateStatus(true));

    bodyEl.querySelector('[data-act="new"]').addEventListener('click', () => {
      activePath = null;
      textarea.value = '';
      updateStatus(false);
    });

    bodyEl.querySelector('#ed-open-local').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        textarea.value = reader.result;
        activePath = '/Documents/' + file.name;
        fsWriteFile('/Documents', file.name, reader.result, 'text/plain');
        updateStatus(false);
      };
      reader.readAsText(file);
    });

    bodyEl.querySelector('[data-act="save"]').addEventListener('click', () => {
      if (!activePath) {
        const name = prompt('Save file name in /Documents:', 'note.txt');
        if (!name) return;
        activePath = '/Documents/' + name.trim();
      }
      fsWriteFile(getParentPath(activePath), getBaseName(activePath), textarea.value, 'text/plain');
      updateStatus(false);
      notify(`Saved ${getBaseName(activePath)}`);
      window.dispatchEvent(new Event('astral-fs-updated'));
    });

    bodyEl.querySelector('[data-act="download"]').addEventListener('click', () => {
      const fileName = activePath ? getBaseName(activePath) : 'astral-note.txt';
      const blob = new Blob([textarea.value], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    });

    updateStatus(false);
  }

  /* --- 3. CALCULATOR --- */
  function mountCalculator(bodyEl) {
    let current = '0';
    let expr = '';

    bodyEl.innerHTML = `
      <div class="calc-wrap">
        <div class="calc-display">
          <div class="calc-expr" id="calc-expr"></div>
          <div class="calc-val" id="calc-val">0</div>
        </div>
        <div class="calc-grid">
          <button class="calc-btn op" data-k="C">C</button>
          <button class="calc-btn op" data-k="(">(</button>
          <button class="calc-btn op" data-k=")">)</button>
          <button class="calc-btn op" data-k="/">÷</button>
          <button class="calc-btn" data-k="7">7</button>
          <button class="calc-btn" data-k="8">8</button>
          <button class="calc-btn" data-k="9">9</button>
          <button class="calc-btn op" data-k="*">×</button>
          <button class="calc-btn" data-k="4">4</button>
          <button class="calc-btn" data-k="5">5</button>
          <button class="calc-btn" data-k="6">6</button>
          <button class="calc-btn op" data-k="-">−</button>
          <button class="calc-btn" data-k="1">1</button>
          <button class="calc-btn" data-k="2">2</button>
          <button class="calc-btn" data-k="3">3</button>
          <button class="calc-btn op" data-k="+">+</button>
          <button class="calc-btn" data-k="0">0</button>
          <button class="calc-btn" data-k=".">.</button>
          <button class="calc-btn op" data-k="DEL">⌫</button>
          <button class="calc-btn eq" data-k="=">=</button>
        </div>
      </div>
    `;

    const exprEl = bodyEl.querySelector('#calc-expr');
    const valEl = bodyEl.querySelector('#calc-val');

    function safeEvalMath(str) {
      if (!/^[0-9+\-*/().\s]+$/.test(str)) return 'Error';
      try {
        const res = Function('"use strict";return (' + str + ')')();
        return Number.isFinite(res) ? String(Math.round(res * 1e10) / 1e10) : 'Error';
      } catch {
        return 'Error';
      }
    }

    function press(k) {
      if (k === 'C') {
        current = '0';
        expr = '';
      } else if (k === 'DEL') {
        current = current.length > 1 ? current.slice(0, -1) : '0';
      } else if (k === '=') {
        expr = current;
        current = safeEvalMath(current);
      } else {
        if (current === '0' && /[0-9(]/.test(k)) current = k;
        else if (current === 'Error') current = k;
        else current += k;
      }
      exprEl.textContent = expr;
      valEl.textContent = current;
    }

    bodyEl.querySelectorAll('.calc-btn').forEach(btn => {
      btn.addEventListener('click', () => press(btn.dataset.k));
    });
  }

  /* --- 4. IMAGE VIEWER --- */
  function mountImageViewer(bodyEl, launchData) {
    let zoom = 1;
    let rotation = 0;
    let src = launchData.filePath && sessionBlobs[launchData.filePath] ? sessionBlobs[launchData.filePath] : '';

    bodyEl.innerHTML = `
      <div class="app-toolbar">
        <label class="app-btn primary" style="cursor:pointer;">
          Open Image
          <input type="file" accept="image/*" hidden id="img-input" />
        </label>
        <button class="app-btn" data-act="zoom-in">➕ Zoom In</button>
        <button class="app-btn" data-act="zoom-out">➖ Zoom Out</button>
        <button class="app-btn" data-act="rotate">🔄 Rotate 90°</button>
        <button class="app-btn" data-act="reset">Reset</button>
      </div>
      <div class="img-stage">
        <img id="iv-img" alt="Opened preview" style="${src ? '' : 'display:none;'}" src="${src}" />
        <div id="iv-placeholder" style="color:var(--text-secondary);${src ? 'display:none;' : ''}">Select a local image to view, zoom, and rotate.</div>
      </div>
    `;

    const img = bodyEl.querySelector('#iv-img');
    const placeholder = bodyEl.querySelector('#iv-placeholder');

    function updateTransform() {
      img.style.transform = `scale(${zoom}) rotate(${rotation}deg)`;
    }

    bodyEl.querySelector('#img-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      img.src = URL.createObjectURL(file);
      img.style.display = 'block';
      placeholder.style.display = 'none';
      zoom = 1;
      rotation = 0;
      updateTransform();
    });

    bodyEl.querySelector('[data-act="zoom-in"]').addEventListener('click', () => { zoom = Math.min(4, zoom + 0.25); updateTransform(); });
    bodyEl.querySelector('[data-act="zoom-out"]').addEventListener('click', () => { zoom = Math.max(0.25, zoom - 0.25); updateTransform(); });
    bodyEl.querySelector('[data-act="rotate"]').addEventListener('click', () => { rotation = (rotation + 90) % 360; updateTransform(); });
    bodyEl.querySelector('[data-act="reset"]').addEventListener('click', () => { zoom = 1; rotation = 0; updateTransform(); });
  }

  /* --- 5. MEDIA PLAYER --- */
  function mountMediaPlayer(bodyEl, launchData) {
    const initialUrl = launchData.filePath && sessionBlobs[launchData.filePath] ? sessionBlobs[launchData.filePath] : '';
    const initialName = launchData.title || 'No media loaded';

    bodyEl.innerHTML = `
      <div class="app-toolbar">
        <label class="app-btn primary" style="cursor:pointer;">
          🎵 Open Audio / Video
          <input type="file" accept="audio/*,video/*" hidden id="media-input" />
        </label>
        <span id="media-title" style="font-size:12px;color:var(--text-secondary);">${initialName}</span>
      </div>
      <div class="media-stage">
        <video id="media-el" controls style="width:100%;max-height:310px;" ${initialUrl ? `src="${initialUrl}"` : ''}></video>
      </div>
    `;

    const mediaEl = bodyEl.querySelector('#media-el');
    const titleEl = bodyEl.querySelector('#media-title');

    if (initialUrl) mediaEl.play().catch(() => {});

    bodyEl.querySelector('#media-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      mediaEl.src = URL.createObjectURL(file);
      titleEl.textContent = file.name;
      mediaEl.play().catch(() => {});
    });
  }

  /* --- 6. PDF VIEWER (School Chromebook Policy Safe) --- */
  function mountPdfViewer(bodyEl, launchData) {
    const initialUrl = launchData.filePath && sessionBlobs[launchData.filePath] ? sessionBlobs[launchData.filePath] : '';

    bodyEl.innerHTML = `
      <div class="app-toolbar">
        <label class="app-btn primary" style="cursor:pointer;">
          📕 Open PDF Document
          <input type="file" accept="application/pdf,.pdf" hidden id="pdf-input" />
        </label>
        <a id="pdf-external-link" class="app-btn ${initialUrl ? '' : 'hidden'}" href="${initialUrl}" target="_blank" rel="noopener">Open in Browser Tab ↗</a>
      </div>
      <div id="pdf-container" style="flex:1;display:flex;flex-direction:column;">
        ${initialUrl
          ? `<iframe class="pdf-frame" src="${initialUrl}" title="PDF Document"></iframe>`
          : `<div style="flex:1;display:flex;align-items:center;justify-content:center;color:var(--text-secondary);padding:20px;text-align:center;">
              Choose a local PDF file to view.<br/>If your school Chromebook restricts inline PDF frames, use the "Open in Browser Tab" button above.
             </div>`
        }
      </div>
    `;

    const container = bodyEl.querySelector('#pdf-container');
    const extLink = bodyEl.querySelector('#pdf-external-link');

    bodyEl.querySelector('#pdf-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      extLink.href = url;
      extLink.classList.remove('hidden');
      container.innerHTML = `<iframe class="pdf-frame" src="${url}" title="${file.name}"></iframe>`;
    });
  }

  /* --- 7. GAME LAUNCHER (GitHub Pages Links) --- */
  function mountGameLauncher(bodyEl) {
    const defaultGames = [
      { name: '2048 Classic (GitHub Pages)', url: 'https://play2048.co/' },
      { name: 'Hextris (GitHub Pages)', url: 'https://hextris.github.io/hextris/' }
    ];
    let games = safeJSONParse(localStorage.getItem(STORAGE_KEYS.GAMES), null) || defaultGames;

    function saveGames() {
      localStorage.setItem(STORAGE_KEYS.GAMES, JSON.stringify(games));
    }

    function renderList() {
      bodyEl.innerHTML = `
        <div class="app-toolbar">
          <input type="text" id="gl-name" class="app-input" placeholder="Game Title" />
          <input type="url" id="gl-url" class="app-input" style="flex:1" placeholder="https://username.github.io/game/" />
          <button class="app-btn primary" id="gl-add">+ Add Game</button>
        </div>
        <div class="games-grid" id="gl-grid"></div>
      `;

      const grid = bodyEl.querySelector('#gl-grid');
      games.forEach((g, idx) => {
        const card = document.createElement('div');
        card.className = 'game-card';
        card.innerHTML = `
          <div style="font-weight:600;">🕹️ ${g.name}</div>
          <div style="font-size:11px;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${g.url}</div>
          <div style="display:flex;gap:6px;margin-top:auto;">
            <button class="app-btn primary" data-play="${idx}" style="flex:1;">Play Here</button>
            <a class="app-btn" href="${g.url}" target="_blank" rel="noopener" title="Open in New Tab">↗</a>
            <button class="app-btn" data-del="${idx}" title="Remove">✕</button>
          </div>
        `;
        grid.appendChild(card);
      });

      bodyEl.querySelector('#gl-add').addEventListener('click', () => {
        const name = bodyEl.querySelector('#gl-name').value.trim();
        const url = bodyEl.querySelector('#gl-url').value.trim();
        if (!name || !/^https?:\/\//i.test(url)) {
          notify('Enter a valid game name and https:// URL.');
          return;
        }
        games.push({ name, url });
        saveGames();
        renderList();
      });

      bodyEl.querySelectorAll('[data-play]').forEach(btn => {
        btn.addEventListener('click', () => {
          const g = games[Number(btn.dataset.play)];
          launchEmbeddedGame(g);
        });
      });

      bodyEl.querySelectorAll('[data-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          games.splice(Number(btn.dataset.del), 1);
          saveGames();
          renderList();
        });
      });
    }

    function launchEmbeddedGame(game) {
      bodyEl.innerHTML = `
        <div class="app-toolbar">
          <button class="app-btn" id="gl-back">← Back to Library</button>
          <span style="font-weight:600;flex:1;">${game.name}</span>
          <a class="app-btn primary" href="${game.url}" target="_blank" rel="noopener">Open in New Tab (If Blocked) ↗</a>
        </div>
        <div class="game-frame-wrap">
          <iframe class="game-iframe" src="${game.url}" sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms"></iframe>
        </div>
      `;
      bodyEl.querySelector('#gl-back').addEventListener('click', renderList);
    }

    renderList();
  }

  /* --- 8. ASTRAL TERMINAL --- */
  function mountTerminal(bodyEl) {
    let cwd = '/Desktop';

    bodyEl.innerHTML = `
      <div class="terminal-body" id="term-output">
        <div class="term-line">Astral OS Kernel [Build ${CURRENT_BUILD}]</div>
        <div class="term-line">Type "help" to see available commands.</div>
        <div class="term-input-row">
          <span class="term-prompt" id="term-prompt">astral:${cwd}$</span>
          <input type="text" class="term-input" id="term-input" autocomplete="off" spellcheck="false" />
        </div>
      </div>
    `;

    const out = bodyEl.querySelector('#term-output');
    const inputRow = bodyEl.querySelector('.term-input-row');
    const promptEl = bodyEl.querySelector('#term-prompt');
    const input = bodyEl.querySelector('#term-input');

    function print(text) {
      const line = document.createElement('div');
      line.className = 'term-line';
      line.textContent = text;
      out.insertBefore(line, inputRow);
      out.scrollTop = out.scrollHeight;
    }

    function runCommand(raw) {
      const trimmed = raw.trim();
      print(`astral:${cwd}$ ${trimmed}`);
      if (!trimmed) return;

      const [cmd, ...args] = trimmed.split(/\s+/);
      const argStr = args.join(' ');

      switch (cmd.toLowerCase()) {
        case 'help':
          print('Commands: help, ls, cd <dir>, cat <file>, mkdir <name>, touch <file>, rm <name>, clear, sysinfo, theme <nebula|void|aurora|supernova>, reboot');
          break;
        case 'ls':
          print((vfs[cwd]?.children || []).join('   ') || '(empty)');
          break;
        case 'cd': {
          if (!argStr || argStr === '~') { cwd = '/Desktop'; break; }
          if (argStr === '..') { cwd = getParentPath(cwd); break; }
          const target = argStr.startsWith('/') ? normalizePath(argStr) : normalizePath(cwd + '/' + argStr);
          if (vfs[target] && vfs[target].type === 'folder') cwd = target;
          else print(`cd: no such directory: ${argStr}`);
          break;
        }
        case 'cat': {
          const target = argStr.startsWith('/') ? normalizePath(argStr) : normalizePath(cwd + '/' + argStr);
          if (vfs[target] && vfs[target].type === 'file') print(vfs[target].content || '[Binary/Media File]');
          else print(`cat: file not found: ${argStr}`);
          break;
        }
        case 'mkdir':
          if (!argStr) print('Usage: mkdir <foldername>');
          else if (fsCreateFolder(cwd, argStr)) { print(`Created folder ${argStr}`); window.dispatchEvent(new Event('astral-fs-updated')); }
          else print('Could not create folder.');
          break;
        case 'touch':
          if (!argStr) print('Usage: touch <filename>');
          else if (fsWriteFile(cwd, argStr, '')) { print(`Created file ${argStr}`); window.dispatchEvent(new Event('astral-fs-updated')); }
          else print('Could not create file.');
          break;
        case 'rm': {
          const target = argStr.startsWith('/') ? normalizePath(argStr) : normalizePath(cwd + '/' + argStr);
          if (fsDelete(target)) { print(`Removed ${argStr}`); window.dispatchEvent(new Event('astral-fs-updated')); }
          else print(`rm: cannot remove ${argStr}`);
          break;
        }
        case 'clear':
          out.querySelectorAll('.term-line').forEach(l => l.remove());
          break;
        case 'sysinfo':
          print(`OS: Astral Web OS\nBuild: ${CURRENT_BUILD}\nPlatform: ${navigator.platform}\nResolution: ${window.innerWidth}x${window.innerHeight}`);
          break;
        case 'theme':
          if (['nebula', 'void', 'aurora', 'supernova'].includes(argStr)) {
            prefs.wallpaper = argStr;
            savePrefs();
            print(`Wallpaper switched to ${argStr}`);
          } else {
            print('Available themes: nebula, void, aurora, supernova');
          }
          break;
        case 'reboot':
          location.reload();
          break;
        default:
          print(`Command not found: ${cmd}. Type "help" for commands.`);
      }
      promptEl.textContent = `astral:${cwd}$`;
    }

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        runCommand(input.value);
        input.value = '';
      }
    });

    out.addEventListener('click', () => input.focus());
    setTimeout(() => input.focus(), 50);
  }

  /* --- 9. SETTINGS --- */
  function mountSettings(bodyEl) {
    bodyEl.innerHTML = `
      <div style="padding:16px;display:flex;flex-direction:column;gap:16px;">
        <div>
          <h3 style="margin-bottom:8px;">Deep Space Wallpaper</h3>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button class="app-btn" data-wp="nebula">🌌 Deep Nebula</button>
            <button class="app-btn" data-wp="void">🌑 Obsidian Void</button>
            <button class="app-btn" data-wp="aurora">🌠 Cosmic Aurora</button>
            <button class="app-btn" data-wp="supernova">💥 Supernova Dusk</button>
          </div>
        </div>

        <div>
          <h3 style="margin-bottom:8px;">Accent Glow Color</h3>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button class="app-btn" data-ac="nebula">🟣 Nebula Violet</button>
            <button class="app-btn" data-ac="pulsar">🔵 Pulsar Cyan</button>
            <button class="app-btn" data-ac="nova">🩷 Nova Pink</button>
            <button class="app-btn" data-ac="emerald">🟢 Comet Emerald</button>
          </div>
        </div>

        <div>
          <h3 style="margin-bottom:8px;">Performance & Accessibility (Chromebook)</h3>
          <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px;cursor:pointer;">
            <input type="checkbox" id="set-starfield" ${prefs.starfield ? 'checked' : ''} />
            <span>Animated Starfield Background</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px;cursor:pointer;">
            <input type="checkbox" id="set-contrast" ${prefs.highContrast ? 'checked' : ''} />
            <span>High Contrast Solid Windows (Saves Battery)</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="set-chimes" ${prefs.chimes ? 'checked' : ''} />
            <span>System Sound Chimes</span>
          </label>
        </div>

        <div style="border-top:1px solid var(--border-glass);padding-top:12px;display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:12px;color:var(--text-secondary);">Astral Build ${CURRENT_BUILD}</span>
          <button class="app-btn" id="set-reset" style="border-color:var(--danger);color:#fca5a5;">Reset OS Defaults</button>
        </div>
      </div>
    `;

    bodyEl.querySelectorAll('[data-wp]').forEach(b => b.addEventListener('click', () => { prefs.wallpaper = b.dataset.wp; savePrefs(); }));
    bodyEl.querySelectorAll('[data-ac]').forEach(b => b.addEventListener('click', () => { prefs.accent = b.dataset.ac; savePrefs(); }));
    bodyEl.querySelector('#set-starfield').addEventListener('change', (e) => { prefs.starfield = e.target.checked; savePrefs(); });
    bodyEl.querySelector('#set-contrast').addEventListener('change', (e) => { prefs.highContrast = e.target.checked; savePrefs(); });
    bodyEl.querySelector('#set-chimes').addEventListener('change', (e) => { prefs.chimes = e.target.checked; savePrefs(); });
    bodyEl.querySelector('#set-reset').addEventListener('click', () => {
      if (confirm('Reset all Astral settings and custom desktop icon positions?')) {
        localStorage.removeItem(STORAGE_KEYS.PREFS);
        localStorage.removeItem(STORAGE_KEYS.ICONS);
        prefs = Object.assign({}, defaultPrefs);
        savePrefs();
        renderDesktopIcons();
        notify('Settings reset to defaults.');
      }
    });
  }

  /* ================= LIGHTWEIGHT STARFIELD ANIMATION ================= */
  function initStarfield() {
    const canvas = document.getElementById('starfield-canvas');
    const ctx = canvas.getContext('2d');
    let stars = [];

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      const count = Math.min(95, Math.floor((canvas.width * canvas.height) / 14000));
      stars = Array.from({ length: count }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        r: Math.random() * 1.5 + 0.4,
        speed: Math.random() * 0.18 + 0.04,
        alpha: Math.random() * 0.7 + 0.3
      }));
    }

    function tick() {
      if (prefs.starfield && !document.hidden) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#e2e8f0';
        for (const s of stars) {
          s.y -= s.speed;
          if (s.y < 0) {
            s.y = canvas.height;
            s.x = Math.random() * canvas.width;
          }
          ctx.globalAlpha = s.alpha;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      requestAnimationFrame(tick);
    }

    window.addEventListener('resize', resize);
    resize();
    requestAnimationFrame(tick);
  }

  /* ================= CLOCK, BATTERY & SYSTEM TRAY ================= */
  function initClockAndHardware() {
    function updateClock() {
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const dateStr = now.toLocaleDateString();
      document.getElementById('taskbar-time').textContent = timeStr;
      document.getElementById('taskbar-date').textContent = dateStr;
      document.getElementById('sleep-clock').textContent = timeStr;
    }
    updateClock();
    setInterval(updateClock, 1000);

    // Network Status
    function updateOnline() {
      const online = navigator.onLine;
      document.getElementById('tray-wifi').textContent = online ? '📶' : '📴';
      document.getElementById('qs-network-status').textContent = online ? 'Online' : 'Offline';
    }
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    updateOnline();

    // Battery API (Supported on Chromebooks)
    if (navigator.getBattery) {
      navigator.getBattery().then(bat => {
        function updateBat() {
          const pct = Math.round(bat.level * 100);
          document.getElementById('qs-battery').textContent = `Battery: ${pct}%${bat.charging ? ' ⚡' : ''}`;
          document.getElementById('tray-battery').textContent = bat.charging ? '⚡' : '🔋';
        }
        updateBat();
        bat.addEventListener('levelchange', updateBat);
        bat.addEventListener('chargingchange', updateBat);
      }).catch(() => {});
    }
  }

  /* ================= AUTOMATIC VERSION CHECKING (EVERY 45s) ================= */
  let pendingUpdateVersion = null;

  async function checkForUpdates(manual = false) {
    try {
      const res = await fetch('version.json?t=' + Date.now(), {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (!res.ok) return;
      const data = await res.json();
      const remoteVersion = String(data.version || '').trim();

      if (!remoteVersion || remoteVersion === CURRENT_BUILD) {
        if (manual) notify(`Astral is up to date (${CURRENT_BUILD}).`);
        return;
      }

      // Prevent reload loops using sessionStorage
      const reloadKey = 'astral_reloaded_' + remoteVersion;
      if (sessionStorage.getItem(reloadKey)) {
        return;
      }

      pendingUpdateVersion = remoteVersion;

      // Protect unsaved work in Text Editor
      if (dirtyEditors.size > 0) {
        notify(`Update ${remoteVersion} ready! Save your open document to reload.`, 8000);
        return;
      }

      sessionStorage.setItem(reloadKey, '1');
      notify(`Updating Astral to build ${remoteVersion}...`, 2000);
      setTimeout(() => {
        const url = new URL(window.location.href);
        url.searchParams.set('build', remoteVersion);
        window.location.replace(url.toString());
      }, 1200);
    } catch {
      if (manual) notify('Unable to check for updates right now.');
    }
  }

  /* ================= BOOT SEQUENCE & GLOBAL EVENTS ================= */
  function runBootSequence() {
    const bar = document.getElementById('boot-progress-bar');
    const status = document.getElementById('boot-status');
    const bootScreen = document.getElementById('boot-screen');

    const steps = [
      { pct: 30, text: 'Mounting virtual deep-space drive...' },
      { pct: 70, text: 'Starting window manager & starfield...' },
      { pct: 100, text: 'Welcome to Astral.' }
    ];

    steps.forEach((step, idx) => {
      setTimeout(() => {
        bar.style.width = step.pct + '%';
        status.textContent = step.text;
      }, (idx + 1) * 320);
    });

    setTimeout(() => {
      bootScreen.classList.add('fade-out');
      setTimeout(() => bootScreen.remove(), 600);
      playChime(660, 0.14);
    }, 1250);
  }

  function init() {
    applyPrefs();
    document.getElementById('start-version-label').textContent = 'Build ' + CURRENT_BUILD;
    document.getElementById('qs-build').textContent = 'v' + CURRENT_BUILD;

    renderDesktopIcons();
    renderStartMenu();
    initStarfield();
    initClockAndHardware();
    runBootSequence();

    // Start Menu & Quick Settings Toggles
    document.getElementById('start-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      const sm = document.getElementById('start-menu');
      const wasHidden = sm.classList.contains('hidden');
      closeFlyouts();
      if (wasHidden) {
        sm.classList.remove('hidden');
        document.getElementById('start-search').focus();
      }
    });

    document.getElementById('start-search').addEventListener('input', (e) => {
      renderStartMenu(e.target.value);
    });

    const toggleQS = (e) => {
      e.stopPropagation();
      const qs = document.getElementById('quick-settings');
      const wasHidden = qs.classList.contains('hidden');
      closeFlyouts();
      if (wasHidden) qs.classList.remove('hidden');
    };
    document.getElementById('quick-settings-btn').addEventListener('click', toggleQS);
    document.getElementById('clock-btn').addEventListener('click', toggleQS);

    // Quick Settings Controls
    document.getElementById('qs-starfield-toggle').addEventListener('click', () => { prefs.starfield = !prefs.starfield; savePrefs(); });
    document.getElementById('qs-glass-toggle').addEventListener('click', () => { prefs.highContrast = !prefs.highContrast; savePrefs(); });
    document.getElementById('qs-sound-toggle').addEventListener('click', () => { prefs.chimes = !prefs.chimes; savePrefs(); });
    document.getElementById('qs-check-update').addEventListener('click', () => checkForUpdates(true));

    document.querySelectorAll('.wp-chip').forEach(b => b.addEventListener('click', () => { prefs.wallpaper = b.dataset.wp; savePrefs(); }));
    document.querySelectorAll('.accent-dot').forEach(b => b.addEventListener('click', () => { prefs.accent = b.dataset.accent; savePrefs(); }));

    // Power & Minimize All
    document.getElementById('btn-reboot').addEventListener('click', () => location.reload());
    document.getElementById('btn-sleep').addEventListener('click', () => {
      closeFlyouts();
      document.getElementById('sleep-overlay').classList.remove('hidden');
    });
    const wake = () => document.getElementById('sleep-overlay').classList.add('hidden');
    document.getElementById('sleep-overlay').addEventListener('click', wake);
    window.addEventListener('keydown', () => {
      if (!document.getElementById('sleep-overlay').classList.contains('hidden')) wake();
    });

    document.getElementById('show-desktop-btn').addEventListener('click', () => {
      windows.forEach(w => {
        w.minimized = true;
        w.el.classList.add('minimized');
      });
      renderTaskbar();
    });

    // Desktop Right-Click Context Menu
    const desktop = document.getElementById('desktop');
    const ctxMenu = document.getElementById('context-menu');

    desktop.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.os-window') || e.target.closest('.taskbar') || e.target.closest('.glass-panel')) return;
      e.preventDefault();
      closeFlyouts();
      ctxMenu.style.left = Math.min(e.clientX, window.innerWidth - 205) + 'px';
      ctxMenu.style.top = Math.min(e.clientY, window.innerHeight - 210) + 'px';
      ctxMenu.classList.remove('hidden');
    });

    ctxMenu.addEventListener('click', (e) => {
      const action = e.target.dataset.action;
      if (!action) return;
      closeFlyouts();
      if (action === 'new-file') {
        const name = prompt('New file name on Desktop:', 'Note.txt');
        if (name) {
          const path = fsWriteFile('/Desktop', name, '');
          if (path) openVirtualFile(path);
        }
      } else if (action === 'new-folder') {
        const name = prompt('New folder name on Desktop:', 'New Folder');
        if (name && fsCreateFolder('/Desktop', name)) notify(`Created "${name}" in /Desktop`);
      } else if (action === 'open-terminal') {
        createWindow('terminal');
      } else if (action === 'open-settings') {
        createWindow('settings');
      } else if (action === 'arrange-icons') {
        localStorage.removeItem(STORAGE_KEYS.ICONS);
        renderDesktopIcons();
      }
    });

    // Close flyouts when clicking outside
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.glass-panel') && !e.target.closest('#start-btn') && !e.target.closest('.taskbar-right') && !e.target.closest('.context-menu')) {
        closeFlyouts();
      }
      if (!e.target.closest('.desktop-icon')) {
        document.querySelectorAll('.desktop-icon').forEach(i => i.classList.remove('selected'));
      }
    });

    // Start 45-second automatic build version polling
    setInterval(() => checkForUpdates(false), 45000);
  }

  init();
})();
