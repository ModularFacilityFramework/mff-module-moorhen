// The Moorhen viewer, served only on core's apps origin (manifest
// identifiedRoutes: { path: "/viewer", origin: "apps" }). Signed in by this
// module's own cookie (see ../lib/viewerSessions.js); core runs `identify`
// below on every request, then its module and page checks.
//
// Every response carries the cross-origin isolation headers Moorhen needs
// for SharedArrayBuffer (its WebAssembly uses threads):
//   Cross-Origin-Opener-Policy: same-origin      (own tab)
//   Cross-Origin-Embedder-Policy: require-corp   (own tab)
//   Document-Isolation-Policy: isolate-and-require-corp (inside an MFF page,
//     browsers that support it, i.e. Chromium-based ones)
//   Cross-Origin-Resource-Policy: same-origin
// Everything the page loads comes from this same origin, so nothing needs CORS.
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('../lib/store');
const serverFiles = require('../lib/serverFiles');
const builds = require('../lib/moorhenBuilds');
const sessions = require('../lib/viewerSessions');
const { userContext, monomerLibrary, rootsForClient } = require('../lib/context');
const { sendError } = require('./apiRoutes');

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

function isolation(req, res, next) {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Document-Isolation-Policy', 'isolate-and-require-corp');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}

// Scripts only from this origin. Moorhen's bundled gemmi (embind) builds
// functions with `new Function`, hence 'unsafe-eval'. No other site is
// reached (MathJax falls back to the copy in MoorhenAssets).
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

function escapeJsonForHtml(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    if (Buffer.isBuffer(req.body)) return resolve(req.body);
    if (typeof req.body === 'string') return resolve(Buffer.from(req.body));
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('too_large'), { tooLarge: true }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

module.exports = function buildViewerRouter(api, { viewerBase, moduleVersion }) {
  const router = express.Router();
  router.use('/viewer', isolation);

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
      res.status(404).json({ error: 'no_session', message: 'This Moorhen window has ended. Open Moorhen again from MFF.' });
      return null;
    }
    return s;
  }

  // ---- open: the one-use ticket becomes this browser's viewer cookie ----
  router.get('/viewer/open', (req, res) => {
    const r = req.moorhenRedeemed;
    if (!r || r.login.userId !== Number(req.user.id)) return res.status(401).send('This link has expired. Open Moorhen again from MFF.');
    const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const maxAge = Math.floor(sessions.LOGIN_MS / 1000);
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(r.login.id)}; Path=${viewerBase}; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
    res.setHeader('Cache-Control', 'no-store');
    // Not an HTTP redirect: Firefox labels a redirected frame load from MFF's
    // address as cross-site, which core's check refuses. A page that moves on
    // by itself is a same-origin navigation in every browser.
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
      const lastFolder = await store.getState(api.pool, req.user.id, 'lastFolder');
      const cfg = {
        base: viewerBase,
        sid: s.id,
        channel: s.channel,
        channelLabel: build.label,
        version: build.version,
        assets: `${viewerBase}/assets/${build.key}/${build.version}`,
        monomers: monomerLibrary(ctx.settings) ? `${viewerBase}/monomers` : null,
        files: [...s.files].map(([id, f]) => ({ id, name: f.name })),
        unixName: ctx.unixName,
        unixAccountFound: !!ctx.account,
        roots: rootsForClient(ctx.roots),
        lastFolder,
        canSave: !req.user.viewAs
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
    let lib = null;
    try {
      lib = monomerLibrary(await store.getSettings(api.pool));
    } catch (_) {
      lib = null;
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

  // ---- server files, as the user's Unix account ----
  router.get('/viewer/s/:sid/browse', async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    try {
      const ctx = await userContext(api, req.user);
      const listing = await serverFiles.list(ctx, String(req.query.root || ''), String(req.query.path || ''));
      listing.entries.forEach(e => {
        e.modifiedText = api.dates ? api.dates.formatDateTime(e.modified) : '';
      });
      if (!req.user.viewAs) {
        await store.setState(api.pool, req.user.id, 'lastFolder', { root: listing.root, path: listing.path });
      }
      res.json(listing);
    } catch (err) {
      sendError(res, err);
    }
  });

  // Adds a server file to this viewer; the page then fetches it by id.
  router.post('/viewer/s/:sid/files', async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    try {
      const ctx = await userContext(api, req.user);
      const opened = await serverFiles.openForRead(ctx, String(req.query.root || ''), String(req.query.path || ''));
      const id = sessions.addFile(s, { root: opened.root.key, rel: opened.rel, name: opened.name });
      if (!id) return res.status(429).json({ error: 'too_many_files', message: 'Too many files in this Moorhen window.' });
      res.json({ id, name: opened.name });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get('/viewer/s/:sid/files/:fid/:name', async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    const f = s.files.get(req.params.fid);
    if (!f) return res.status(404).json({ error: 'no_file', message: 'Unknown file.' });
    try {
      // Checked again on every read: permissions may have changed since.
      const ctx = await userContext(api, req.user);
      const opened = await serverFiles.openForRead(ctx, f.root, f.rel);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Length', String(opened.size));
      res.type('application/octet-stream');
      const stream = fs.createReadStream(opened.real);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch (err) {
      sendError(res, err);
    }
  });

  // Saves a model as a NEW file (never replaces one). Body: the file text.
  router.post('/viewer/s/:sid/save', async (req, res) => {
    const s = currentSession(req, res);
    if (!s) return;
    if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Saving is off while viewing as someone else.' });
    try {
      const data = await readBody(req, MAX_SAVE_BYTES);
      if (data.length === 0) return res.status(400).json({ error: 'empty', message: 'Nothing to save.' });
      const ctx = await userContext(api, req.user);
      const saved = await serverFiles.saveNew(ctx, String(req.query.root || ''), String(req.query.path || ''), String(req.query.name || ''), data);
      await store.recordSave(api.pool, {
        userId: req.user.id,
        unixName: ctx.unixName,
        rootKey: String(req.query.root),
        filePath: saved.path,
        size: saved.size,
        channel: s.channel
      });
      res.json({ path: saved.path, rel: saved.rel, size: saved.size, id: crypto.randomUUID() });
    } catch (err) {
      if (err && err.tooLarge) return res.status(413).json({ error: 'too_large', message: 'The model is larger than 200 MB.' });
      sendError(res, err);
    }
  });

  return router;
};
