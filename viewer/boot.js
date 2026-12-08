// The Moorhen page (served by routes/viewerRoutes.js on MFF's own address),
// built the way Moorhen's web component guide documents it
// (https://moorhen.org/docs/guides/developer/: webcomponent-setup,
// webcomponent-instance-api, webcomponent-menu, webcomponent-events).
// Plain browser JavaScript, no build step.
//   1. Not cross-origin isolated (no SharedArrayBuffer): one line with a link
//      to its own tab, and the MFF page is told so it shows only that line.
//   2. registerMoorhenWebComponent(); <moorhen-web-component> with url-prefix,
//      monomer-library, allowScripting false and backupStorage (this module's
//      server, per user and project), no width/height: it fills the page.
//   3. Moorhen's own File menu gets "Open from server…" and "Save to
//      server…" (menuSystem.addToExistingSubmenu), its Help menu a local copy
//      of the docs. Files are read and written AS the signed-in user.
// Dates shown here come already formatted (day month year) from the server.

const cfg = JSON.parse(document.getElementById('moorhen-config').textContent);
const $ = (id) => document.getElementById(id);
const sessionBase = `${cfg.base}/s/${cfg.sid}`;
const ownTabUrl = window.location.href;
const embedded = window.top !== window.self;

// Core's colours (core v0.1.275), sent by the MFF page around this frame
// (this page is isolated, so it cannot read them itself). Before that, and
// in its own tab, viewer.css falls back to the browser's system colours.
window.addEventListener('message', e => {
  if (e.origin !== window.location.origin || e.source !== window.parent) return;
  const d = e.data;
  if (!d || d.type !== 'moorhen-theme' || typeof d.vars !== 'object') return;
  const root = document.documentElement;
  Object.entries(d.vars).forEach(([k, v]) => {
    if (/^--[a-z-]{1,40}$/.test(k) && typeof v === 'string' && v.length < 120) root.style.setProperty(k, v);
  });
  root.style.colorScheme = d.mode === 'dark' ? 'dark' : 'light';
});

let instance = null;
let browse = { root: null, path: '' };
let toastTimer = null;

// Start-up progress, shown on the MFF page's status line (and here).
function report(step, text, isError) {
  if (embedded) {
    try {
      window.parent.postMessage({ type: 'moorhen-progress', step, text, error: !!isError }, window.location.origin);
    } catch (_) {
      // parent gone
    }
  }
  if (isError) console.error(`[moorhen] ${text}`);
}
report('page', 'Moorhen page loaded');
window.addEventListener('error', e => {
  const where = e.filename ? ` (${e.filename}${e.lineno ? `:${e.lineno}` : ''})` : '';
  report('error', `Error: ${e.message || 'unknown'}${where}`, true);
});
window.addEventListener('unhandledrejection', e => {
  const r = e.reason;
  report('error', `Error: ${(r && (r.message || String(r))) || 'unknown'}`, true);
});

