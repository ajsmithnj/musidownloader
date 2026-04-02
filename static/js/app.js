/* ===== STATE ===== */
const state = {
  currentView: 'dashboard',
  jobs: {},
  library: [],
  searchResults: [],
  selectedTracks: new Set(),  // set of result indices
  pollTimer: null,
  format: localStorage.getItem('md_format') || 'mp3',
  quality: localStorage.getItem('md_quality') || '192',
};

const audio = document.getElementById('audio-el');
audio.volume = 0.8;

/* ===== THEME ===== */
(function initTheme() {
  if (localStorage.getItem('md_theme') === 'light') {
    document.body.classList.add('light');
    document.querySelector('.icon-moon').style.display = 'none';
    document.querySelector('.icon-sun').style.display = '';
  }
})();

function toggleTheme() {
  const isLight = document.body.classList.toggle('light');
  localStorage.setItem('md_theme', isLight ? 'light' : 'dark');
  document.querySelector('.icon-moon').style.display = isLight ? 'none' : '';
  document.querySelector('.icon-sun').style.display = isLight ? '' : 'none';
}

/* ===== FORMAT & QUALITY ===== */
function setFormat(fmt) {
  state.format = fmt;
  localStorage.setItem('md_format', fmt);
  document.querySelectorAll('#format-pills .pill').forEach(p => {
    p.classList.toggle('active', p.dataset.val === fmt);
  });
  // Disable quality for lossless
  const qGroup = document.getElementById('quality-group');
  qGroup.style.opacity = fmt === 'flac' ? '0.4' : '1';
  qGroup.style.pointerEvents = fmt === 'flac' ? 'none' : '';
  updateFooterDisplay();
}

function setQuality(q) {
  state.quality = q;
  localStorage.setItem('md_quality', q);
  document.querySelectorAll('#quality-pills .pill').forEach(p => {
    p.classList.toggle('active', p.dataset.val === q);
  });
  updateFooterDisplay();
}

function updateFooterDisplay() {
  const fmt = state.format.toUpperCase();
  const q = state.format === 'flac' ? 'lossless' : state.quality + 'k';
  const el = document.getElementById('footer-format-display');
  if (el) el.textContent = `${fmt} ${q}`;
  const hint = document.getElementById('stat-format-hint');
  if (hint) hint.textContent = `${fmt} · ${q}`;
}

// Init pills from saved state
(function initSettings() {
  setFormat(state.format);
  setQuality(state.quality);
})();

/* ===== NAV ===== */
function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + name).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => {
    n.classList.toggle('active', n.dataset.view === name);
  });
  state.currentView = name;
  const titles = {
    dashboard: 'Dashboard', search: 'Search', library: 'Library',
    queue: 'Queue', url: 'URL / Playlist', history: 'History'
  };
  document.getElementById('page-title').textContent = titles[name] || name;
  if (name === 'library') refreshLibrary();
  if (name === 'dashboard') refreshDashLibrary();
  if (name === 'queue') renderQueue();
  if (name === 'history') refreshHistory();
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
}

/* ===== SEARCH ===== */
function handleGlobalSearch(e) {
  if (e.key === 'Enter') {
    const q = e.target.value.trim();
    if (q) { doSearch(q); showView('search'); e.target.value = ''; }
  }
}
function handleDashSearch(e) {
  if (e.key === 'Enter') doSearch(document.getElementById('dash-search').value);
}
function handleSearch(e) {
  if (e.key === 'Enter') doSearch(document.getElementById('search-input').value);
}

async function doSearch(query) {
  if (!query.trim()) return;
  showView('search');
  document.getElementById('search-input').value = query;
  clearSelection();
  document.getElementById('search-results').innerHTML = `
    <div class="empty-state">
      <div class="loading-spin"></div>
      <p>Searching for "${escHtml(query)}"...</p>
    </div>`;
  try {
    const res = await fetch('/api/search?q=' + encodeURIComponent(query));
    const data = await res.json();
    if (data.error) { toast(data.error, 'error'); return; }
    state.searchResults = data.results;
    renderSearchResults(data.results);
  } catch (err) {
    toast('Search failed. Is the server running?', 'error');
  }
}

