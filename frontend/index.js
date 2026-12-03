// Module entry point. mff-core's auto-loader (App_frontend/src/core/moduleLoader.js)
// finds this file and calls register(coreApi) once at app startup - see
// docs/MFF-Core_module-core-api.md. This file is the ONLY place this module's
// frontend talks to core.
//
// Moorhen is registered BOTH ways, as the template did and as installed
// production has it: a tab on the MFF Dashboard and its own page in the left
// sidebar. Do not remove either without the user's OK (user's order,
// 02/12/2026: removing the Dashboard tab in v0.1.3 was not authorised).
//
// Core v0.1.275 layout: `icon` for the left menu, `viewer: true` (no
// padding around the page, Focus mode on) and `focus: true` (the Focus
// button). An older core ignores all three.
import Dashboard from './components/Dashboard';
import manifest from '../module.manifest.json';

const ICON = 'Mh';

export function register(coreApi) {
  coreApi.registerDashboardTab(manifest.id, {
    key: manifest.id,
    label: manifest.label,
    icon: ICON,
    viewer: true,
    focus: true,
    component: () => <Dashboard coreApi={coreApi} />,
    position: 11 // not read by core today (tabs are alphabetical); kept as the template had it
  });

  coreApi.registerMenuPage(manifest.id, {
    key: manifest.id,
    label: manifest.label,
    path: `/${manifest.id}`,
    icon: ICON,
    viewer: true,
    focus: true,
    component: () => <Dashboard coreApi={coreApi} />
  });
}
