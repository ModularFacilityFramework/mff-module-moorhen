// The two Moorhen builds this module serves, both installed from npm by
// core's `npm ci` (exact versions and integrity hashes in package-lock.json),
// never fetched from moorhen.org at run time:
//   stable: npm package `moorhen` (the release moorhen.org serves);
//   dev:    npm alias `moorhen-dev` = Moorhen's newest pre-release on npm.
// To move either one: `npm install moorhen@<v>` / `npm install moorhen-dev@npm:moorhen@<v>`,
// commit package.json + package-lock.json, then Update the module in MFF.
const fs = require('fs');
const path = require('path');

const CHANNELS = [
  { key: 'stable', label: 'Stable', pkg: 'moorhen' },
  { key: 'dev', label: 'Dev', pkg: 'moorhen-dev' }
];

function locate(pkg) {
  try {
    const entry = require.resolve(`${pkg}/web-component`);
    const dir = path.dirname(entry);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const assets = path.join(dir, 'public', 'MoorhenAssets');
    if (!fs.existsSync(assets)) return null;
    return { dir, entry, assets, version: String(meta.version) };
  } catch (_) {
    return null;
  }
}

let cache = null;
function builds() {
  if (!cache) {
    cache = CHANNELS.map(c => ({ ...c, ...(locate(c.pkg) || { missing: true }) }));
  }
  return cache;
}

function get(key) {
  return builds().find(b => b.key === key && !b.missing) || null;
}

function publicList() {
  return builds().map(b => ({ key: b.key, label: b.label, version: b.version || null, installed: !b.missing }));
}

module.exports = { builds, get, publicList, CHANNEL_KEYS: CHANNELS.map(c => c.key) };