async function renderSearchResults(results) {
  const el = document.getElementById('search-results');
  if (!results.length) {
    el.innerHTML = `<div class="empty-state"><p>No results found.</p></div>`;
    return;
  }
  // Pre-check duplicates for all results
  const dupChecks = await Promise.all(
    results.map(r =>
      fetch('/api/check-duplicate?title=' + encodeURIComponent(r.title))
        .then(res => res.json())
        .catch(() => ({ duplicate: false }))
    )
  );
  el.innerHTML = results.map((r, i) => resultCardHTML(r, i, dupChecks[i])).join('');
}

function resultCardHTML(r, idx, dupInfo) {
  const views = r.view_count ? formatViews(r.view_count) : '';
  const isDup = dupInfo && dupInfo.duplicate;
  const dupHtml = isDup
    ? `<span class="dup-warn" title="Already in library: ${escHtml(dupInfo.filename || '')}">&#9888; Already downloaded</span>`
    : '';
  return `
    <div class="result-card" id="result-card-${idx}" data-idx="${idx}">
      <div class="result-checkbox" onclick="toggleSelect(${idx})">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
      </div>
      <div class="result-thumb-wrap">
        <img class="result-thumb" src="${escHtml(r.thumbnail)}" alt="" loading="lazy"
          onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 320 180%22><rect fill=%22%231a2235%22 width=%22320%22 height=%22180%22/></svg>'" />
        <div class="result-duration">${escHtml(r.duration)}</div>
        <div class="result-play-btn" onclick="previewTrack('${encodeURIComponent(r.title)}', '${encodeURIComponent(r.uploader)}', '${escHtml(r.thumbnail)}')">
          <svg viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
        </div>
      </div>
      <div class="result-info">
        <div class="result-title" title="${escHtml(r.title)}">${escHtml(r.title)}</div>
        <div class="result-uploader">${escHtml(r.uploader)}${views ? ' · ' + views + ' views' : ''}</div>
        ${dupHtml ? `<div style="margin-top:4px">${dupHtml}</div>` : ''}
        <div class="result-actions">
          <button class="btn-download" onclick="downloadTrack('${encodeURIComponent(r.url)}', '${encodeURIComponent(r.title)}', '${escHtml(r.thumbnail)}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            Download ${state.format.toUpperCase()}
          </button>
          <button class="btn-icon" onclick="previewTrack('${encodeURIComponent(r.title)}', '${encodeURIComponent(r.uploader)}', '${escHtml(r.thumbnail)}')" title="Preview">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          </button>
        </div>
      </div>
    </div>`;
}

/* ===== BATCH SELECT ===== */
function toggleSelect(idx) {
  const card = document.getElementById('result-card-' + idx);
  if (!card) return;
  if (state.selectedTracks.has(idx)) {
    state.selectedTracks.delete(idx);
    card.classList.remove('selected');
  } else {
    state.selectedTracks.add(idx);
    card.classList.add('selected');
  }
  updateBatchToolbar();
}

function selectAllResults() {
  state.searchResults.forEach((_, i) => {
    state.selectedTracks.add(i);
    const card = document.getElementById('result-card-' + i);
    if (card) card.classList.add('selected');
  });
  updateBatchToolbar();
}

function clearSelection() {
  state.selectedTracks.clear();
  document.querySelectorAll('.result-card.selected').forEach(c => c.classList.remove('selected'));
  updateBatchToolbar();
}

function updateBatchToolbar() {
  const toolbar = document.getElementById('batch-toolbar');
  const countEl = document.getElementById('selected-count');
  const n = state.selectedTracks.size;
  toolbar.style.display = n > 0 ? 'flex' : 'none';
  if (countEl) countEl.textContent = n;
}

