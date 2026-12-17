// Site wiring, from core's one .env (MODULE_MOORHEN_* keys, read with
// coreApi.getModuleConfig(); see .env.example). ROOTS and MONOMER_LIBRARY
// can also be saved on the module's Setup page (Settings tab, page `admin`):
// the .env value counts only until one is saved there. Nothing site-specific
// is written in this public code: without a value the feature is off and the
// app says "not configured", never a guessed default.
//   HELPER_PATH      absolute path of the root-installed file helper
//   ROOTS            comma-separated folders everyone may open from; "~" = each user's own home
//   MONOMER_LIBRARY  CCP4 monomer library folder (ligand restraints)
const path = require('path');

const HOME = '~';

function cleanPath(p) {
  if (typeof p !== 'string') return null;
  const v = p.trim();
  if (!v || !path.isAbsolute(v) || v === '/' || v.split('/').some(s => s === '.' || s === '..' || s.startsWith('.'))) return null;
  return v;
}

const isFolder = r => r === HOME || !!cleanPath(r);

// `saved` is store.getSettings(): roots and monomerLibrary are null while
// nothing is saved on the Setup page. A saved empty value means "none".
function siteConfig(api, saved) {
  const c = typeof api.getModuleConfig === 'function' ? (api.getModuleConfig() || {}) : {};
  const roots = saved && Array.isArray(saved.roots) ? saved.roots
    : String(c.ROOTS || '').split(',').map(s => s.trim()).filter(Boolean);
  const library = saved && typeof saved.monomerLibrary === 'string' ? saved.monomerLibrary
    : String(c.MONOMER_LIBRARY || '').trim();
  return {
    helperPath: cleanPath(c.HELPER_PATH),
    roots: [...new Set(roots.filter(isFolder))],
    monomerLibrary: cleanPath(library),
    set: {
      HELPER_PATH: !!String(c.HELPER_PATH || '').trim(),
      ROOTS: roots.length > 0,
      MONOMER_LIBRARY: !!library
    }
  };
}

module.exports = { siteConfig, cleanPath, isFolder, HOME };
