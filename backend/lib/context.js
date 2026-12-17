// Everything a request needs to reach server files for one MFF user: their
// server account (same name as the MFF user), the folders from Settings,
// and the settings themselves.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const identity = require('./identity');
const serverFiles = require('./serverFiles');
const { siteConfig } = require('./siteConfig');

async function userContext(api, user) {
  const settings = await store.getSettings(api.pool);
  const site = siteConfig(api, settings);
  const account = await identity.serverAccount(user);
  const extra = await store.getState(api.pool, user.id, 'extraRoots');
  const extraRoots = Array.isArray(extra) ? extra.filter(r => typeof r === 'string') : [];
  const roots = serverFiles.rootsFor(account, site, extraRoots);
  return { user, account, settings, site, extraRoots, roots };
}

// CCP4 monomer library (ligand restraints) given to the viewer: the
// MONOMER_LIBRARY setting. Returns its real path, or null when not
// configured or not a monomer library (the viewer then uses the monomers
// bundled with Moorhen).
function monomerLibrary(site) {
  const c = site && site.monomerLibrary;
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