async function downloadSelected() {
  const selected = [...state.selectedTracks];
  if (!selected.length) return;
  let queued = 0;
  for (const idx of selected) {
    const r = state.searchResults[idx];
    if (!r) continue;
    await downloadTrack(encodeURIComponent(r.url), encodeURIComponent(r.title), r.thumbnail, true);
    queued++;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  toast(`Queued ${queued} tracks for download`, 'success');
  clearSelection();
  showView('queue');
}

/* ===== DOWNLOAD ===== */
async function downloadTrack(encodedUrl, encodedTitle, thumbnail, silent = false) {
  const url = decodeURIComponent(encodedUrl);
  const title = decodeURIComponent(encodedTitle);
  try {
    const res = await fetch('/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url, title, thumbnail,
        format: state.format,
        quality: state.quality,
      }),
    });
    const data = await res.json();
    if (data.error) { toast(data.error, 'error'); return; }
    state.jobs[data.job_id] = {
      id: data.job_id, title, thumbnail,
      status: 'queued', progress: 0,
      format: state.format, quality: state.quality,
    };
    if (!silent) toast(`Queued: ${title.substring(0, 40)}`, 'success');
    updateQueueBadge();
    startPolling();
  } catch (err) {
    toast('Download failed to start.', 'error');
  }
}

/* ===== POLLING ===== */
function startPolling() {
  if (state.pollTimer) return;
  state.pollTimer = setInterval(pollAllJobs, 1200);
}

function stopPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = null;
}

async function pollAllJobs() {
  const active = Object.values(state.jobs).filter(
    j => ['queued', 'downloading', 'converting'].includes(j.status)
  );
  if (!active.length) { stopPolling(); return; }

  for (const job of active) {
    try {
      const res = await fetch('/api/progress/' + job.id);
      const data = await res.json();
      Object.assign(state.jobs[job.id], data);
      if (data.status === 'done') {
        const fmt = (data.format || 'mp3').toUpperCase();
        toast(`✓ Downloaded: ${(data.title || job.title).substring(0, 38)} [${fmt}]`, 'success');
        refreshStats();
        if (state.currentView === 'library') refreshLibrary();
        if (state.currentView === 'dashboard') refreshDashLibrary();
      }
      if (data.status === 'error') {
        toast(`Error: ${(data.title || job.title).substring(0, 30)} — ${data.error || 'Unknown'}`, 'error');
      }
    } catch (_) {}
  }
  updateQueueBadge();
  if (state.currentView === 'queue') renderQueue();
}

function updateQueueBadge() {
  const active = Object.values(state.jobs).filter(
    j => ['queued', 'downloading', 'converting'].includes(j.status)
  ).length;
  const badge = document.getElementById('queue-badge');
  badge.textContent = active;
  badge.style.display = active > 0 ? 'inline-flex' : 'none';
}

/* ===== QUEUE RENDER ===== */
function renderQueue() {
  const el = document.getElementById('queue-list');
  const jobs = Object.values(state.jobs).reverse();
  if (!jobs.length) {
    el.innerHTML = `<div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
      </svg>
      <p>No downloads yet.</p></div>`;
    return;
  }

  const active = jobs.filter(j => ['queued', 'downloading', 'converting'].includes(j.status)).length;
  document.getElementById('queue-hint').textContent =
    active ? `${active} active download${active > 1 ? 's' : ''}` : 'All done';

  el.innerHTML = jobs.map(j => {
    const thumb = j.thumbnail
      ? `<img class="queue-thumb" src="${escHtml(j.thumbnail)}" alt="" />`
      : `<div class="queue-thumb-placeholder"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>`;
    const showBar = ['downloading', 'converting', 'queued'].includes(j.status);
    const fmt = j.format || 'mp3';
    return `
      <div class="queue-item">
        ${thumb}
        <div class="queue-info">
          <div class="queue-title">${escHtml(j.title || 'Unknown')}</div>
          <div class="queue-status-text">${statusText(j)}</div>
        </div>
        ${showBar ? `
          <div class="queue-progress-wrap">
            <div class="queue-bar"><div class="queue-bar-fill" style="width:${j.progress || 0}%"></div></div>
            <div class="queue-pct">${j.progress || 0}%</div>
          </div>` : ''}
        <span class="fmt-badge fmt-${fmt}">${fmt.toUpperCase()}</span>
        <div class="status-chip status-${j.status}">${j.status}</div>
        ${j.status === 'done' && j.filename ? `
          <button class="btn-icon" onclick="playFromLibrary('${encodeURIComponent(j.filename)}')" title="Play">
            <svg viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
          </button>` : ''}
      </div>`;
  }).join('');
}

