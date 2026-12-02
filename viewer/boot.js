// The Moorhen viewer page (served by routes/viewerRoutes.js on the apps
// origin). Plain browser JavaScript, no build step. It:
//   1. stops with a clear message when the page is not cross-origin isolated
//      (no SharedArrayBuffer, so Moorhen's threaded WebAssembly cannot run);
//   2. loads the chosen Moorhen build (stable or dev) from this module;
//   3. opens the server files chosen in MFF, and lets the user browse more
//      server folders, open files and save models back as new files.
// Dates shown here come already formatted (day month year) from the server.

const cfg = JSON.parse(document.getElementById('moorhen-config').textContent);
const $ = (id) => document.getElementById(id);
const sessionBase = `${cfg.base}/s/${cfg.sid}`;
const ownTabUrl = window.location.href;
const embedded = window.top !== window.self;

let instance = null;
let browse = { root: null, path: '' };

function setStatus(text, isError) {
  const el = $('status');
  el.textContent = text || '';
  el.classList.toggle('error', !!isError);
}

function showBlocked(html) {
  const el = $('blocked');
  el.innerHTML = html;
  el.hidden = false;
}

function humanSize(n) {
  if (n === null || n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

async function jsonFetch(url, opts) {
  const res = await fetch(url, { credentials: 'same-origin', ...opts });
  let body = null;
  try {
    body = await res.json();
  } catch (_) {
    body = null;
  }
  if (!res.ok) throw new Error((body && body.message) || `Request failed (${res.status})`);
  return body;
}

function fileUrl(id, name) {
  return `${sessionBase}/files/${encodeURIComponent(id)}/${encodeURIComponent(name)}`;
}

// ---------- header ----------
$('build').textContent = `${cfg.channelLabel} ${cfg.version}`;
if (cfg.unixName) {
  $('account').textContent = cfg.unixAccountFound
    ? `Server files as Unix account ${cfg.unixName}`
    : `Unix account ${cfg.unixName} not found on this server`;
} else {
  $('account').textContent = 'Not linked to a Unix account: only the MFF workspace (if any) and files from your computer';
}
if (embedded) {
  const a = $('own-tab');
  a.href = ownTabUrl;
  a.rel = 'noopener';
  a.hidden = false;
}

// ---------- 1. isolation ----------
if (!window.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
  const link = `<a href="${ownTabUrl.replace(/"/g, '&quot;')}" target="_blank" rel="noopener">Open Moorhen in its own tab</a>`;
  showBlocked(embedded
    ? `<div><p>This browser cannot run Moorhen inside an MFF page (it needs cross-origin isolation for SharedArrayBuffer).</p><p>${link}</p></div>`
    : '<div><p>Moorhen cannot start: this page is not cross-origin isolated (SharedArrayBuffer is not available).</p><p>Check that the web server passes the Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy headers, and that the address is HTTPS.</p></div>');
  throw new Error('not cross-origin isolated');
}

// ---------- 2. Moorhen ----------
async function startMoorhen() {
  setStatus('Loading Moorhen…');
  const mod = await import(`${cfg.assets}/moorhen.js`);
  mod.registerMoorhenWebComponent();
  const el = document.createElement('moorhen-web-component');
  el.urlPrefix = `${cfg.assets}/MoorhenAssets`;
  if (cfg.monomers) el.monomerLibraryPath = cfg.monomers;
  el.allowScripting = false;
  // Moorhen's own backups would otherwise go to this browser's storage on the
  // apps origin, which every MFF user of this browser shares. Kept off: save
  // models to the server instead.
  if (typeof mod.createCallbackBackupStorage === 'function') {
    el.backupStorage = mod.createCallbackBackupStorage({
      save: async () => undefined,
      load: async () => undefined,
      remove: async () => undefined,
      list: async () => []
    });
  }
  const stage = $('stage');
  const resize = () => {
    el.width = stage.clientWidth;
    el.height = stage.clientHeight;
  };
  resize();
  new ResizeObserver(resize).observe(stage);
  stage.appendChild(el);
  instance = await el.getMoorhenInstance();
  await instance.execWhenReady(() => undefined);
  setStatus('');
  if (cfg.files.length > 0) {
    await openFiles(cfg.files);
  }
}

async function openFiles(files) {
  setStatus(`Opening ${files.map(f => f.name).join(', ')}…`);
  try {
    const result = await instance.files.loadFiles(files.map(f => ({ url: fileUrl(f.id, f.name), filename: f.name })));
    const n = Array.isArray(result) ? result.length : 0;
    setStatus(n > 0 ? `Opened ${files.map(f => f.name).join(', ')}` : `Nothing could be read from ${files.map(f => f.name).join(', ')}`, n === 0);
  } catch (err) {
    setStatus(`Could not open: ${err.message || err}`, true);
  }
  refreshMolecules();
}

// ---------- 3. server files ----------
function fillRoots() {
  const sel = $('root-select');
  sel.innerHTML = '';
  cfg.roots.forEach(r => {
    const o = document.createElement('option');
    o.value = r.key;
    o.textContent = r.label;
    sel.appendChild(o);
  });
  const last = cfg.lastFolder && cfg.roots.some(r => r.key === cfg.lastFolder.root) ? cfg.lastFolder : null;
  browse = last ? { root: last.root, path: last.path || '' } : { root: cfg.roots.length ? cfg.roots[0].key : null, path: '' };
  sel.value = browse.root || '';
  sel.addEventListener('change', () => loadFolder(sel.value, ''));
}

function renderCrumbs() {
  const nav = $('crumbs');
  nav.innerHTML = '';
  const root = cfg.roots.find(r => r.key === browse.root);
  if (!root) return;
  const parts = browse.path ? browse.path.split('/') : [];
  const add = (label, p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => loadFolder(browse.root, p));
    nav.appendChild(b);
  };
  add(root.key === 'home' ? 'home' : root.label, '');
  parts.forEach((part, i) => {
    nav.appendChild(document.createTextNode('/'));
    add(part, parts.slice(0, i + 1).join('/'));
  });
  $('save-folder').textContent = `${root.label}${browse.path ? `/${browse.path}` : ''}`;
}

async function loadFolder(root, p) {
  const listing = $('listing');
  if (!root) {
    listing.textContent = 'No server folder is available to you.';
    return;
  }
  listing.textContent = 'Loading…';
  try {
    const data = await jsonFetch(`${sessionBase}/browse?root=${encodeURIComponent(root)}&path=${encodeURIComponent(p)}`);
    browse = { root: data.root, path: data.path };
    $('root-select').value = data.root;
    renderCrumbs();
    const table = document.createElement('table');
    const sorted = data.entries.slice().sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    if (sorted.length === 0) {
      listing.textContent = 'No folders or Moorhen files here.';
      return;
    }
    sorted.forEach(e => {
      const tr = document.createElement('tr');
      tr.className = e.readable ? 'entry' : 'entry locked';
      const name = document.createElement('td');
      name.className = 'name';
      name.textContent = `${e.type === 'folder' ? '📁 ' : ''}${e.name}`;
      if (!e.readable) name.title = 'Your Unix account may not open this';
      const size = document.createElement('td');
      size.className = 'size';
      size.textContent = humanSize(e.size);
      const date = document.createElement('td');
      date.className = 'date';
      date.textContent = e.modifiedText || '';
      tr.append(name, size, date);
      if (e.readable) {
        tr.addEventListener('click', () => {
          const childPath = data.path ? `${data.path}/${e.name}` : e.name;
          if (e.type === 'folder') loadFolder(data.root, childPath);
          else addServerFile(data.root, childPath);
        });
      }
      table.appendChild(tr);
    });
    listing.innerHTML = '';
    listing.appendChild(table);
    if (data.truncated) {
      const p2 = document.createElement('p');
      p2.className = 'hint';
      p2.textContent = 'Only the first 2000 entries are shown.';
      listing.appendChild(p2);
    }
  } catch (err) {
    listing.textContent = err.message;
  }
}

async function addServerFile(root, p) {
  if (!instance) return;
  try {
    const f = await jsonFetch(`${sessionBase}/files?root=${encodeURIComponent(root)}&path=${encodeURIComponent(p)}`, { method: 'POST' });
    await openFiles([f]);
  } catch (err) {
    setStatus(err.message, true);
  }
}

// ---------- save ----------
function refreshMolecules() {
  const sel = $('save-molecule');
  const before = sel.value;
  sel.innerHTML = '';
  const mols = instance ? instance.getMoleculeList() : [];
  mols.forEach(m => {
    const o = document.createElement('option');
    o.value = String(m.molNo);
    o.textContent = `#${m.molNo} ${m.name}`;
    sel.appendChild(o);
  });
  if (mols.some(m => String(m.molNo) === before)) sel.value = before;
  $('save-go').disabled = mols.length === 0 || !cfg.canSave || !browse.root;
  suggestName();
}

function suggestName() {
  const mols = instance ? instance.getMoleculeList() : [];
  const mol = mols.find(m => String(m.molNo) === $('save-molecule').value);
  if (!mol) return;
  const base = String(mol.name || 'model').replace(/\.(pdb|ent|cif|mmcif)(\.gz)?$/i, '').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^[._-]+/, '') || 'model';
  const ext = $('save-format').value === 'pdb' ? 'pdb' : 'cif';
  $('save-name').value = `${base}_moorhen.${ext}`;
}

