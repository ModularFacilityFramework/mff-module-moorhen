// Routes on MFF's own address, signed in with core's access token.
// Pages (module.manifest.json): `view` = the Moorhen tab and the personal
// part of Settings; `admin` = the facility settings. Who has which page, and
// read or write, is set on core's Access page only (core v0.1.329 levels):
// changes use requirePage(key, { level: 'write' }); POST /open only looks, so
// it is a manifest readRoute.
const express = require('express');
const path = require('path');
const fs = require('fs');
const store = require('../lib/store');
const helper = require('../lib/helper');
const builds = require('../lib/moorhenBuilds');
const sessions = require('../lib/viewerSessions');
const projects = require('../lib/projects');
const { readBody } = require('../lib/readBody');
const openRequests = require('../lib/openRequests');
const { isoDate } = require('../lib/isoDate');
const { userContext, monomerLibrary } = require('../lib/context');
const { siteConfig, cleanPath, isFolder } = require('../lib/siteConfig');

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

const SESSION_SERNO = 'mff-session';
const MAX_SESSION_BYTES = 300 * 1024 * 1024;
// The JSON around the models: newlines and quotes are escaped.
const MAX_OPEN_BODY_BYTES = openRequests.MAX_BYTES + 30 * 1024 * 1024;
// Folders for everyone; with each user's own 10 this stays within what the
// file helper takes at once.
const MAX_SITE_FOLDERS = 20;
const MAX_PATH_CHARS = 1024;

// Core v0.1.329: hasPage(user, key, { level: 'write' }). An older core has
// no levels (the option is ignored), so having the page means write.
async function canWrite(api, user, pageKey) {
  if (typeof api.hasPage !== 'function') return true;
  return !!(await api.hasPage(user, pageKey, { level: 'write' }));
}