function toast(text, isError) {
  const el = $('toast');
  el.textContent = text;
  el.classList.toggle('error', !!isError);
  el.hidden = !text;
  clearTimeout(toastTimer);
  if (text && !isError) toastTimer = setTimeout(() => { el.hidden = true; }, 6000);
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

// ---------- 1. isolation ----------
report('isolated', `Cross-origin isolated: ${window.crossOriginIsolated ? 'yes' : 'no'}`, !window.crossOriginIsolated);
if (!window.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
  const el = $('blocked');
  const a = document.createElement('a');
  a.href = ownTabUrl;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = embedded ? 'This browser runs Moorhen only in its own tab: open Moorhen' : 'Moorhen cannot start here (the page is not cross-origin isolated).';
  el.appendChild(a);
  el.hidden = false;
  if (embedded) {
    window.parent.postMessage({ type: 'moorhen-needs-own-tab', url: ownTabUrl }, window.location.origin);
  }
  throw new Error('not cross-origin isolated');
}

// ---------- server folders (as the user) ----------
document.querySelectorAll('.acct').forEach(e => { e.textContent = cfg.account || ''; });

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

function folderLabel() {
  const root = cfg.roots.find(r => r.key === browse.root);
  return root ? `${root.label}${browse.path ? `/${browse.path}` : ''}` : '(none)';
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
  $('save-folder').textContent = folderLabel();
}

async function loadFolder(root, p) {
  const listing = $('listing');
  if (cfg.filesProblem) {
    listing.textContent = cfg.filesProblem;
    return;
  }
  if (!root) {
    listing.textContent = 'No server folder is available to you.';
    return;
  }
  listing.textContent = 'Loading…';
  try {
    const data = await jsonFetch(`${sessionBase}/browse?root=${encodeURIComponent(root)}&path=${encodeURIComponent(p)}`);
    browse = { root: data.root, path: data.path };
    // Remembered for the next window, only with write access (cfg.readOnly).
    if (!cfg.readOnly) {
      fetch(`${sessionBase}/last-folder?root=${encodeURIComponent(data.root)}&path=${encodeURIComponent(data.path)}`, { method: 'PUT', credentials: 'same-origin' }).catch(() => undefined);
    }
    $('root-select').value = data.root;
    renderCrumbs();
    const sorted = data.entries.slice().sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    if (sorted.length === 0) {
      listing.textContent = 'No folders or Moorhen files here.';
      return;
    }
    const table = document.createElement('table');
    sorted.forEach(e => {
      const tr = document.createElement('tr');
      tr.className = e.readable ? 'entry' : 'entry locked';
      const name = document.createElement('td');
      name.className = 'name';
      name.textContent = `${e.type === 'folder' ? '📁 ' : ''}${e.name}`;
      if (!e.readable) name.title = 'Your account may not open this';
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
          else openServerFile(data.root, childPath);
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

// Documented loading call: instance.files.loadFiles([{ url, filename }]).
// Moorhen picks the reader by file name: models, maps, and MTZ files (read
// into maps, with the usual FWT/PHWT and DELFWT/PHDELWT columns).
let usedSent = false;
async function openServerFile(root, p) {
  if (!instance) return;
  try {
    const f = await jsonFetch(`${sessionBase}/files?root=${encodeURIComponent(root)}&path=${encodeURIComponent(p)}`, { method: 'POST' });
    toast(`Opening ${f.name}…`);
    const url = `${sessionBase}/files/${encodeURIComponent(f.id)}/${encodeURIComponent(f.name)}`;
    const result = await instance.files.loadFiles([{ url, filename: f.name }], 'mff-server');
    if (!cfg.readOnly && !usedSent) {
      usedSent = true;
      fetch(`${sessionBase}/used`, { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
    }
    toast(Array.isArray(result) && result.length ? `Opened ${f.name}` : `Nothing could be read from ${f.name}`, !(Array.isArray(result) && result.length));
  } catch (err) {
    toast(err.message || String(err), true);
  }
}

// ---------- save (as the user) ----------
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
  $('save-folder').textContent = folderLabel();
  if (!cfg.canSave) {
    $('save-result').textContent = cfg.readOnlyReason || cfg.filesProblem || 'Saving is not available.';
  }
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

// The coordinates come from the molecule object: molecule.getAtoms(format)
// (MoorhenMolecule, in the API reference; not covered by the guides).
async function saveModel() {
  const result = $('save-result');
  result.classList.remove('error');
  const mol = instance.getMoleculeList().find(m => String(m.molNo) === $('save-molecule').value);
  if (!mol) return;
  const name = $('save-name').value.trim();
  result.textContent = 'Saving…';
  try {
    const text = await mol.getAtoms($('save-format').value);
    const url = `${sessionBase}/save?root=${encodeURIComponent(browse.root)}&path=${encodeURIComponent(browse.path)}&name=${encodeURIComponent(name)}`;
    const saved = await jsonFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: text });
    result.textContent = `Saved: ${saved.path} (${humanSize(saved.size)})`;
  } catch (err) {
    result.textContent = err.message;
    result.classList.add('error');
  }
}

function showDialog(id) {
  ['dlg-files', 'dlg-save'].forEach(d => { $(d).hidden = d !== id; });
  if (id === 'dlg-files') loadFolder(browse.root, browse.path);
  if (id === 'dlg-save') refreshMolecules();
}
document.querySelectorAll('.dlg-close').forEach(b => b.addEventListener('click', () => { $(b.dataset.close).hidden = true; }));
$('save-molecule').addEventListener('change', suggestName);
$('save-format').addEventListener('change', suggestName);
$('save-go').addEventListener('click', saveModel);

// ---------- Moorhen's own backups, on this module's server (per user and project) ----------
function backupStorage(mod) {
  if (typeof mod.createCallbackBackupStorage !== 'function') return undefined;
  const base = `${sessionBase}/backups`;
  return mod.createCallbackBackupStorage({
    save: async (backup) => {
      // Read-only access: backups can be restored but not kept or removed.
      if (cfg.readOnly) return String(backup.serNo);
      // octet-stream: core's JSON parser (1 MB limit) leaves it to the module
      await jsonFetch(base, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: JSON.stringify(backup) });
      return String(backup.serNo);
    },
    load: async (serNo) => {
      const res = await fetch(`${base}/${encodeURIComponent(serNo)}`, { credentials: 'same-origin' });
      if (res.status === 404) return undefined;
      if (!res.ok) throw new Error(`Backup not loaded (${res.status})`);
      return res.json();
    },
    remove: async (serNo) => {
      if (cfg.readOnly) return;
      await jsonFetch(`${base}/${encodeURIComponent(serNo)}`, { method: 'DELETE' });
    },
    list: async () => jsonFetch(base)
  });
}

// ---------- 2. Moorhen ----------
async function startMoorhen() {
  const moduleUrl = `${cfg.assets}/moorhen.js`;
  report('assets', `Loading Moorhen ${cfg.channel} ${cfg.version}…`);
  let mod;
  try {
    mod = await import(moduleUrl);
  } catch (err) {
    throw new Error(`could not load ${new URL(moduleUrl, window.location.href).href}: ${err.message || err}`);
  }
  mod.registerMoorhenWebComponent();
  const el = document.createElement('moorhen-web-component');
  el.id = 'moorhen';
  el.urlPrefix = `${cfg.assets}/MoorhenAssets`;
  if (cfg.monomers) el.monomerLibraryPath = cfg.monomers;
  el.allowScripting = false;
  const storage = backupStorage(mod);
  if (storage) el.backupStorage = storage;
  $('stage').appendChild(el);
  report('wasm', 'Starting Coot (WebAssembly, about 40 MB the first time)…');
  instance = await el.getMoorhenInstance();
  await instance.execWhenReady(() => undefined);
  report('ready', 'Moorhen ready');

  // ---------- 3. our entries in Moorhen's own menus ----------
  const menu = instance.menuSystem;
  if (menu) {
    menu.addToExistingSubmenu([
      { id: 'mff-open-server', type: 'item', label: 'Open from server…', description: `Files your account ${cfg.account || ''} may read`, keywords: ['server', 'open', 'mff'], onClick: () => showDialog('dlg-files') },
      { id: 'mff-save-server', type: 'item', label: 'Save to server…', description: 'Save a model as a new file on the server', keywords: ['server', 'save', 'mff'], onClick: () => showDialog('dlg-save') },
      { type: 'separator' }
    ], 'file', true);
    if (cfg.helpUrl) {
      menu.addToExistingSubmenu([
        { id: 'mff-help-local', type: 'item', label: 'Moorhen documentation (copy on this server)', onClick: () => window.open(cfg.helpUrl, '_blank', 'noopener') }
      ], 'help', true);
    }
  }
}

fillRoots();
if (cfg.projectGone) {
  // Deleted, or no longer shared with this user: say so, start nothing.
  const msg = 'This project is no longer available (deleted, or no longer shared with you). Your files on the server are untouched; your earlier Moorhen work is listed on the Settings tab.';
  const el = $('blocked');
  el.textContent = msg;
  el.hidden = false;
  report('error', msg, true);
  throw new Error('project gone');
}
startMoorhen().catch(err => {
  toast(`Moorhen did not start: ${err.message || err}`, true);
  report('error', `Moorhen did not start: ${err.message || err}`, true);
});
