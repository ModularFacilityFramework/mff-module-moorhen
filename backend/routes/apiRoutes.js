// Routes on MFF's own address, signed in with core's access token.
// Pages (module.manifest.json): `view` = the Moorhen tab and the personal
// part of Settings; `admin` = the facility settings.
const express = require('express');
const path = require('path');
const fs = require('fs');
const store = require('../lib/store');
const helper = require('../lib/helper');
const builds = require('../lib/moorhenBuilds');
const sessions = require('../lib/viewerSessions');
const serverFiles = require('../lib/serverFiles');
const projects = require('../lib/projects');
const { userContext, monomerLibrary } = require('../lib/context');

function sendError(res, err) {
  if (err instanceof helper.HelperError) {
    return res.status(err.status).json({ error: err.code, message: err.message });
  }
  console.error('[moorhen]', err);
  return res.status(500).json({ error: 'server_error', message: 'Something went wrong on the server.' });
}

// Moorhen's documentation (snapshot of moorhen.org/docs in ../../moorhen-docs,
// made by scripts/fetch-moorhen-docs.js). Public (manifest publicRoutes
// GET /help/*): it holds no user data. Sent sandboxed, so its scripts run in
// an opaque origin and cannot reach anything MFF keeps in the browser.
const DOCS_DIR = path.join(__dirname, '..', '..', 'moorhen-docs');
const HELP_CSP = [
  'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox',
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ');

function docsSnapshot() {
  try {
    const snap = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'SNAPSHOT.json'), 'utf8'));
    return { fetchedAt: snap.fetchedAt, source: snap.source };
  } catch (_) {
    return null;
  }
}

const ORIGIN_RE = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

module.exports = function buildApiRouter(api, { viewerBase }) {
  const router = express.Router();
  const helpBase = viewerBase.replace(/\/viewer$/, '/help');
  const auth = api.authenticateToken;
  const view = api.requirePage('view');
  const admin = api.requirePage('admin');
  const appsOrigin = () => (typeof api.appsOrigin === 'string' && api.appsOrigin.length > 0 ? api.appsOrigin : null);

  router.use('/help', express.static(path.join(DOCS_DIR, 'site'), {
    dotfiles: 'deny',
    index: ['index.html'],
    fallthrough: false,
    setHeaders: res => {
      res.setHeader('Content-Security-Policy', HELP_CSP);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      // The sandboxed pages have an opaque origin, so their own images and
      // styles are cross-origin requests to them.
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
    }
  }));

  // What the Moorhen tab needs before opening a viewer. Also proves, as the
  // user, that the helper and the sudo rule work.
  router.get('/status', auth, view, async (req, res) => {
    try {
      const ctx = await userContext(api, req.user);
      const inst = helper.installed();
      let serverFilesState = { ok: false, reason: ctx.account.ok ? inst.reason : ctx.account.reason };
      if (ctx.account.ok && inst.ok) {
        try {
          const ping = await helper.call(ctx.account.name, { op: 'ping' });
          serverFilesState = ping.uid === ctx.account.uid ? { ok: true } : { ok: false, reason: 'The file helper answered as another account.' };
        } catch (err) {
          serverFilesState = { ok: false, reason: err.message };
        }
      }
      res.json({
        appsOrigin: appsOrigin(),
        channels: builds.publicList(),
        defaultChannel: ctx.settings.defaultChannel,
        account: ctx.account.ok ? ctx.account.name : null,
        serverFiles: serverFilesState,
        projectsAvailable: projects.available(api),
        help: docsSnapshot() ? { path: `${helpBase}/index.html`, ...docsSnapshot() } : null
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Opens a viewer in a project: answers with a one-use link to the apps origin.
  router.post('/open', auth, view, async (req, res) => {
    try {
      if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Moorhen cannot be opened while viewing as someone else.' });
      if (!appsOrigin()) {
        return res.status(409).json({ error: 'apps_origin_off', message: 'Moorhen needs MFF\'s second address for applications (APPS_ORIGIN), which is not set up on this server.' });
      }
      const body = req.body || {};
      const channel = builds.get(body.channel) ? body.channel : null;
      if (!channel) return res.status(400).json({ error: 'bad_channel', message: 'Unknown or missing Moorhen build.' });
      const projectId = Number(body.projectId);
      const access = await projects.access(api, req.user, projectId);
      if (!access.canRead) return res.status(403).json({ error: 'no_project', message: 'You cannot open this project.' });
      const origin = typeof req.headers.origin === 'string' && ORIGIN_RE.test(req.headers.origin) ? req.headers.origin : null;
      const helpUrl = origin && docsSnapshot() ? `${origin}${helpBase}/index.html` : null;
      const dbSessionId = await store.recordSession(api.pool, { userId: req.user.id, projectId, channel });
      await projects.sessionOpened(api, req.user, { projectId, sessionId: dbSessionId, channel });
      const ticket = sessions.createTicket({
        userId: req.user.id, channel, projectId, dbSessionId, helpUrl, parentOrigin: origin
      });
      res.json({ url: `${appsOrigin()}${viewerBase}/open?ticket=${encodeURIComponent(ticket)}` });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ---- administrators ----

  router.get('/admin/settings', auth, admin, async (req, res) => {
    try {
      const settings = await store.getSettings(api.pool);
      const inst = helper.installed();
      res.json({
        ...settings,
        defaultRoots: store.DEFAULT_ROOTS,
        channels: builds.publicList(),
        appsOrigin: appsOrigin(),
        monomerLibraryFound: !!monomerLibrary(settings),
        monomerLibraryDefault: store.DEFAULT_MONOMERS,
        helper: { path: helper.HELPER, installed: inst.ok, reason: inst.reason || null }
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.put('/admin/settings', auth, admin, async (req, res) => {
    try {
      const body = req.body || {};
      const defaultChannel = body.defaultChannel === 'dev' ? 'dev' : body.defaultChannel === 'stable' ? 'stable' : null;
      if (!defaultChannel) return res.status(400).json({ error: 'bad_channel', message: 'Default build must be Stable or Dev.' });
      const raw = Array.isArray(body.roots) ? body.roots : [];
      if (raw.length > 20) return res.status(400).json({ error: 'too_many', message: 'At most 20 folders.' });
      const roots = [];
      for (const item of raw) {
        const p = String(item || '').trim();
        if (!p) continue;
        if (p !== serverFiles.HOME && (!path.isAbsolute(p) || p === '/' || p.split('/').some(s => s === '..' || s === '.' || s.startsWith('.')))) {
          return res.status(400).json({ error: 'bad_folder', message: `Not allowed: ${p}. Use ~ for each user's home, or an absolute folder (not /, without hidden or . / .. parts).` });
        }
        if (!roots.includes(p)) roots.push(p);
      }
      const monomerLibraryPath = String(body.monomerLibrary || '').trim();
      if (monomerLibraryPath && (!path.isAbsolute(monomerLibraryPath) || !monomerLibrary({ monomerLibrary: monomerLibraryPath }))) {
        return res.status(400).json({ error: 'bad_monomers', message: `Not a CCP4 monomer library folder (it needs the one-letter subfolders a/, b/, ...): ${monomerLibraryPath}` });
      }
      await store.saveSettings(api.pool, { defaultChannel, roots, monomerLibrary: monomerLibraryPath }, req.user.id);
      const saved = await store.getSettings(api.pool);
      res.json({ ...saved, monomerLibraryFound: !!monomerLibrary(saved) });
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
};

module.exports.sendError = sendError;
