// Everything a request needs to reach server files for one MFF user: their
// linked Unix account (read fresh from the database on every request, so an
// unlink applies at once), the folders they may browse, and the settings.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const unix = require('./unixAccess');
const serverFiles = require('./serverFiles');

async function userContext(api, user) {
  const settings = await store.getSettings(api.pool);
  const unixName = await store.getUnixName(api.pool, user.id);
  const account = unixName ? await unix.lookupAccount(unixName) : null;
  let workspace = null;
  if (typeof api.getUserWorkspacePath === 'function') {
    workspace = await api.getUserWorkspacePath(user);
  }
  const roots = await serverFiles.rootsFor({ account, extraRoots: settings.extraRoots, workspace });
  return { user, unixName, account, settings, roots };
}

// CCP4 monomer library (ligand restraints) given to the viewer: the folder
// set on the Settings tab (default: CLIBD_MON, else CCP4 9's folder on
// <server>). Returns its real path, or null when it is not a monomer library
// (the viewer then uses the monomers bundled with Moorhen).
function monomerLibrary(settings) {
  const c = settings && settings.monomerLibrary;
  if (!c || !path.isAbsolute(c)) return null;
  try {
    const real = fs.realpathSync(c);
    if (fs.statSync(path.join(real, 'a')).isDirectory()) return real;
  } catch (_) {
    // not usable
  }
  return null;
}

function rootsForClient(roots) {
  return roots.map(r => ({ key: r.key, label: r.label, unix: r.unix }));
}

module.exports = { userContext, monomerLibrary, rootsForClient };
