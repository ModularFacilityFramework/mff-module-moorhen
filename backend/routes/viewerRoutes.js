// The Moorhen viewer, served on MFF's own address through the main backend
// (manifest identifiedRoutes: { path: "/viewer" }): the page, Moorhen's
// assets and WebAssembly, and the user's files. The browser loads these by
// itself (frame, scripts, workers, wasm) and cannot add MFF's access-token
// header, so they are signed in by this module's own HttpOnly cookie, set
// from a one-use link the MFF page asks for (../lib/viewerSessions.js); core
// runs `identify` below on every request, then its module and page checks.
//
// Every /viewer response (and only those; MFF's own pages are untouched)
// carries the cross-origin isolation headers Moorhen needs for
// SharedArrayBuffer (its WebAssembly uses threads):
//   Document-Isolation-Policy: isolate-and-require-corp (inside the MFF page,
//     browsers that support it, i.e. Chromium-based ones)
//   Cross-Origin-Embedder-Policy: require-corp (Moorhen's workers and wasm)
// Moorhen runs only inside the MFF page: the module sends no
// Cross-Origin-Opener-Policy of its own, and the page opened on its own says
// so and stops (viewer/boot.js), whatever headers core adds.
//   Cross-Origin-Resource-Policy: same-origin
//   and the page's Content-Security-Policy, which also applies to Moorhen's
//   workers (they take it from their own response).
// Everything comes from the same origin, so nothing needs CORS.
//
// Server files are listed, read and written AS the signed-in user through
// the root-owned file helper (../lib/helper.js).
const express = require('express');
const fs = require('fs');
const path = require('path');
const store = require('../lib/store');
const serverFiles = require('../lib/serverFiles');
const builds = require('../lib/moorhenBuilds');
const sessions = require('../lib/viewerSessions');
const projects = require('../lib/projects');
const { userContext, monomerLibrary, rootsForClient } = require('../lib/context');
const { siteConfig } = require('../lib/siteConfig');
const { sendError } = require('./apiRoutes');
const { readBody } = require('../lib/readBody');
const openRequests = require('../lib/openRequests');

const COOKIE = 'moorhen_viewer';
const MAX_SAVE_BYTES = 200 * 1024 * 1024;
const VIEWER_DIR = path.join(__dirname, '..', '..', 'viewer');
const IMMUTABLE = 'private, max-age=31536000, immutable';

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}


// Scripts only from this origin. Moorhen's bundled gemmi (embind) builds
// functions with `new Function`, and Moorhen's own scripting console runs
// the user's scripts, hence 'unsafe-eval'. No other site is reached (MathJax
// falls back to the copy in MoorhenAssets).
const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ');

function isolation(req, res, next) {
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Document-Isolation-Policy', 'isolate-and-require-corp');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', PAGE_CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}

function escapeJsonForHtml(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}


