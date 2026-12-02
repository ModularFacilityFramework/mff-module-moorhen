// Checks whether a Unix account may read or write a path, the way the kernel
// would, without running anything as that account. The backend itself reads
// and writes as its own account; this check comes first, so a user only gets
// what their own Unix account could get in a shell (and never more than the
// backend's account can reach either).
//
// What it evaluates, for the linked account (uid + all its groups):
//   - every directory from / down to the target needs search (x);
//   - the target needs the asked bits (r to read a file, r+x to list a folder,
//     w+x on a folder to create a file in it);
//   - POSIX ACLs are honoured when a path has one (read with getfacl), with the
//     usual order: owner, named user, owning group and named groups, other,
//     and the mask on named entries and groups.
// Root (uid 0) and system accounts (uid < 1000, nobody) are never accepted.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const R = 4;
const W = 2;
const X = 1;

const ACCOUNT_CACHE_MS = 5 * 60 * 1000;
const accountCache = new Map();

function run(cmd, args, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err) return reject(err);
      resolve(stdout.toString());
    });
  });
}

const NAME_RE = /^[a-z_][a-z0-9_.-]{0,31}$/i;

// Looks a Unix account up through NSS (local files, LDAP, sssd: whatever the
// server uses). Returns null when there is no such usable account.
async function lookupAccount(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) return null;
  const cached = accountCache.get(name);
  if (cached && cached.at > Date.now() - ACCOUNT_CACHE_MS) return cached.account;
  let account = null;
  try {
    const line = (await run('getent', ['passwd', name])).split('\n')[0];
    const parts = line.split(':');
    if (parts.length >= 7 && parts[0] === name) {
      const uid = Number(parts[2]);
      const gid = Number(parts[3]);
      const groupsOut = await run('id', ['-G', name]);
      const gids = new Set(groupsOut.trim().split(/\s+/).map(Number).filter(Number.isFinite));
      gids.add(gid);
      if (Number.isInteger(uid) && uid >= 1000 && uid !== 65534) {
        account = { name, uid, gid, gids, home: parts[5] };
      }
    }
  } catch (_) {
    account = null;
  }
  accountCache.set(name, { at: Date.now(), account });
  return account;
}

function clearAccountCache() {
  accountCache.clear();
}

// getfacl on several paths at once; only paths that carry an ACL beyond the
// mode bits come back. Map<path, entries[]>.
async function readAcls(paths) {
  const result = new Map();
  if (paths.length === 0) return result;
  let out;
  try {
    out = await run('getfacl', ['--skip-base', '--numeric', '--absolute-names', '--', ...paths], 8000);
  } catch (err) {
    // getfacl exits non-zero if one path vanished; a missing getfacl means we
    // cannot see ACLs at all, which must not grant anything: callers treat a
    // thrown error as "refused".
    if (err && err.code === 'ENOENT') throw new Error('getfacl is not installed');
    out = err && err.stdout ? String(err.stdout) : '';
    if (!out) throw new Error('getfacl failed');
  }
  let current = null;
  for (const raw of out.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('# file: ')) {
      current = line.slice(8);
      result.set(current, []);
      continue;
    }
    if (!current || !line || line.startsWith('#')) continue;
    const m = line.match(/^(default:)?(user|group|mask|other):([^:]*):([rwx-]{3})/);
    if (!m || m[1]) continue; // default entries do not apply to access
    const perms = (m[4][0] === 'r' ? R : 0) | (m[4][1] === 'w' ? W : 0) | (m[4][2] === 'x' ? X : 0);
    result.get(current).push({ tag: m[2], qualifier: m[3], perms });
  }
  return result;
}

function modeAllows(st, account, want) {
  const mode = st.mode;
  let bits;
  if (st.uid === account.uid) bits = (mode >> 6) & 7;
  else if (account.gids.has(st.gid)) bits = (mode >> 3) & 7;
  else bits = mode & 7;
  return (bits & want) === want;
}

