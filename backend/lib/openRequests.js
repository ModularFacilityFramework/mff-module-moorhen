// Models another module hands to Moorhen to open (AlphaPulldown's "open in
// Moorhen" button). The module sends the file CONTENTS, read through its own
// route with its own permission check, so Moorhen reads nothing from the
// server's folders for this. Kept in memory only, for that user only, until
// the Moorhen page has loaded them or for 10 minutes. One waiting request per
// user (a new one replaces it).
const crypto = require('crypto');

const KEEP_MS = 10 * 60 * 1000;
const MAX_FILES = 50;
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_ALL_BYTES = 600 * 1024 * 1024;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(pdb|ent|cif|mmcif)$/i;

const requests = new Map();

function sweep() {
  const now = Date.now();
  for (const [id, r] of requests) if (r.expires < now) requests.delete(id);
}
setInterval(sweep, 60 * 1000).unref();

function refuse(message, status = 400) {
  return Object.assign(new Error(message), { status, refused: true });
}

// files: [{ name, data: '<file text>' }]. Returns the request id.
function add(userId, projectId, files) {
  if (!Array.isArray(files) || files.length === 0) throw refuse('No model to open.');
  if (files.length > MAX_FILES) throw refuse(`At most ${MAX_FILES} models at once.`);
  let size = 0;
  const kept = files.map(f => {
    const name = f && typeof f.name === 'string' ? f.name : '';
    if (!NAME.test(name)) throw refuse(`Not a model file name Moorhen accepts: ${name.slice(0, 80) || '(empty)'} (letters, digits, . _ - and .pdb, .ent, .cif or .mmcif).`);
    if (typeof f.data !== 'string' || !f.data) throw refuse(`Empty model: ${name}.`);
    const data = Buffer.from(f.data, 'utf8');
    size += data.length;
    if (size > MAX_BYTES) throw refuse('The models are larger than 200 MB together. Open fewer at once.', 413);
    return { name, data };
  });
  sweep();
  for (const [id, r] of requests) if (r.userId === userId) requests.delete(id);
  const waiting = [...requests.values()].reduce((n, r) => n + r.size, 0);
  if (waiting + size > MAX_ALL_BYTES) throw refuse('Moorhen is busy with other models. Try again in a few minutes.', 503);
  const id = crypto.randomBytes(16).toString('hex');
  requests.set(id, { userId, projectId, files: kept, size, expires: Date.now() + KEEP_MS });
  return id;
}

function get(id, userId) {
  const r = typeof id === 'string' ? requests.get(id) : undefined;
  if (!r || r.userId !== userId || r.expires < Date.now()) return null;
  return r;
}

function remove(id, userId) {
  if (get(id, userId)) requests.delete(id);
}

module.exports = { add, get, remove, MAX_BYTES };
