// Routes on MFF's own address, signed in with core's access token.
// Pages (module.manifest.json): `view` opens Moorhen and browses server
// files; `admin` changes settings and links MFF users to Unix accounts.
const express = require('express');
const path = require('path');
const fs = require('fs');
const store = require('../lib/store');
const unix = require('../lib/unixAccess');
const serverFiles = require('../lib/serverFiles');
const builds = require('../lib/moorhenBuilds');
const sessions = require('../lib/viewerSessions');
const { userContext, monomerLibrary, rootsForClient } = require('../lib/context');

function sendError(res, err) {
  if (err instanceof serverFiles.FileError) {
    return res.status(err.status).json({ error: err.code, message: err.message });
  }
  console.error('[moorhen]', err);
  return res.status(500).json({ error: 'server_error', message: 'Something went wrong on the server.' });
}

module.exports = function buildApiRouter(api, { viewerBase }) {
  const router = express.Router();
  const auth = api.authenticateToken;
  const view = api.requirePage('view');
  const admin = api.requirePage('admin');
  const appsOriginOn = () => typeof api.appsOrigin === 'string' && api.appsOrigin.length > 0;

  router.get('/status', auth, view, async (req, res) => {
    try {
      const ctx = await userContext(api, req.user);
      res.json({
        appsOrigin: appsOriginOn(),
        channels: builds.publicList(),
        defaultChannel: ctx.settings.defaultChannel,
        unixName: ctx.unixName,
        unixAccountFound: !!ctx.account,
        home: ctx.account ? ctx.account.home : null,
        roots: rootsForClient(ctx.roots)
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get('/browse', auth, view, async (req, res) => {
    try {
      const ctx = await userContext(api, req.user);
      const listing = await serverFiles.list(ctx, String(req.query.root || ''), String(req.query.path || ''));
      res.json(listing);
    } catch (err) {
      sendError(res, err);
    }
  });

  // Opens a viewer: checks every chosen file now (as the user's Unix
  // account), then answers with a one-use link to the apps origin.
  router.post('/open', auth, view, async (req, res) => {
    try {
      if (req.user.viewAs) return res.status(403).json({ error: 'view_as', message: 'Moorhen cannot be opened while viewing as someone else.' });
      if (!appsOriginOn()) {
        return res.status(409).json({ error: 'apps_origin_off', message: 'Moorhen needs MFF\'s second address for applications (APPS_ORIGIN), which is not set up on this server.' });
      }
      const body = req.body || {};
      const channel = builds.get(body.channel) ? body.channel : null;
      if (!channel) return res.status(400).json({ error: 'bad_channel', message: 'Unknown or missing Moorhen build.' });
      const wanted = Array.isArray(body.files) ? body.files.slice(0, 50) : [];
      const ctx = await userContext(api, req.user);
      const files = [];
      for (const f of wanted) {
        const opened = await serverFiles.openForRead(ctx, String(f.root || ''), String(f.path || ''));
        files.push({ root: opened.root.key, rel: opened.rel, name: opened.name });
      }
      const ticket = sessions.createTicket({ userId: req.user.id, unixName: ctx.unixName, channel, files });
      res.json({ url: `${api.appsOrigin}${viewerBase}/open?ticket=${encodeURIComponent(ticket)}` });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get('/saves', auth, view, async (req, res) => {
    try {
      const rows = await store.listSaves(api.pool, req.user.id);
      res.json(rows.map(r => ({
        id: r.id,
        root: r.root_key,
        path: r.file_path,
        name: path.basename(r.file_path),
        size: Number(r.size_bytes),
        channel: r.channel,
        createdAt: r.created_at
      })));
    } catch (err) {
      sendError(res, err);
    }
  });

  // ---- administrators ----

  router.get('/admin/settings', auth, admin, async (req, res) => {
    try {
      const settings = await store.getSettings(api.pool);
      res.json({
        ...settings,
        channels: builds.publicList(),
        appsOrigin: appsOriginOn() ? api.appsOrigin : null,
        monomerLibraryFound: !!monomerLibrary(settings),
        monomerLibraryDefault: store.DEFAULT_MONOMERS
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
      const raw = Array.isArray(body.extraRoots) ? body.extraRoots : [];
      if (raw.length > 20) return res.status(400).json({ error: 'too_many', message: 'At most 20 folders.' });
      const extraRoots = [];
      for (const item of raw) {
        const p = String(item || '').trim();
        if (!p) continue;
        if (!path.isAbsolute(p) || p.split('/').some(s => s === '..' || s === '.' || s.startsWith('.')) || p === '/') {
          return res.status(400).json({ error: 'bad_folder', message: `Not allowed: ${p}. Give an absolute folder path, not /, without hidden or . / .. parts.` });
        }
        let st;
        try {
          st = fs.statSync(p);
        } catch (_) {
          return res.status(400).json({ error: 'bad_folder', message: `Folder not found: ${p}` });
        }
        if (!st.isDirectory()) return res.status(400).json({ error: 'bad_folder', message: `Not a folder: ${p}` });
        if (!extraRoots.includes(p)) extraRoots.push(p);
      }
      const monomerLibraryPath = String(body.monomerLibrary || '').trim();
      if (monomerLibraryPath && (!path.isAbsolute(monomerLibraryPath) || !monomerLibrary({ monomerLibrary: monomerLibraryPath }))) {
        return res.status(400).json({ error: 'bad_monomers', message: `Not a CCP4 monomer library folder (it needs the one-letter subfolders a/, b/, ...): ${monomerLibraryPath}` });
      }
      await store.saveSettings(api.pool, { defaultChannel, extraRoots, monomerLibrary: monomerLibraryPath }, req.user.id);
      const saved = await store.getSettings(api.pool);
      res.json({ ...saved, monomerLibraryFound: !!monomerLibrary(saved) });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get('/admin/accounts', auth, admin, async (req, res) => {
    try {
      const [users, links] = await Promise.all([api.listUsers(), store.listLinks(api.pool)]);
      const byUser = new Map(links.map(l => [Number(l.user_id), l]));
      const rows = [];
      for (const u of users) {
        const link = byUser.get(Number(u.id));
        const found = link ? !!(await unix.lookupAccount(link.unix_name)) : false;
        rows.push({
          userId: u.id,
          username: u.username,
          name: [u.first_name, u.last_name].filter(Boolean).join(' '),
          status: u.status,
          unixName: link ? link.unix_name : null,
          unixAccountFound: found,
          linkedBy: link ? link.linked_by : null,
          linkedAt: link ? link.linked_at : null
        });
      }
      res.json(rows);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.put('/admin/accounts/:userId', auth, admin, async (req, res) => {
    try {
      const userId = Number(req.params.userId);
      const unixName = String((req.body || {}).unixName || '').trim();
      const users = await api.listUsers();
      if (!users.some(u => Number(u.id) === userId)) return res.status(404).json({ error: 'no_user', message: 'No such MFF user.' });
      unix.clearAccountCache();
      const account = await unix.lookupAccount(unixName);
      if (!account) {
        return res.status(400).json({ error: 'no_unix_account', message: `No usable Unix account "${unixName}" on this server (system accounts and root are refused).` });
      }
      await store.setLink(api.pool, userId, unixName, req.user.id);
      sessions.endUser(userId);
      res.json({ userId, unixName, home: account.home });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.delete('/admin/accounts/:userId', auth, admin, async (req, res) => {
    try {
      const userId = Number(req.params.userId);
      await store.removeLink(api.pool, userId);
      sessions.endUser(userId);
      res.json({ userId, unixName: null });
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
};

module.exports.sendError = sendError;
