#!/usr/bin/env node
// Shows the Moorhen versions pinned in this module against what npm offers
// now (dist-tags and the newest releases). Read-only; changes nothing.
// Usage: npm run moorhen:check
const fs = require('fs');
const path = require('path');
const https = require('https');

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const pinned = {
  stable: pkg.dependencies.moorhen,
  dev: (pkg.dependencies['moorhen-dev'] || '').replace(/^npm:moorhen@/, '')
};

https.get('https://registry.npmjs.org/moorhen', { headers: { Accept: 'application/json' } }, res => {
  let body = '';
  res.on('data', c => { body += c; });
  res.on('end', () => {
    const meta = JSON.parse(body);
    const times = meta.time || {};
    const recent = Object.keys(times)
      .filter(v => v !== 'created' && v !== 'modified')
      .sort((a, b) => times[a].localeCompare(times[b]))
      .slice(-8);
    console.log(`Pinned: Stable ${pinned.stable}, Dev ${pinned.dev}`);
    console.log('npm dist-tags:', JSON.stringify(meta['dist-tags']));
    console.log('Newest versions on npm (oldest first):');
    for (const v of recent) {
      const d = new Date(times[v]);
      const day = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
      console.log(`  ${v.padEnd(22)} ${day}`);
    }
  });
}).on('error', err => {
  console.error('Could not reach npm:', err.message);
  process.exit(1);
});
