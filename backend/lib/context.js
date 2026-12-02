// Everything a request needs to reach server files for one MFF user: their
// server account (same name as the MFF user), the folders from Settings,
// and the settings themselves.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const identity = require('./identity');
const serverFiles = require('./serverFiles');

async function userContext(api, user) {
  const settings = await store.getSettings(api.pool);
  const account = await identity.serverAccount(user);
  const roots = serverFiles.rootsFor(account, settings);
  return { user, account, settings, roots };
}

// CCP4 monomer library (ligand restraints) given to the viewer: the folder
// set in Settings (default: CLIBD_MON, else CCP4 9's folder on <server>).
// Returns its real path, or null when it is not a monomer library (the
// viewer then uses the monomers bundled with Moorhen).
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
  return roots.map(r => ({ key: r.key, label: r.label }));
}

module.exports = { userContext, monomerLibrary, rootsForClient };