function statusText(j) {
  if (j.status === 'queued') return 'Waiting in queue...';
  if (j.status === 'downloading') return `Downloading... ${j.speed ? j.speed + ' KB/s' : ''}`;
  if (j.status === 'converting') return `Converting to ${(j.format || 'mp3').toUpperCase()}...`;
  if (j.status === 'done') return `Done · ${j.filename || ''}`;
  if (j.status === 'error') return `Error: ${j.error || 'Unknown error'}`;
  return j.status;
}

/* ===== LIBRARY ===== */
async function refreshLibrary() {
  try {
    const res = await fetch('/api/library');
    const data = await res.json();
    state.library = data.files;
    document.getElementById('lib-badge').textContent = data.count;
    renderLibraryGrid(data.files, 'library-grid');
  } catch (_) {}
}

async function refreshDashLibrary() {
  try {
    const res = await fetch('/api/library');
    const data = await res.json();
    state.library = data.files;
    document.getElementById('lib-badge').textContent = data.count;
    renderLibraryGrid(data.files.slice(0, 8), 'dash-library-grid');
  } catch (_) {}
}

function renderLibraryGrid(files, targetId) {
  const el = document.getElementById(targetId);
  if (!files.length) {
    el.innerHTML = `<div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
      </svg>
      <p>No tracks downloaded yet.</p></div>`;
    return;
  }
  el.innerHTML = files.map(f => {
    const ext = f.ext || 'mp3';
    return `
    <div class="lib-card">
      <div class="lib-card-art">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
        </svg>
        <div class="lib-play-overlay" onclick="playFromLibrary('${encodeURIComponent(f.name)}')">
          <svg viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
        </div>
      </div>
      <div class="lib-card-body">
        <div class="lib-card-title" title="${escHtml(f.stem)}">${escHtml(f.stem)}</div>
        <div class="lib-card-meta">${f.size_mb} MB <span class="fmt-badge fmt-${ext}">${ext.toUpperCase()}</span></div>
      </div>
      <div class="lib-card-actions">
        <button class="btn-download" onclick="playFromLibrary('${encodeURIComponent(f.name)}')">
          <svg viewBox="0 0 24 24" fill="currentColor" style="width:12px;height:12px;"><polygon points="5 3 19 12 5 21 5 3"/></svg>
          Play
        </button>
        <a href="/api/file/${encodeURIComponent(f.name)}" download class="btn-icon" title="Save file">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
        </a>
        <button class="btn-icon" onclick="deleteTrack('${encodeURIComponent(f.name)}')" title="Delete" style="color:var(--pink)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
            <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
          </svg>
        </button>
      </div>
    </div>`; }).join('');
}

async function deleteTrack(encodedName) {
  const name = decodeURIComponent(encodedName);
  if (!confirm(`Delete "${name}"?`)) return;
  await fetch('/api/delete/' + encodedName, { method: 'DELETE' });
  toast('Deleted track.', 'success');
  refreshLibrary();
  refreshStats();
}

/* ===== HISTORY ===== */
async function refreshHistory() {
  try {
    const res = await fetch('/api/history');
    const data = await res.json();
    renderHistory(data.history || []);
  } catch (_) {}
}

