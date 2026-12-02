// Sign-in for the viewer on the apps origin, which cannot send MFF's access
// token. Kept in memory: a backend restart signs every viewer out (the user
// opens Moorhen again from MFF).
//
//   ticket  - made by MFF's own API for a signed-in user; one use, 60 s.
//   login   - what the ticket becomes: an HttpOnly cookie on this browser,
//             8 h at most, ended when the user's MFF sign-in ends.
//   session - one opened viewer (one tab or frame): its project, its build
//             and the server files opened in it. Only its own user's login
//             can use it.
const crypto = require('crypto');

const TICKET_MS = 60 * 1000;
const LOGIN_MS = 8 * 60 * 60 * 1000;
const MAX_FILES_PER_SESSION = 200;

const tickets = new Map();
const logins = new Map();
const sessions = new Map();

function token() {
  return crypto.randomBytes(32).toString('base64url');
}

function sweep() {
  const now = Date.now();
  for (const [k, t] of tickets) if (t.expires < now) tickets.delete(k);
  for (const [k, l] of logins) if (l.expires < now) logins.delete(k);
  for (const [k, s] of sessions) if (!logins.has(s.loginId) && s.created < now - LOGIN_MS) sessions.delete(k);
}
setInterval(sweep, 60 * 1000).unref();

function createTicket({ userId, channel, projectId, dbSessionId, helpUrl, parentOrigin }) {
  const id = token();
  tickets.set(id, {
    userId, channel, projectId, dbSessionId, helpUrl: helpUrl || null, parentOrigin: parentOrigin || null,
    expires: Date.now() + TICKET_MS
  });
  return id;
}

// Uses a ticket up: returns { login, session } or null.
function redeemTicket(id) {
  if (typeof id !== 'string') return null;
  const t = tickets.get(id);
  if (!t) return null;
  tickets.delete(id);
  if (t.expires < Date.now()) return null;
  const loginId = token();
  const login = { id: loginId, userId: t.userId, expires: Date.now() + LOGIN_MS };
  logins.set(loginId, login);
  const sid = crypto.randomBytes(12).toString('hex');
  const session = {
    id: sid,
    loginId,
    userId: t.userId,
    channel: t.channel,
    projectId: t.projectId,
    dbSessionId: t.dbSessionId,
    helpUrl: t.helpUrl,
    parentOrigin: t.parentOrigin,
    created: Date.now(),
    files: new Map()
  };
  sessions.set(sid, session);
  return { login, session };
}

function loginFor(cookieValue) {
  if (typeof cookieValue !== 'string') return null;
  const l = logins.get(cookieValue);
  if (!l || l.expires < Date.now()) return null;
  return l;
}

function sessionFor(sid, userId) {
  const s = sessions.get(sid);
  if (!s || s.userId !== userId) return null;
  return s;
}

// f: { root, rel, name }. Returns the file id the page fetches it by.
function addFile(session, f) {
  for (const [id, existing] of session.files) {
    if (existing.root === f.root && existing.rel === f.rel) return id;
  }
  if (session.files.size >= MAX_FILES_PER_SESSION) return null;
  const id = String(session.files.size + 1);
  session.files.set(id, { root: f.root, rel: f.rel, name: f.name });
  return id;
}

function endUser(userId) {
  for (const [k, t] of tickets) if (t.userId === userId) tickets.delete(k);
  for (const [k, l] of logins) if (l.userId === userId) logins.delete(k);
  for (const [k, s] of sessions) if (s.userId === userId) sessions.delete(k);
}

module.exports = { createTicket, redeemTicket, loginFor, sessionFor, addFile, endUser, LOGIN_MS };