module.exports = function buildViewerRouter(api, { viewerBase, moduleVersion }) {
  const router = express.Router();
  router.use('/viewer', isolation);
  // Core v0.1.329 levels: the identified route needs page `view`; every
  // change below also needs write on it (POST .../files only looks and is a
  // manifest readRoute). An older core ignores the option.
  const viewWrite = api.requirePage('view', { level: 'write' });

  // ---- sign-in (called by core on every request under /viewer) ----
  if (typeof api.registerIdentifiedRoute === 'function') {
    api.registerIdentifiedRoute('/viewer', {
      page: 'view',
      identify: async (req) => {
        const url = new URL(req.originalUrl || req.url, 'http://local');
        if (url.pathname === `${viewerBase}/open`) {
          const redeemed = sessions.redeemTicket(url.searchParams.get('ticket'));
          if (!redeemed) return null;
          req.moorhenRedeemed = redeemed;
          return redeemed.login.userId;
        }
        const login = sessions.loginFor(readCookie(req, COOKIE));
        if (!login) return null;
        req.moorhenLogin = login;
        return login.userId;
      }
    });
  }
  if (typeof api.onUserSignOut === 'function') {
    api.onUserSignOut(async ({ userId }) => sessions.endUser(Number(userId)));
  }

  function currentSession(req, res) {
    const s = sessions.sessionFor(req.params.sid, Number(req.user && req.user.id));
    if (!s) {
      res.status(404).json({ error: 'no_session', message: 'This Moorhen window has ended. Open the Moorhen tab again.' });
      return null;
    }
    return s;
  }

  // ---- open: the one-use ticket becomes this browser's viewer cookie ----
  router.get('/viewer/open', (req, res) => {
    const r = req.moorhenRedeemed;
    if (!r || r.login.userId !== Number(req.user.id)) return res.status(401).send('This link has expired. Open the Moorhen tab again.');
    const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const maxAge = Math.floor(sessions.LOGIN_MS / 1000);
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(r.login.id)}; Path=${viewerBase}; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
    res.setHeader('Cache-Control', 'no-store');
    // A page that moves on by itself (not an HTTP redirect): the move is a
    // same-origin navigation in every browser, which core's check accepts.
    const next = `${viewerBase}/s/${r.session.id}/`;
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${next}"><title>Moorhen</title></head><body><p>Opening Moorhen… <a href="${next}">continue</a></p></body></html>`);
  });

  // ---- the viewer page ----
  router.get('/viewer/s/:sid/', async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    try {
      const build = builds.get(s.channel);
      if (!build) return res.status(503).send('This Moorhen build is not installed.');
      const ctx = await userContext(api, req.user);
      const access = await projects.access(api, req.user, s.projectId);
      let roots = [];
      let filesProblem = ctx.account.ok ? null : ctx.account.reason;
      if (ctx.account.ok) {
        try {
          roots = await serverFiles.availableRoots(ctx);
        } catch (err) {
          filesProblem = err.message;
        }
      }
      const lastFolder = await store.getState(api.pool, req.user.id, 'lastFolder');
      const waiting = openRequests.get(s.openId, Number(req.user.id));
      const cfg = {
        base: viewerBase,
        sid: s.id,
        channel: s.channel,
        version: build.version,
        assets: `${viewerBase}/assets/${build.key}/${build.version}`,
        monomers: monomerLibrary(ctx.site) ? `${viewerBase}/monomers` : null,
        account: ctx.account.ok ? ctx.account.name : null,
        filesProblem,
        roots: rootsForClient(roots),
        lastFolder,
        openFiles: waiting ? waiting.files.map(f => f.name) : [],
        projectGone: !access.canRead,
        readOnly: !!(req.user.viewAs || s.readOnly),
        canSave: !req.user.viewAs && !s.readOnly && access.canWrite && !filesProblem,
        readOnlyReason: s.readOnly ? 'You have read-only access to Moorhen, so models cannot be saved to the server.'
          : access.canWrite ? null : 'This project is read-only for you, so models cannot be saved from it.'
      };
      const html = fs.readFileSync(path.join(VIEWER_DIR, 'index.html'), 'utf8')
        .replace('__CONFIG__', escapeJsonForHtml(cfg))
        .replace(/__APP__/g, `${viewerBase}/app/${moduleVersion}`);
      res.setHeader('Content-Security-Policy', PAGE_CSP);
      res.setHeader('Cache-Control', 'no-store');
      res.type('html').send(html);
    } catch (err) {
      sendError(res, err);
    }
  });

  // ---- our own page script and style (versioned by the module version) ----
  router.get('/viewer/app/:ver/:file', (req, res) => {
    const allowed = { 'boot.js': 'text/javascript', 'viewer.css': 'text/css' };
    const type = allowed[req.params.file];
    if (!type || req.params.ver !== moduleVersion) return res.status(404).end();
    res.setHeader('Cache-Control', IMMUTABLE);
    res.type(type).sendFile(path.join(VIEWER_DIR, req.params.file));
  });

  // ---- Moorhen itself (stable or dev), from node_modules ----
  for (const b of builds.builds()) {
    if (b.missing) continue;
    const prefix = `/viewer/assets/${b.key}/${b.version}`;
    router.get(`${prefix}/moorhen.js`, (req, res) => {
      res.setHeader('Cache-Control', IMMUTABLE);
      res.type('text/javascript').sendFile(b.entry);
    });
    router.use(`${prefix}/MoorhenAssets`, express.static(b.assets, {
      dotfiles: 'deny',
      index: false,
      fallthrough: false,
      setHeaders: (res, filePath) => {
        res.setHeader('Cache-Control', IMMUTABLE);
        if (filePath.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
      }
    }));
  }

  // ---- CCP4 monomer library (ligand restraints), read-only ----
  router.get('/viewer/monomers/:letter/:file', async (req, res) => {
    let lib;
    try {
      lib = monomerLibrary(siteConfig(api, await store.getSettings(api.pool)));
    } catch (err) {
      return sendError(res, err);
    }
    const { letter, file } = req.params;
    if (!lib || !/^[a-z0-9]$/.test(letter) || !/^[A-Za-z0-9_-]{1,12}\.cif$/.test(file) || file[0].toLowerCase() !== letter) {
      return res.status(404).end();
    }
    const code = file.slice(0, -4);
    // Codes that are Windows reserved names (CON, AUX, ...) are stored as CODE_CODE.cif.
    const candidates = [path.join(lib, letter, file), path.join(lib, letter, `${code}_${code}.cif`)];
    for (const c of candidates) {
      try {
        const real = fs.realpathSync(c);
        if (real.startsWith(lib + path.sep) && fs.statSync(real).isFile()) {
          res.setHeader('Cache-Control', 'private, max-age=86400');
          return res.type('text/plain').sendFile(real);
        }
      } catch (_) {
        // next
      }
    }
    return res.status(404).end();
  });

  // ---- models handed over by another module (lib/openRequests.js) ----
  router.get('/viewer/s/:sid/opened/:n/:name', (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    const waiting = openRequests.get(s.openId, Number(req.user.id));
    const f = waiting && waiting.files[Number(req.params.n)];
    if (!f) return res.status(404).json({ error: 'gone', message: 'These models are no longer waiting. Use the button again.' });
    res.setHeader('Cache-Control', 'no-store');
    return res.type('application/octet-stream').send(f.data);
  });

  // Loaded: forget them (a manifest readRoute, nothing stored changes).
  router.post('/viewer/s/:sid/opened', (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    openRequests.remove(s.openId, Number(req.user.id));
    return res.json({ ok: true });
  });

  // ---- server files, AS the signed-in user ----
  router.get('/viewer/s/:sid/browse', async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    try {
      const ctx = await userContext(api, req.user);
      const listing = await serverFiles.list(ctx, String(req.query.root || ''), String(req.query.path || ''));
      listing.entries.forEach(e => {
        e.modifiedText = api.dates ? api.dates.formatDateTime(e.modified) : '';
      });
      res.json(listing);
    } catch (err) {
      sendError(res, err);
    }
  });

  // The folder last opened, remembered for the next window (needs write).
  router.put('/viewer/s/:sid/last-folder', viewWrite, async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Read-only while viewing as someone else.' });
    try {
      const root = String(req.query.root || '');
      if (!root) return res.status(400).json({ error: 'invalid', message: 'Invalid folder.' });
      await store.setState(api.pool, req.user.id, 'lastFolder', { root, path: String(req.query.path || '') });
      return res.json({ ok: true });
    } catch (err) {
      return sendError(res, err);
    }
  });

  // The first file opened makes the window a project item (needs write).
  router.post('/viewer/s/:sid/used', viewWrite, async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Read-only while viewing as someone else.' });
    const build = builds.get(s.channel);
    projects.sessionUsed(api, s, build ? `${build.label} ${build.version}` : s.channel).catch(() => undefined);
    return res.json({ ok: true });
  });

  // Adds a server file to this viewer; the page then fetches it by id.
  router.post('/viewer/s/:sid/files', (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    const root = String(req.query.root || '');
    const rel = String(req.query.path || '');
    const name = rel.split('/').pop();
    if (!root || !name) return res.status(400).json({ error: 'invalid', message: 'Invalid file.' });
    const id = sessions.addFile(s, { root, rel, name });
    if (!id) return res.status(429).json({ error: 'too_many_files', message: 'Too many files in this Moorhen window.' });
    return res.json({ id, name });
  });

  // Streams a server file, read AS the user (the kernel decides).
  router.get('/viewer/s/:sid/files/:fid/:name', async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    const f = s.files.get(req.params.fid);
    if (!f) return res.status(404).json({ error: 'no_file', message: 'Unknown file.' });
    try {
      const ctx = await userContext(api, req.user);
      const { header, stream, kill } = await serverFiles.openForRead(ctx, f.root, f.rel);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Length', String(header.size));
      res.type('application/octet-stream');
      res.on('close', () => { if (!res.writableFinished) kill(); });
      stream.pipe(res);
      stream.resume();
    } catch (err) {
      sendError(res, err);
    }
  });

  // Saves a model as a NEW file, written AS the user. Body: the file text.
  router.post('/viewer/s/:sid/save', viewWrite, async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Saving is off while viewing as someone else.' });
    try {
      const access = await projects.access(api, req.user, s.projectId);
      if (!access.canRead) return res.status(403).json({ error: 'project_gone', message: 'This project is no longer available (deleted, or no longer shared with you), so nothing can be saved to it. Your files are untouched.' });
      if (!access.canWrite) return res.status(403).json({ error: 'read_only', message: 'This project is read-only for you, so models cannot be saved from it.' });
      const data = await readBody(req, MAX_SAVE_BYTES);
      if (data.length === 0) return res.status(400).json({ error: 'empty', message: 'Nothing to save.' });
      const ctx = await userContext(api, req.user);
      const saved = await serverFiles.saveNew(ctx, String(req.query.root || ''), String(req.query.path || ''), String(req.query.name || ''), data);
      const saveId = await store.recordSave(api.pool, {
        sessionId: s.dbSessionId,
        userId: req.user.id,
        projectId: s.projectId,
        accountName: ctx.account.name,
        filePath: saved.path,
        size: saved.size
      });
      const build = builds.get(s.channel);
      await projects.sessionUsed(api, s, build ? `${build.label} ${build.version}` : s.channel);
      await projects.modelSaved(api, s, { saveId, path: saved.path });
      res.json({ path: saved.path, rel: saved.rel, size: saved.size });
    } catch (err) {
      if (err && err.tooLarge) return res.status(413).json({ error: 'too_large', message: 'The model is larger than 200 MB.' });
      sendError(res, err);
    }
  });

  // ---- Moorhen's own backups (documented backupStorage), per user and project ----
  const MAX_BACKUP_BYTES = 300 * 1024 * 1024;
  router.get('/viewer/s/:sid/backups', async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    try {
      res.json(await store.listBackups(api.pool, req.user.id, s.projectId));
    } catch (err) {
      sendError(res, err);
    }
  });
  router.get('/viewer/s/:sid/backups/:serNo', async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    try {
      const b = await store.loadBackup(api.pool, req.user.id, s.projectId, req.params.serNo);
      if (!b) return res.status(404).json({ error: 'not_found', message: 'No such backup.' });
      return res.json(b);
    } catch (err) {
      return sendError(res, err);
    }
  });
  router.post('/viewer/s/:sid/backups', viewWrite, async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Read-only while viewing as someone else.' });
    try {
      const body = JSON.parse((await readBody(req, MAX_BACKUP_BYTES)).toString('utf8'));
      if (!body || (typeof body.serNo !== 'string' && typeof body.serNo !== 'number') || typeof body.data !== 'string') {
        return res.status(400).json({ error: 'invalid', message: 'Invalid backup.' });
      }
      const { data, ...meta } = body;
      await store.saveBackup(api.pool, req.user.id, s.projectId, body.serNo, meta, data);
      return res.json({ serNo: body.serNo });
    } catch (err) {
      if (err && err.tooLarge) return res.status(413).json({ error: 'too_large', message: 'Backup larger than 300 MB.' });
      if (err && err.quota) return res.status(413).json({ error: 'quota', message: err.message });
      if (err instanceof SyntaxError) return res.status(400).json({ error: 'invalid', message: 'Invalid backup.' });
      return sendError(res, err);
    }
  });
  router.delete('/viewer/s/:sid/backups/:serNo', viewWrite, async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Read-only while viewing as someone else.' });
    try {
      await store.removeBackup(api.pool, req.user.id, s.projectId, req.params.serNo);
      return res.json({ ok: true });
    } catch (err) {
      return sendError(res, err);
    }
  });

  return router;
};