function aclAllows(st, entries, account, want) {
  if (st.uid === account.uid) {
    const owner = entries.find(e => e.tag === 'user' && e.qualifier === '');
    const bits = owner ? owner.perms : (st.mode >> 6) & 7;
    return (bits & want) === want;
  }
  const maskEntry = entries.find(e => e.tag === 'mask');
  const mask = maskEntry ? maskEntry.perms : 7;
  const named = entries.find(e => e.tag === 'user' && e.qualifier !== '' && Number(e.qualifier) === account.uid);
  if (named) return ((named.perms & mask) & want) === want;
  const groupEntries = entries.filter(e => e.tag === 'group' && (
    (e.qualifier === '' && account.gids.has(st.gid)) ||
    (e.qualifier !== '' && account.gids.has(Number(e.qualifier)))
  ));
  if (groupEntries.length > 0) {
    return groupEntries.some(e => ((e.perms & mask) & want) === want);
  }
  const other = entries.find(e => e.tag === 'other');
  const bits = other ? other.perms : st.mode & 7;
  return (bits & want) === want;
}

function allows(st, acl, account, want) {
  if (acl && acl.length > 0) return aclAllows(st, acl, account, want);
  return modeAllows(st, account, want);
}

// The directories that must be searchable to reach `absPath` (/, then each
// parent), not including absPath itself.
function ancestorsOf(absPath) {
  const list = [];
  let dir = path.dirname(absPath);
  for (;;) {
    list.unshift(dir);
    if (dir === '/') break;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return list;
}

// Checks `absPath` (already resolved with realpath) for `account`.
// want: 'read-file' | 'list-dir' | 'write-dir'. Returns { ok, reason }.
async function check(absPath, account, want) {
  if (!account) return { ok: false, reason: 'no_account' };
  if (!path.isAbsolute(absPath)) return { ok: false, reason: 'invalid' };
  const chain = [...ancestorsOf(absPath), absPath];
  let stats;
  try {
    stats = await Promise.all(chain.map(p => fs.promises.stat(p)));
  } catch (_) {
    return { ok: false, reason: 'not_found' };
  }
  let acls;
  try {
    acls = await readAcls(chain);
  } catch (_) {
    return { ok: false, reason: 'acl_unreadable' };
  }
  for (let i = 0; i < chain.length - 1; i += 1) {
    if (!stats[i].isDirectory()) return { ok: false, reason: 'not_found' };
    if (!allows(stats[i], acls.get(chain[i]), account, X)) return { ok: false, reason: 'denied' };
  }
  const target = stats[stats.length - 1];
  const targetAcl = acls.get(absPath);
  if (want === 'read-file') {
    if (!target.isFile()) return { ok: false, reason: 'not_a_file' };
    if (!allows(target, targetAcl, account, R)) return { ok: false, reason: 'denied' };
  } else if (want === 'list-dir') {
    if (!target.isDirectory()) return { ok: false, reason: 'not_a_folder' };
    if (!allows(target, targetAcl, account, R | X)) return { ok: false, reason: 'denied' };
  } else if (want === 'write-dir') {
    if (!target.isDirectory()) return { ok: false, reason: 'not_a_folder' };
    if (!allows(target, targetAcl, account, W | X)) return { ok: false, reason: 'denied' };
  } else {
    return { ok: false, reason: 'invalid' };
  }
  return { ok: true, stat: target };
}

// For a folder listing: which entries the account could open (mode bits and
// ACLs of each entry). Entries the account could not open are still listed
// (their names are readable once the folder is), marked readable: false.
async function entryAccess(dirPath, entries, account) {
  const full = entries.map(e => path.join(dirPath, e.name));
  let acls = new Map();
  try {
    acls = await readAcls(full);
  } catch (_) {
    return entries.map(() => false);
  }
  return entries.map((e, i) => {
    if (!e.stat) return false;
    const want = e.stat.isDirectory() ? (R | X) : R;
    return allows(e.stat, acls.get(full[i]), account, want);
  });
}

module.exports = { lookupAccount, clearAccountCache, check, entryAccess, readAcls, _test: { aclAllows, modeAllows } };