function renderHistory(history) {
  const el = document.getElementById('history-list');
  if (!history.length) {
    el.innerHTML = `<div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
      </svg>
      <p>No download history yet.</p></div>`;
    return;
  }

  el.innerHTML = history.map(h => {
    const fmt = h.format || 'mp3';
    const q = h.quality === 'lossless' ? 'lossless' : (h.quality ? h.quality + 'k' : '');
    const dateStr = h.downloaded_at
      ? new Date(h.downloaded_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : '';
    const thumb = h.thumbnail
      ? `<img class="history-thumb" src="${escHtml(h.thumbnail)}" alt="" onerror="this.style.display='none'" />`
      : `<div class="history-thumb-placeholder"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>`;
    return `
      <div class="history-item">
        ${thumb}
        <div class="history-info">
          <div class="history-title">${escHtml(h.title || 'Unknown')}</div>
          <div class="history-meta">${escHtml(h.uploader || '')}${h.filename ? ' · ' + escHtml(h.filename) : ''}</div>
        </div>
        <div class="history-badges">
          <span class="fmt-badge fmt-${fmt}">${fmt.toUpperCase()}</span>
          ${q ? `<span class="status-chip status-done">${q}</span>` : ''}
        </div>
        <div class="history-date">${dateStr}</div>
        ${h.url ? `
          <button class="btn-icon" onclick="downloadTrack('${encodeURIComponent(h.url)}', '${encodeURIComponent(h.title || '')}', '${escHtml(h.thumbnail || '')}')" title="Re-download">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
          </button>` : ''}
      </div>`;
  }).join('');
}

/* ===== STATS ===== */
async function refreshStats() {
  try {
    const res = await fetch('/api/stats');
    const d = await res.json();
    document.getElementById('stat-library').textContent = d.library_count;
    document.getElementById('stat-downloads').textContent = d.completed_downloads;
    document.getElementById('stat-size').textContent = d.total_size_mb + ' MB';
    document.getElementById('stat-active').textContent = d.active_downloads;
    document.getElementById('lib-badge').textContent = d.library_count;
  } catch (_) {}
}

/* ===== URL / PLAYLIST ===== */
async function fetchUrlInfo() {
  const url = document.getElementById('url-input').value.trim();
  if (!url) { toast('Please enter a URL.', 'error'); return; }
  const btn = document.getElementById('url-fetch-btn');
  btn.textContent = 'Loading...';
  btn.disabled = true;
  const result = document.getElementById('url-result');
  result.style.display = 'none';
  try {
    const res = await fetch('/api/info?url=' + encodeURIComponent(url));
    const data = await res.json();
    if (data.error) { toast(data.error, 'error'); return; }
    result.style.display = 'flex';
    result.innerHTML = data.type === 'playlist' ? renderPlaylistResult(data) : renderSingleResult(data);
  } catch (err) {
    toast('Failed to fetch URL info.', 'error');
  } finally {
    btn.textContent = 'Fetch Info';
    btn.disabled = false;
  }
}

function renderSingleResult(d) {
  return `
    <div class="url-single-info">
      <img class="url-single-thumb" src="${escHtml(d.thumbnail)}" alt="" />
      <div class="url-single-meta">
        <h3>${escHtml(d.title)}</h3>
        <p>${escHtml(d.uploader)} · ${d.duration}</p>
      </div>
    </div>
    <button class="btn-dl-all" onclick="downloadTrack('${encodeURIComponent(d.url)}', '${encodeURIComponent(d.title)}', '${escHtml(d.thumbnail)}')">
      Download ${state.format.toUpperCase()} ${state.format !== 'flac' ? state.quality + 'k' : '(lossless)'}
    </button>`;
}

function renderPlaylistResult(d) {
  const items = d.entries.map(e => `
    <div class="playlist-item">
      <img class="playlist-item-thumb" src="${escHtml(e.thumbnail)}" alt="" loading="lazy" />
      <span class="playlist-item-title">${escHtml(e.title)}</span>
      <span class="playlist-item-duration">${e.duration}</span>
      <button class="btn-icon" onclick="downloadTrack('${encodeURIComponent(e.url)}', '${encodeURIComponent(e.title)}', '${escHtml(e.thumbnail)}')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
      </button>
    </div>`).join('');
  return `
    <div class="url-playlist-header">
      <div>
        <div class="url-playlist-title">&#128203; ${escHtml(d.title)}</div>
        <div class="url-playlist-count">${d.count} tracks</div>
      </div>
      <button class="btn-dl-all" onclick="downloadAllPlaylist()">Download All (${d.count})</button>
    </div>
    <div class="playlist-list" id="playlist-entries">${items}</div>`;
}

async function downloadAllPlaylist() {
  const url = document.getElementById('url-input').value.trim();
  try {
    const res = await fetch('/api/info?url=' + encodeURIComponent(url));
    const data = await res.json();
    if (data.type !== 'playlist') return;
    for (const entry of data.entries) {
      await downloadTrack(encodeURIComponent(entry.url), encodeURIComponent(entry.title), entry.thumbnail, true);
      await new Promise(r => setTimeout(r, 300));
    }
    toast(`Queued ${data.entries.length} tracks for download.`, 'success');
    showView('queue');
  } catch (err) {
    toast('Failed to queue playlist.', 'error');
  }
}

/* ===== PLAYER ===== */
function playFromLibrary(encodedFilename) {
  const filename = decodeURIComponent(encodedFilename);
  const stem = filename.replace(/\.[^.]+$/i, '');
  audio.src = '/api/stream/' + encodedFilename;
  audio.play();
  document.getElementById('player-title').textContent = stem;
  document.getElementById('player-artist').textContent = 'Local Library';
  document.getElementById('player-thumb').src = 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 46 46"><rect width="46" height="46" fill="#1a2235" rx="8"/><text x="23" y="30" font-size="20" text-anchor="middle" fill="#00f5ff">&#9835;</text></svg>`
  );
  document.getElementById('player-bar').style.display = 'flex';
  updatePlayIcon();
}

