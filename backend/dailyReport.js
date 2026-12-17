// Moorhen's part of core's daily report (coreApi.registerDailyReport, core
// v0.1.379; docs/MFF-Core_module-core-api.md, "A module's part of the daily
// report"). One sentence: something missing on the server, else how much
// Moorhen was used that day. Nothing to say: null. Only what the module's own
// tables and settings show; no new table, page, setting or timer.
const fs = require('fs');
const store = require('./lib/store');
const helper = require('./lib/helper');
const builds = require('./lib/moorhenBuilds');
const { monomerLibrary } = require('./lib/context');
const { siteConfig, HOME } = require('./lib/siteConfig');

// Where Moorhen's settings state is shown.
const LINK = { label: 'Moorhen', path: '/moorhen' };

// Folders for everyone that are not there. A folder the backend may not look
// into is not counted: users open it with their own accounts.
async function missingFolders(roots) {
  const missing = [];
  for (const root of roots.filter(r => r !== HOME)) {
    try {
      if (!(await fs.promises.stat(root)).isDirectory()) missing.push(root);
    } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') missing.push(root);
    }
  }
  return missing;
}

async function problems(api) {
  const site = siteConfig(api);
  const found = [];
  const inst = helper.installed(site.helperPath);
  if (!inst.ok) {
    found.push({
      light: 'problem',
      sentence: `Nobody can open or save server files in Moorhen. ${inst.reason}`,
      need: 'Server administrator: install the Moorhen file helper and set MODULE_MOORHEN_HELPER_PATH.'
    });
  }
  const list = builds.publicList();
  const absent = list.filter(b => !b.installed);
  if (absent.length) {
    found.push({
      light: absent.length === list.length ? 'problem' : 'watch',
      sentence: `Moorhen ${absent.map(b => b.label).join(' and ')} is not installed on the server.`,
      need: 'Update the Moorhen module to install it.'
    });
  }
  for (const folder of await missingFolders(site.roots)) {
    found.push({
      light: 'watch',
      sentence: `The folder ${folder}, set for everyone in Moorhen, does not exist on the server.`,
      need: `Server administrator: create ${folder}, or take it out of MODULE_MOORHEN_ROOTS.`
    });
  }
  if (site.set.MONOMER_LIBRARY && !monomerLibrary(site)) {
    found.push({
      light: 'watch',
      sentence: 'The monomer library set for Moorhen is not there or is not a monomer library.',
      need: 'Server administrator: correct MODULE_MOORHEN_MONOMER_LIBRARY.'
    });
  }
  return found;
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

module.exports = function dailyReport(api) {
  return async ({ from, to }) => {
    const found = await problems(api);
    if (found.length) {
      return {
        light: found.some(p => p.light === 'problem') ? 'problem' : 'watch',
        sentence: found.map(p => p.sentence).join(' ').slice(0, 300),
        needs: found.slice(0, 10).map(p => ({ text: p.need, link: LINK }))
      };
    }
    const use = await store.useBetween(api.pool, from, to);
    if (!use.opened && !use.saved) return null;
    const saved = `${count(use.saved, 'model was', 'models were')} saved to the server`;
    // A window opened the day before can still save: no opening to count then.
    const sentence = use.opened
      ? `Moorhen was opened ${count(use.opened, 'time', 'times')} by ${count(use.people, 'person', 'people')}, and ${saved}.`
      : `From Moorhen, ${saved}.`;
    return { light: 'ok', sentence, links: [LINK] };
  };
};
