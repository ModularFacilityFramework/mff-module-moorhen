// Server folders in Moorhen, and the file operations on them. Every
// operation runs AS the signed-in user through the file helper (./helper.js),
// so the kernel decides what they may list, read and write.
//
// Folders ("roots"): the site's (MODULE_MOORHEN_ROOTS; "~" = the user's own
// home) plus the user's own extra folders (their Settings tab). Inside a
// root, the helper refuses hidden (dot) names, . and .., and any path or
// link leading out of the root.
const helper = require('./helper');

const { HOME } = require('./siteConfig');

function rootsFor(account, site, extraRoots) {
  const roots = [];
  const all = [...site.roots, ...(extraRoots || []).filter(r => !site.roots.includes(r))];
  all.forEach(r => {
    if (r === HOME) {
      if (account.ok && account.home) roots.push({ key: 'home', label: `Home (${account.home})`, path: account.home });
    } else {
      roots.push({ key: `r${roots.length}`, label: r, path: r });
    }
  });
  return roots;
}

function rootOf(ctx, key) {
  const root = ctx.roots.find(r => r.key === key);
  if (!root) throw new helper.HelperError(404, 'no_root', 'Unknown folder.');
  return root;
}

function needAccount(ctx) {
  if (!ctx.account.ok) throw new helper.HelperError(403, 'no_account', ctx.account.reason);
}

async function list(ctx, rootKey, relPath) {
  needAccount(ctx);
  const root = rootOf(ctx, rootKey);
  const res = await helper.call(ctx.site.helperPath, ctx.account.name, { op: 'list', root: root.path, path: relPath || '' });
  return {
    root: root.key,
    path: res.path,
    truncated: res.truncated,
    writable: res.writable,
    entries: res.entries.map(e => ({ ...e, modified: new Date(e.mtime).toISOString() }))
  };
}

async function openForRead(ctx, rootKey, relPath) {
  needAccount(ctx);
  const root = rootOf(ctx, rootKey);
  return helper.openRead(ctx.site.helperPath, ctx.account.name, { op: 'read', root: root.path, path: relPath || '' });
}

async function saveNew(ctx, rootKey, relDir, name, data) {
  needAccount(ctx);
  const root = rootOf(ctx, rootKey);
  return helper.call(ctx.site.helperPath, ctx.account.name, { op: 'write', root: root.path, path: relDir || '', name }, data);
}

// Which roots this user can actually open (asked as the user).
async function availableRoots(ctx) {
  if (!ctx.account.ok || ctx.roots.length === 0) return [];
  const res = await helper.call(ctx.site.helperPath, ctx.account.name, { op: 'roots', roots: ctx.roots.map(r => r.path) });
  return ctx.roots.filter((r, i) => res.roots[i] && res.roots[i].ok);
}

module.exports = { HOME, rootsFor, list, openForRead, saveNew, availableRoots };
