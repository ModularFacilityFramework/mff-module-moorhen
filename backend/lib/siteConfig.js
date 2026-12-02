// Site wiring, from core's one .env (MODULE_MOORHEN_* keys, read with
// coreApi.getModuleConfig(); see .env.example). Nothing site-specific is
// written in this public code: without a value the feature is off and the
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

function siteConfig(api) {
  const c = typeof api.getModuleConfig === 'function' ? (api.getModuleConfig() || {}) : {};
  const roots = String(c.ROOTS || '').split(',').map(s => s.trim()).filter(Boolean)
    .filter(r => r === HOME || cleanPath(r));
  return {
    helperPath: cleanPath(c.HELPER_PATH),
    roots: [...new Set(roots)],
    monomerLibrary: cleanPath(c.MONOMER_LIBRARY),
    set: {
      HELPER_PATH: !!String(c.HELPER_PATH || '').trim(),
      ROOTS: !!String(c.ROOTS || '').trim(),
      MONOMER_LIBRARY: !!String(c.MONOMER_LIBRARY || '').trim()
    }
  };
}

module.exports = { siteConfig, cleanPath, HOME };