async function saveModel() {
  const result = $('save-result');
  result.classList.remove('error');
  const mols = instance.getMoleculeList();
  const mol = mols.find(m => String(m.molNo) === $('save-molecule').value);
  if (!mol) return;
  const name = $('save-name').value.trim();
  result.textContent = 'Saving…';
  try {
    const text = await mol.getAtoms($('save-format').value);
    const url = `${sessionBase}/save?root=${encodeURIComponent(browse.root)}&path=${encodeURIComponent(browse.path)}&name=${encodeURIComponent(name)}`;
    const saved = await jsonFetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text });
    result.textContent = `Saved: ${saved.path} (${humanSize(saved.size)})`;
    loadFolder(browse.root, browse.path);
  } catch (err) {
    result.textContent = err.message;
    result.classList.add('error');
  }
}

function togglePanel(btnId, panelId) {
  const btn = $(btnId);
  const panel = $(panelId);
  const open = panel.hidden;
  ['panel-files', 'panel-save'].forEach(id => { $(id).hidden = true; });
  ['btn-files', 'btn-save'].forEach(id => $(id).setAttribute('aria-expanded', 'false'));
  panel.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (open && panelId === 'panel-save') refreshMolecules();
}

$('btn-files').addEventListener('click', () => togglePanel('btn-files', 'panel-files'));
$('btn-save').addEventListener('click', () => togglePanel('btn-save', 'panel-save'));
$('save-molecule').addEventListener('change', suggestName);
$('save-format').addEventListener('change', suggestName);
$('save-go').addEventListener('click', saveModel);
if (!cfg.canSave) $('btn-save').disabled = true;

fillRoots();
loadFolder(browse.root, browse.path);
startMoorhen().catch(err => {
  setStatus(`Moorhen did not start: ${err.message || err}`, true);
});
