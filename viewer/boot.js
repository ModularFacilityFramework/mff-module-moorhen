// The Moorhen page (served by routes/viewerRoutes.js on MFF's own address),
// built the way Moorhen's web component guide documents it
// (https://moorhen.org/docs/guides/developer/: webcomponent-setup,
// webcomponent-instance-api, webcomponent-menu, webcomponent-events).
// Plain browser JavaScript, no build step.
//   1. Runs only inside the MFF page. Opened on its own, or in a browser that
//      cannot isolate it there (no SharedArrayBuffer), it says so in one line
//      and stops; the MFF page is told and shows that line instead.
//   2. registerMoorhenWebComponent(); <moorhen-web-component> with url-prefix,
//      monomer-library, allowScripting false and backupStorage (this module's
//      server, per user and project), no width/height: it fills the page.
//   3. Moorhen's own File menu gets "Open from server…" and "Save to
//      server…" (menuSystem.addToExistingSubmenu). Files are read and written
//      AS the signed-in user. Nothing opens a new tab or window.
// Dates shown here come already formatted (day month year) from the server.

const cfg = JSON.parse(document.getElementById('moorhen-config').textContent);
const $ = (id) => document.getElementById(id);
const sessionBase = `${cfg.base}/s/${cfg.sid}`;
const embedded = window.top !== window.self;

// Core's colours (core v0.1.275), sent by the MFF page around this frame
// (this page is isolated, so it cannot read them itself). Before that,
// viewer.css falls back to the browser's system colours.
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
if (!embedded || !window.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
  const el = $('blocked');
  el.textContent = embedded
    ? 'This browser cannot run Moorhen inside MFF. Use Chrome, Edge or another Chromium-based browser.'
    : 'Moorhen opens only inside MFF. Open the Moorhen tab in MFF.';
  el.hidden = false;
  if (embedded) window.parent.postMessage({ type: 'moorhen-unsupported' }, window.location.origin);
  throw new Error(embedded ? 'not cross-origin isolated' : 'not inside MFF');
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
  }

  // ---------- 4. the session kept in the project ----------
  await restoreSession();
  if (!cfg.readOnly) keepSession();

  // ---------- 5. models handed over by another module ----------
  // Added to the restored session; keepSession then saves them with it.
  await openHandedOver();
}

async function openHandedOver() {
  const names = cfg.openFiles || [];
  if (names.length === 0) return;
  const failed = [];
  for (let i = 0; i < names.length; i += 1) {
    const name = names[i];
    toast(`Opening model ${i + 1} of ${names.length}: ${name}…`);
    try {
      const url = `${sessionBase}/opened/${i}/${encodeURIComponent(name)}`;
      const result = await instance.files.loadFiles([{ url, filename: name }], 'mff-server');
      if (!Array.isArray(result) || result.length === 0) failed.push(name);
    } catch (_) {
      failed.push(name);
    }
  }
  fetch(`${sessionBase}/opened`, { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
  if (failed.length) toast(`Could not open ${failed.join(', ')}`, true);
  else toast(names.length === 1 ? `Opened ${names[0]}` : `Opened ${names.length} models`);
}

// The session is a Moorhen backup with a fixed serial number, one per user and
// project, replaced each time: Moorhen's own format (time capsule fetchSession;
// maps and MTZ data are stored once as its data files), so its backup menu
// lists it too. It is saved (user's request, 08/12/2026; no timer, no popup):
//   - once when the session starts (after a kept session is restored);
//   - after every action that changes it (edits, refinement, molecules or maps
//     opened, closed or shown differently), 1 s after the last one, so a
//     burst of actions makes one save;
//   - when Moorhen loses focus (blur, hidden page, another MFF tab or module).
// The session goes to the MFF page, which stores it: switching inside MFF
// removes this frame at once, the MFF page stays.
const SESSION_SERNO = 'mff-session';
const CHANGE_DELAY_MS = 1000;

function toParent(msg) {
  if (!embedded) return;
  try {
    window.parent.postMessage(msg, window.location.origin);
  } catch (_) {
    // parent gone
  }
}

async function restoreSession() {
  const tc = instance.getTimeCapsule();
  if (!tc || !instance.session) return;
  let raw = null;
  try {
    raw = await tc.retrieveBackup(JSON.stringify({ type: 'manual', serNo: SESSION_SERNO }));
  } catch (_) {
    raw = null;
  }
  if (typeof raw !== 'string' || !raw) return;
  toast('Restoring your last Moorhen session in this project…');
  try {
    const n = await instance.session.loadSessionData(JSON.parse(raw));
    if (n === -1) toast('Your last session in this project was saved by another Moorhen version and could not be restored.', true);
    else toast('Your last Moorhen session in this project is back.');
  } catch (err) {
    toast(`Your last session in this project could not be restored: ${err.message || err}`, true);
  }
}

// Moorhen's current session, or null when nothing is loaded.
async function snapshot() {
  const tc = instance.getTimeCapsule();
  const molecules = instance.getMoleculeList();
  const maps = instance.getMapList();
  if (!tc || (molecules.length === 0 && maps.length === 0)) return null;
  await tc.updateDataFiles();
  const session = await tc.fetchSession(false);
  tc.setBusy(false);
  return {
    data: JSON.stringify(session),
    molNames: molecules.map(m => m.name),
    mapNames: maps.map(m => m.uniqueId),
    mtzNames: maps.filter(m => m.hasReflectionData).map(m => m.associatedReflectionFileName)
  };
}

function keepSession() {
  let running = null;
  let again = false;
  let lastSent = '';
  let changeTimer = null;
  let unsaved = false;
  // Tells the MFF page whether a change is not yet on its way to the server:
  // only then would a reload lose work, so only then it holds core's reload.
  const setUnsaved = v => {
    if (v === unsaved) return;
    unsaved = v;
    toParent({ type: 'moorhen-unsaved', unsaved: v });
  };
  // One snapshot at a time; a request while one runs makes one more after it.
  const take = (leaving) => {
    if (running) {
      again = leaving ? true : (again || 'change');
      return running;
    }
    running = snapshot()
      .then(s => {
        if (s && s.data !== lastSent) {
          lastSent = s.data;
          toParent({ type: 'moorhen-session', leaving: !!leaving, ...s });
        } else if (leaving) {
          toParent({ type: 'moorhen-leaving' });
        }
      })
      .catch(err => console.warn('[moorhen] session not taken', err))
      .finally(() => {
        running = null;
        if (again) {
          const l = again === true;
          again = false;
          take(l);
        } else if (!changeTimer) {
          setUnsaved(false);
        }
      });
    return running;
  };
  const leave = () => {
    // The MFF page stores what it already has at once, then the fresh copy.
    toParent({ type: 'moorhen-leaving' });
    take(true);
  };
  window.addEventListener('blur', leave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); });
  window.addEventListener('pagehide', leave);
  // Edits (newMoleculeChangedCallback), and molecules or maps opened, closed
  // or shown differently (the store's molecules and maps).
  const changed = () => {
    setUnsaved(true);
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => { changeTimer = null; take(false); }, CHANGE_DELAY_MS);
  };
  instance.newMoleculeChangedCallback(changed);
  if (typeof instance.subscribeToStore === 'function') {
    instance.subscribeToStore(state => state.molecules, changed);
    instance.subscribeToStore(state => state.maps, changed);
  }
  take(false); // the session as it starts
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