module.exports = function buildApiRouter(api, { viewerBase }) {
  const router = express.Router();
  const helpBase = viewerBase.replace(/\/viewer$/, '/help');
  const auth = api.authenticateToken;
  const view = api.requirePage('view');
  const admin = api.requirePage('admin');
  // Explicit write level on every change (an older core ignores the option).
  const viewWrite = api.requirePage('view', { level: 'write' });
  const adminWrite = api.requirePage('admin', { level: 'write' });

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
      const inst = helper.installed(ctx.site.helperPath);
      let serverFilesState = { ok: false, reason: ctx.account.ok ? inst.reason : ctx.account.reason };
      if (ctx.account.ok && inst.ok) {
        try {
          const ping = await helper.call(ctx.site.helperPath, ctx.account.name, { op: 'ping' });
          serverFilesState = ping.uid === ctx.account.uid ? { ok: true } : { ok: false, reason: 'The file helper answered as another account.' };
        } catch (err) {
          serverFilesState = { ok: false, reason: err.message };
        }
      }
      res.json({
        channels: builds.publicList(),
        defaultChannel: ctx.settings.defaultChannel,
        account: ctx.account.ok ? ctx.account.name : null,
        serverFiles: serverFilesState,
        siteFolders: ctx.site.roots.map(r => (r === '~' ? 'your home' : r)),
        myFolders: ctx.extraRoots,
        // "view as": the saves below refuse it, so the page shows read-only
        readOnly: !!req.user.viewAs,
        projectsAvailable: projects.available(api),
        help: docsSnapshot() ? { path: `${helpBase}/index.html`, ...docsSnapshot() } : null
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Opens a viewer in a project: answers with a one-use link (same address)
  // that signs the viewer frame in with its own cookie.
  router.post('/open', auth, view, async (req, res) => {
    try {
      if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Moorhen cannot be opened while viewing as someone else.' });
      const body = req.body || {};
      const channel = builds.get(body.channel) ? body.channel : null;
      if (!channel) return res.status(400).json({ error: 'bad_channel', message: 'Unknown or missing Moorhen build.' });
      const projectId = Number(body.projectId);
      const access = await projects.access(api, req.user, projectId);
      if (!access.canRead) return res.status(403).json({ error: 'no_project', message: 'You cannot open this project.' });
      const dbSessionId = await store.recordSession(api.pool, { userId: req.user.id, projectId, channel });
      // Look-only users (core's Access page) get a window that saves nothing;
      // the write routes are guarded by requirePage as well.
      const readOnly = !(await canWrite(api, req.user, 'view'));
      // Models waiting from another module (see /open-files), if they are
      // this user's and for this project.
      const waiting = openRequests.get(body.openId, req.user.id);
      const openId = waiting && (!waiting.projectId || waiting.projectId === projectId) ? body.openId : null;
      const ticket = sessions.createTicket({
        userId: req.user.id, channel, projectId, dbSessionId, readOnly, openId
      });
      res.json({ url: `${viewerBase}/open?ticket=${encodeURIComponent(ticket)}` });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Another module's "open in Moorhen" button: its page sends the model
  // contents as an octet-stream JSON body { projectId?, files: [{ name, data }] }
  // and then goes to /moorhen?open=<id>. Changes nothing stored, so it is a
  // manifest readRoute (look-only users may open).
  router.post('/open-files', auth, view, async (req, res) => {
    try {
      if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Moorhen cannot be opened while viewing as someone else.' });
      const body = JSON.parse((await readBody(req, MAX_OPEN_BODY_BYTES)).toString('utf8'));
      const projectId = Number((body && body.projectId) || 0);
      if (projectId) {
        const access = await projects.access(api, req.user, projectId);
        if (!access.canRead) return res.status(403).json({ error: 'no_project', message: 'You cannot open this project.' });
      }
      return res.json({ id: openRequests.add(req.user.id, projectId, body && body.files) });
    } catch (err) {
      if (err && err.tooLarge) return res.status(413).json({ error: 'too_large', message: 'The models are larger than 200 MB together. Open fewer at once.' });
      if (err && err.refused) return res.status(err.status).json({ error: 'refused', message: err.message });
      if (err instanceof SyntaxError) return res.status(400).json({ error: 'invalid', message: 'Invalid request.' });
      return sendError(res, err);
    }
  });

  // What the Moorhen tab needs to know about waiting models: their project.
  router.get('/open-files/:id', auth, view, (req, res) => {
    const r = openRequests.get(req.params.id, req.user.id);
    if (!r) return res.status(404).json({ error: 'gone', message: 'Those models are no longer waiting to be opened. Use the button again.' });
    return res.json({ projectId: r.projectId, names: r.files.map(f => f.name) });
  });

  // The Moorhen session kept in the project (viewer/boot.js): sent by the MFF
  // page when Moorhen loses focus, as an octet-stream JSON body (core's 1 MB
  // JSON parser leaves it alone). Stored as the user's Moorhen backup with a
  // fixed serial number for that project, replacing the previous one; the
  // next Moorhen window in that project restores it.
  router.put('/session', auth, viewWrite, async (req, res) => {
    if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Read-only while viewing as someone else.' });
    try {
      const projectId = Number(req.query.projectId);
      if (!Number.isInteger(projectId) || projectId <= 0) return res.status(400).json({ error: 'invalid', message: 'Missing project.' });
      const access = await projects.access(api, req.user, projectId);
      if (!access.canRead) return res.status(403).json({ error: 'no_project', message: 'You cannot open this project.' });
      const body = JSON.parse((await readBody(req, MAX_SESSION_BYTES)).toString('utf8'));
      const names = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string').map(x => x.slice(0, 512)).slice(0, 1000) : []);
      if (!body || typeof body.data !== 'string' || !body.data) return res.status(400).json({ error: 'invalid', message: 'Invalid session.' });
      const meta = {
        type: 'manual',
        serNo: SESSION_SERNO,
        label: 'Kept by MFF when you left Moorhen',
        dateTime: String(Date.now()),
        molNames: names(body.molNames),
        mapNames: names(body.mapNames),
        mtzNames: names(body.mtzNames)
      };
      await store.saveBackup(api.pool, req.user.id, projectId, SESSION_SERNO, meta, body.data);
      return res.json({ ok: true });
    } catch (err) {
      if (err && err.tooLarge) return res.status(413).json({ error: 'too_large', message: 'The Moorhen session is larger than 300 MB.' });
      if (err && err.quota) return res.status(413).json({ error: 'quota', message: err.message });
      if (err instanceof SyntaxError) return res.status(400).json({ error: 'invalid', message: 'Invalid session.' });
      return sendError(res, err);
    }
  });

  // The user's own extra folders (on top of the site's), opened as the user.
  router.put('/my/folders', auth, viewWrite, async (req, res) => {
    try {
      if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Read-only while viewing as someone else.' });
      const raw = Array.isArray((req.body || {}).folders) ? req.body.folders : [];
      if (raw.length > 10) return res.status(400).json({ error: 'too_many', message: 'At most 10 folders.' });
      const folders = [];
      for (const item of raw) {
        const p = String(item || '').trim();
        if (!p) continue;
        if (!cleanPath(p)) return res.status(400).json({ error: 'bad_folder', message: `Not allowed: ${p}. Give an absolute folder (not /, without hidden or . / .. parts).` });
        if (!folders.includes(p)) folders.push(p);
      }
      await store.setState(api.pool, req.user.id, 'extraRoots', folders);
      res.json({ folders });
    } catch (err) {
      sendError(res, err);
    }
  });

  // The user's own Moorhen work in projects they can no longer open (deleted,
  // or no longer shared with them). Listed, never removed; files untouched.
  router.get('/my/gone-projects', auth, view, async (req, res) => {
    try {
      const work = await store.myWorkByProject(api.pool, req.user.id);
      const ids = new Set([...work.saves, ...work.sessions, ...work.backups].map(r => Number(r.project_id)).filter(n => n > 0));
      const gone = new Set();
      if (projects.available(api)) {
        for (const id of ids) {
          const a = await projects.access(api, req.user, id);
          if (!a.canRead) gone.add(id);
        }
      }
      const rows = [];
      work.saves.filter(r => gone.has(Number(r.project_id))).forEach(r => rows.push({
        key: `model-${r.id}`, projectId: Number(r.project_id), kind: 'saved model', detail: r.file_path, size: Number(r.size_bytes), date: isoDate(r.created_at)
      }));
      work.sessions.filter(r => gone.has(Number(r.project_id))).forEach(r => rows.push({
        key: `sessions-${r.project_id}`, projectId: Number(r.project_id), kind: 'sessions', detail: `${Number(r.n)} Moorhen session(s)`, size: null, date: isoDate(r.last)
      }));
      work.backups.filter(r => gone.has(Number(r.project_id))).forEach(r => rows.push({
        key: `backups-${r.project_id}`, projectId: Number(r.project_id), kind: 'Moorhen backups', detail: `${Number(r.n)} backup(s) kept on the server`, size: Number(r.bytes || 0), date: isoDate(r.last)
      }));
      res.json({ projectsAvailable: projects.available(api), rows });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ---- administrators ----

  // What the Setup part of the Settings tab shows. The two folder settings are
  // the ones in force: saved here, else core's .env.
  async function adminSettings() {
    const settings = await store.getSettings(api.pool);
    const site = siteConfig(api, settings);
    const inst = helper.installed(site.helperPath);
    const library = monomerLibrary(site);
    return {
      defaultChannel: settings.defaultChannel,
      channels: builds.publicList(),
      folders: { roots: site.roots, monomerLibrary: site.monomerLibrary || '' },
      site: {
        HELPER_PATH: { set: site.set.HELPER_PATH, ok: inst.ok, note: inst.ok ? 'installed' : inst.reason },
        ROOTS: { set: site.set.ROOTS, ok: site.roots.length > 0, note: site.roots.length ? site.roots.join(', ') : 'not configured: users have only their own extra folders' },
        MONOMER_LIBRARY: { set: site.set.MONOMER_LIBRARY, ok: !!library, note: library ? 'found' : 'not configured or not a monomer library: Moorhen uses its bundled monomers' }
      }
    };
  }

  router.get('/admin/settings', auth, admin, async (req, res) => {
    try {
      res.json(await adminSettings());
    } catch (err) {
      sendError(res, err);
    }
  });

  // Saves what is sent: defaultChannel, roots (list), monomerLibrary (text).
  router.put('/admin/settings', auth, adminWrite, async (req, res) => {
    if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Read-only while viewing as someone else.' });
    try {
      const body = req.body || {};
      const change = {};
      if (body.defaultChannel !== undefined) {
        if (body.defaultChannel !== 'stable' && body.defaultChannel !== 'dev') {
          return res.status(400).json({ error: 'bad_channel', message: 'Default build must be Stable or Dev.' });
        }
        change.defaultChannel = body.defaultChannel;
      }
      if (body.roots !== undefined) {
        const folders = Array.isArray(body.roots) ? [...new Set(body.roots.map(r => String(r || '').trim()).filter(Boolean))] : null;
        if (!folders) return res.status(400).json({ error: 'invalid', message: 'Invalid folders.' });
        if (folders.length > MAX_SITE_FOLDERS) return res.status(400).json({ error: 'too_many', message: `At most ${MAX_SITE_FOLDERS} folders.` });
        const bad = folders.find(f => f.length > MAX_PATH_CHARS || !isFolder(f));
        if (bad) return res.status(400).json({ error: 'bad_folder', message: `Not allowed: ${bad}. Give ~ or an absolute folder (not /, without hidden or . / .. parts).` });
        change.roots = folders;
      }
      if (body.monomerLibrary !== undefined) {
        const library = String(body.monomerLibrary || '').trim();
        if (library && (library.length > MAX_PATH_CHARS || !cleanPath(library))) {
          return res.status(400).json({ error: 'bad_folder', message: `Not allowed: ${library}. Give an absolute folder (not /, without hidden or . / .. parts).` });
        }
        change.monomerLibrary = library;
      }
      await store.saveSettings(api.pool, change, req.user.id);
      return res.json(await adminSettings());
    } catch (err) {
      return sendError(res, err);
    }
  });

  return router;
};

module.exports.sendError = sendError;
