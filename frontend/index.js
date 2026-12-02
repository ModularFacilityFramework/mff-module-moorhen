// Module entry point. mff-core's auto-loader (App_frontend/src/core/moduleLoader.js)
// finds this file and calls register(coreApi) once at app startup - see
// docs/MFF-Core_module-core-api.md. This file is the ONLY place this module's
// frontend talks to core.
//
// Moorhen needs the whole content area, so the module is a menu page of its
// own (left sidebar), not a Dashboard tab. Only users granted the `view` page
// see it (open to everyone with module access by default).
import Dashboard from './components/Dashboard';
import manifest from '../module.manifest.json';

export function register(coreApi) {
  coreApi.registerMenuPage(manifest.id, {
    key: manifest.id,
    label: manifest.label,
    path: `/${manifest.id}`,
    pageKey: 'view',
    component: () => <Dashboard coreApi={coreApi} />
  });
}
