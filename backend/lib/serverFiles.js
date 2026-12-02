// Server folders a user may browse in Moorhen, and the file operations on
// them. Two rules, both always applied:
//   1. Confinement (MFF's rule): only inside a "root": the linked Unix
//      account's home folder, folders an administrator listed in Settings,
//      and the user's MFF workspace when core has one. No hidden (dot) names
//      below a root, no way out through a symbolic link (real paths are
//      compared).
//   2. Unix permissions (the server's rule): inside a home or listed folder,
//      every read, listing and save is checked for the linked Unix account
//      first (unixAccess.check). The MFF workspace is core's own per-user
//      folder, so it needs no Unix account.
const fs = require('fs');
const path = require('path');
const unix = require('./unixAccess');

const MAX_LIST = 2000;

// What Moorhen can open, by name (matches Moorhen's own loadFiles rules).
const KINDS = [
  { re: /\.(pdb|ent|cif|mmcif)(\.gz)?$/i, kind: 'model' },
  { re: /\.mtz$/i, kind: 'mtz' },
  { re: /\.(map|mrc|ccp4)(\.gz)?$/i, kind: 'map' }
];

function kindOf(name) {
  const hit = KINDS.find(k => k.re.test(name));
  return hit ? hit.kind : null;
}

class FileError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const REASON_TEXT = {
  denied: 'Your Unix account may not open this.',
  not_found: 'Not found.',
  not_a_file: 'Not a file.',
  not_a_folder: 'Not a folder.',
  no_account: 'Your MFF account is not linked to a Unix account.',
  acl_unreadable: 'The permissions of this path could not be read.',
  invalid: 'Invalid path.'
};

function fail(reason) {
  const status = reason === 'not_found' ? 404 : reason === 'invalid' ? 400 : 403;
  throw new FileError(status, reason, REASON_TEXT[reason] || 'Refused.');
}

// The roots this user has, in display order. Each: { key, label, path, unix }.
// `unix: true` means the Unix check applies inside it.
async function rootsFor({ account, extraRoots, workspace }) {
  const roots = [];
  if (account && account.home) {
    roots.push({ key: 'home', label: `Home (${account.home})`, path: account.home, unix: true });
  }
  if (account) {
    (extraRoots || []).forEach((p, i) => {
      roots.push({ key: `r${i + 1}`, label: p, path: p, unix: true });
    });
  }
  if (workspace && workspace.active && workspace.path) {
    roots.push({ key: 'workspace', label: 'MFF workspace', path: workspace.path, unix: false });
  }
  const real = [];
  for (const r of roots) {
    try {
      real.push({ ...r, real: await fs.promises.realpath(r.path) });
    } catch (_) {
      // a listed folder that does not exist (or cannot be resolved) is left out
    }
  }
  return real;
}

// Turns (rootKey, relative path) into a real absolute path inside that root.
async function resolveIn(roots, rootKey, relPath) {
  const root = roots.find(r => r.key === rootKey);
  if (!root) throw new FileError(404, 'no_root', 'Unknown folder.');
  const rel = typeof relPath === 'string' ? relPath : '';
  if (rel.includes('\0')) fail('invalid');
  const parts = rel.split('/').filter(Boolean);
  for (const part of parts) {
    if (part === '.' || part === '..' || part.startsWith('.')) fail('invalid');
  }
  const joined = path.join(root.real, ...parts);
  let real;
  try {
    real = await fs.promises.realpath(joined);
  } catch (_) {
    fail('not_found');
  }
  if (real !== root.real && !real.startsWith(root.real + path.sep)) {
    // a symbolic link pointing out of the root
    throw new FileError(403, 'outside', 'This path leads outside the folder.');
  }
  return { root, real, rel: parts.join('/') };
}

async function checkAccess(root, account, real, want) {
  if (!root.unix) {
    let st;
    try {
      st = await fs.promises.stat(real);
    } catch (_) {
      fail('not_found');
    }
    if (want === 'read-file' && !st.isFile()) fail('not_a_file');
    if (want !== 'read-file' && !st.isDirectory()) fail('not_a_folder');
    return st;
  }
  const res = await unix.check(real, account, want);
  if (!res.ok) fail(res.reason);
  return res.stat;
}

async function list(ctx, rootKey, relPath) {
  const { root, real, rel } = await resolveIn(ctx.roots, rootKey, relPath);
  await checkAccess(root, ctx.account, real, 'list-dir');
  let dirents;
  try {
    dirents = await fs.promises.readdir(real, { withFileTypes: true });
  } catch (_) {
    throw new FileError(403, 'backend_denied', 'The MFF server account cannot read this folder.');
  }
  dirents = dirents.filter(d => !d.name.startsWith('.'));
  const truncated = dirents.length > MAX_LIST;
  dirents = dirents.slice(0, MAX_LIST);
  const entries = [];
  for (const d of dirents) {
    const full = path.join(real, d.name);
    if (d.isSymbolicLink()) {
      // a link is listed only when it stays inside this folder's root
      let target;
      try {
        target = await fs.promises.realpath(full);
      } catch (_) {
        continue; // broken link
      }
      if (target !== root.real && !target.startsWith(root.real + path.sep)) continue;
    }
    let st = null;
    try {
      st = await fs.promises.stat(full);
    } catch (_) {
      st = null;
    }
    if (!st) continue;
    const isDir = st.isDirectory();
    const kind = isDir ? null : kindOf(d.name);
    if (!isDir && !kind) continue; // only what Moorhen can open
    entries.push({ name: d.name, stat: st, isDir, kind });
  }
  let access;
  if (root.unix) access = await unix.entryAccess(real, entries, ctx.account);
  else access = entries.map(() => true);
  return {
    root: rootKey,
    path: rel,
    truncated,
    entries: entries.map((e, i) => ({
      name: e.name,
      type: e.isDir ? 'folder' : 'file',
      kind: e.kind,
      size: e.isDir ? null : e.stat.size,
      modified: e.stat.mtime.toISOString(),
      readable: access[i]
    }))
  };
}

async function openForRead(ctx, rootKey, relPath) {
  const { root, real, rel } = await resolveIn(ctx.roots, rootKey, relPath);
  const st = await checkAccess(root, ctx.account, real, 'read-file');
  if (!kindOf(path.basename(real))) throw new FileError(400, 'not_supported', 'Moorhen cannot open this kind of file.');
  return { real, rel, root, size: st.size, name: path.basename(real) };
}

const SAVE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(cif|pdb)$/;

// Writes `data` as a NEW file in (rootKey, relDir). Never replaces a file.
async function saveNew(ctx, rootKey, relDir, name, data) {
  if (!SAVE_NAME_RE.test(name || '')) {
    throw new FileError(400, 'bad_name', 'File name: letters, digits, . _ - only, ending in .cif or .pdb.');
  }
  const { root, real, rel } = await resolveIn(ctx.roots, rootKey, relDir);
  await checkAccess(root, ctx.account, real, 'write-dir');
  const target = path.join(real, name);
  let handle;
  try {
    handle = await fs.promises.open(target, 'wx', 0o644);
  } catch (err) {
    if (err.code === 'EEXIST') throw new FileError(409, 'exists', `${name} already exists there; choose another name.`);
    throw new FileError(403, 'backend_denied', 'The MFF server account cannot write in this folder.');
  }
  try {
    await handle.writeFile(data);
  } finally {
    await handle.close();
  }
  return { path: target, rel: rel ? `${rel}/${name}` : name, size: data.length };
}

module.exports = { rootsFor, resolveIn, list, openForRead, saveNew, kindOf, FileError };