function previewTrack(encodedTitle, encodedArtist, thumbnail) {
  document.getElementById('player-title').textContent = decodeURIComponent(encodedTitle);
  document.getElementById('player-artist').textContent = decodeURIComponent(encodedArtist);
  document.getElementById('player-thumb').src = thumbnail;
  document.getElementById('player-bar').style.display = 'flex';
}

function togglePlay() {
  if (audio.paused) audio.play(); else audio.pause();
  updatePlayIcon();
}

function updatePlayIcon() {
  document.getElementById('play-icon').outerHTML = audio.paused
    ? `<svg id="play-icon" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>`
    : `<svg id="play-icon" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`;
}

audio.addEventListener('play', updatePlayIcon);
audio.addEventListener('pause', updatePlayIcon);

audio.addEventListener('timeupdate', () => {
  if (!audio.duration) return;
  const pct = (audio.currentTime / audio.duration) * 100;
  document.getElementById('progress-fill').style.width = pct + '%';
  document.getElementById('progress-thumb').style.left = pct + '%';
  document.getElementById('current-time').textContent = formatTime(audio.currentTime);
  document.getElementById('total-time').textContent = formatTime(audio.duration);
});

function seekTo(e) {
  const track = e.currentTarget;
  const rect = track.getBoundingClientRect();
  const pct = (e.clientX - rect.left) / rect.width;
  if (audio.duration) audio.currentTime = pct * audio.duration;
}

function seekRelative(secs) {
  audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + secs));
}

function setVolume(val) { audio.volume = val / 100; }

function closePlayer() {
  audio.pause(); audio.src = '';
  document.getElementById('player-bar').style.display = 'none';
}

/* ===== UTILS ===== */
function formatTime(secs) {
  if (!secs || isNaN(secs)) return '0:00';
  return Math.floor(secs / 60) + ':' + String(Math.floor(secs % 60)).padStart(2, '0');
}

function formatViews(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return n;
}

function escHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function toast(msg, type = 'info') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  document.getElementById('toast-wrap').appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ===== INIT ===== */
refreshStats();
refreshDashLibrary();
setInterval(refreshStats, 10000);
