// Who the signed-in user is on the server: the Unix account whose name is
// exactly their MFF username (university IDs such as c2049725, ntm109, found
// through getent / SSSD). Refused: no such account, root, uid < 1000, nobody.
// The same rule as mff-doppio's "run as the logged user".
const { execFile } = require('child_process');

const NAME_RE = /^[a-z_][a-z0-9_.-]{0,31}$/;
const CACHE_MS = 60 * 1000;
const cache = new Map();

function getent(name) {
  return new Promise(resolve => {
    execFile('/usr/bin/getent', ['passwd', name], { timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null);
      const parts = String(stdout).split('\n')[0].split(':');
      if (parts.length < 7 || parts[0] !== name) return resolve(null);
      return resolve({ uid: Number(parts[2]), home: parts[5] });
    });
  });
}

// Returns { ok: true, name, uid, home } or { ok: false, reason }.
async function serverAccount(user) {
  const name = user && typeof user.username === 'string' ? user.username : '';
  if (!NAME_RE.test(name)) return { ok: false, reason: `Your MFF user name "${name}" is not a server account name.` };
  const hit = cache.get(name);
  if (hit && hit.at > Date.now() - CACHE_MS) return hit.value;
  const pw = await getent(name);
  let value;
  if (!pw) value = { ok: false, reason: `There is no server account "${name}", so Moorhen cannot open server files for you.` };
  else if (!Number.isInteger(pw.uid) || pw.uid < 1000 || pw.uid === 65534) value = { ok: false, reason: `The server account "${name}" may not be used.` };
  else value = { ok: true, name, uid: pw.uid, home: pw.home };
  cache.set(name, { at: Date.now(), value });
  return value;
}

module.exports = { serverAccount };
