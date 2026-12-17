// Module entry point. mff-core's auto-loader requires this file and calls
// register(coreApi) once at startup - see docs/MFF-Core_module-core-api.md.
// This file is the ONLY place this module talks to core.
//
// Two sets of routes:
//   - routes/apiRoutes.js: on MFF's own address, signed in with core's token
//     (status, server-folder browsing, opening a viewer, admin settings);
//   - routes/viewerRoutes.js: the Moorhen viewer itself, on core's apps
//     origin only (manifest identifiedRoutes "/viewer", origin "apps").
const express = require('express');
const manifest = require('../module.manifest.json');
const { createPool } = require('./config/database');
const buildApiRouter = require('./routes/apiRoutes');
const buildViewerRouter = require('./routes/viewerRoutes');

module.exports = function register(coreApi) {
  // This module's own pool replaces core's, built from the credentials core
  // holds for this module (see ./config/database.js).
  const moduleApi = { ...coreApi, pool: createPool(coreApi.getModuleConfig()) };
  const apiBase = coreApi.apiBasePath || (coreApi.config && coreApi.config.apiBasePath) || '/mff-api';
  const viewerBase = `${apiBase}${manifest.mountPath}/viewer`;
  const router = express.Router();
  router.use(buildViewerRouter(moduleApi, { viewerBase, moduleVersion: manifest.version }));
  router.use(buildApiRouter(moduleApi, { viewerBase }));
  // Moorhen's part of core's daily report; a fault here never stops the module.
  if (typeof coreApi.registerDailyReport === 'function') {
    try {
      coreApi.registerDailyReport(require('./dailyReport')(moduleApi), { area: 'data' });
    } catch (err) {
      console.warn('[moorhen] daily report not registered:', err.message);
    }
  }
  return {
    router,
    moduleId: manifest.id,
    label: manifest.label,
    version: manifest.version
  };
};
