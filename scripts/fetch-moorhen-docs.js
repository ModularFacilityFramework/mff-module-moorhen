#!/usr/bin/env node
// Takes a snapshot of Moorhen's documentation site (https://moorhen.org/docs/:
// User Guide, Developer Guide, API reference) into moorhen-docs/site/, and
// records where and when in moorhen-docs/SNAPSHOT.json. The module serves the
// snapshot read-only (Help); nothing is fetched from moorhen.org at run time.
//
// Usage (from the repo root): npm run moorhen:docs [-- <output folder>]
// Then check the result, commit moorhen-docs/, and Update the module in MFF.
const fs = require('fs');
const path = require('path');

const START = 'https://moorhen.org/docs/';
const ROOT = new URL(START);
const OUT = path.resolve(process.argv[2] || path.join(__dirname, '..', 'moorhen-docs'));
const SITE = path.join(OUT, 'site');
const MAX_FILES = 5000;
const MAX_BYTES = 200 * 1024 * 1024;

function localPath(u) {
  let rel = decodeURIComponent(u.pathname.slice(ROOT.pathname.length));
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const parts = rel.split('/').filter(Boolean);
  if (parts.some(p => p === '..' || p === '.' || p.startsWith('.'))) return null;
  return path.join(SITE, ...parts);
}

function inScope(u) {
  return u.origin === ROOT.origin && u.pathname.startsWith(ROOT.pathname);
}

function linksIn(text, base, isCss) {
  const found = [];
  const res = isCss
    ? [/url\(\s*['"]?([^'")]+)['"]?\s*\)/g, /@import\s+['"]([^'"]+)['"]/g]
    : [/\s(?:href|src)\s*=\s*"([^"]+)"/gi, /\s(?:href|src)\s*=\s*'([^']+)'/gi, /url\(\s*['"]?([^'")]+)['"]?\s*\)/g];
  for (const re of res) {
    let m;
    while ((m = re.exec(text)) !== null) {
      const raw = m[1].trim();
      if (!raw || raw.startsWith('#') || /^(mailto|javascript|data):/i.test(raw)) continue;
      try {
        const u = new URL(raw, base);
        u.hash = '';
        u.search = '';
        found.push(u);
      } catch (_) {
        // not a URL
      }
    }
  }
  return found;
}

(async () => {
  fs.rmSync(SITE, { recursive: true, force: true });
  fs.mkdirSync(SITE, { recursive: true });
  const queue = [new URL(START)];
  const seen = new Set([queue[0].href]);
  let files = 0;
  let bytes = 0;
  const failed = [];
  const external = new Set();
  while (queue.length) {
    const u = queue.shift();
    const dest = localPath(u);
    if (!dest) continue;
    let res;
    try {
      res = await fetch(u.href, { redirect: 'follow' });
    } catch (err) {
      failed.push(`${u.href} (${err.message})`);
      continue;
    }
    if (!res.ok) {
      failed.push(`${u.href} (${res.status})`);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    files += 1;
    bytes += buf.length;
    if (files > MAX_FILES || bytes > MAX_BYTES) throw new Error('Docs larger than expected: stopped');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    const type = res.headers.get('content-type') || '';
    const isHtml = type.includes('html') || dest.endsWith('.html');
    const isCss = type.includes('css') || dest.endsWith('.css');
    if (isHtml) {
      // Images a page takes from another site are copied too (into _external/)
      // and the page points at the copy, so nothing is loaded from elsewhere.
      let html = buf.toString('utf8');
      let changed = false;
      const imgRe = /(<img\b[^>]*?\ssrc\s*=\s*")(https?:\/\/[^"]+)(")/gi;
      const jobs = [];
      html.replace(imgRe, (all, a, src) => { jobs.push(src); return all; });
      for (const src of [...new Set(jobs)]) {
        try {
          const ext = new URL(src);
          const parts = [ext.hostname, ...decodeURIComponent(ext.pathname).split('/').filter(Boolean)];
          if (parts.some(p => p === '..' || p.startsWith('.'))) continue;
          const target = path.join(SITE, '_external', ...parts);
          if (!fs.existsSync(target)) {
            const r = await fetch(src);
            if (!r.ok) { failed.push(`${src} (${r.status})`); continue; }
            const b = Buffer.from(await r.arrayBuffer());
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, b);
            files += 1;
            bytes += b.length;
          }
          const rel = path.relative(path.dirname(dest), target).split(path.sep).join('/');
          html = html.split(`"${src}"`).join(`"${rel}"`);
          changed = true;
        } catch (_) {
          failed.push(`${src} (not copied)`);
        }
      }
      // Nothing opens a new tab or window (user's rule, 08/12/2026): links
      // open in the same tab.
      const noTargets = html.replace(/\s+target\s*=\s*"_(blank|new)"/gi, '');
      if (noTargets !== html) { html = noTargets; changed = true; }
      if (changed) fs.writeFileSync(dest, html);
    }
    if (isHtml || isCss) {
      for (const link of linksIn(buf.toString('utf8'), u, isCss)) {
        if (!inScope(link)) {
          if (/^https?:$/.test(link.protocol)) external.add(link.origin);
          continue;
        }
        if (!seen.has(link.href)) {
          seen.add(link.href);
          queue.push(link);
        }
      }
    }
  }
  const snapshot = {
    source: START,
    fetchedAt: new Date().toISOString(),
    files,
    bytes,
    failed,
    externalSitesLinked: [...external].sort(),
    licence: 'Not confirmed: Moorhen itself is BSD-3-Clause; the licence of its documentation site was not found stated.'
  };
  fs.writeFileSync(path.join(OUT, 'SNAPSHOT.json'), `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`Saved ${files} files (${(bytes / 1024 / 1024).toFixed(1)} MB) to ${SITE}`);
  if (failed.length) console.log(`Not found (${failed.length}):\n  ${failed.slice(0, 20).join('\n  ')}`);
})().catch(err => {
  console.error(err.message);
  process.exit(1);
});
