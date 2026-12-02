# MFF-Module-Moorhen (module `moorhen`)

Moorhen (https://moorhen.org), the Coot-based molecular graphics program for the web, running in MFF **as the signed-in user**, inside a project.

## What users get

- **Moorhen** on the MFF Dashboard (a tab) and in the left sidebar (its own page). Both entries are always registered; do not remove either without the user's OK.
- Two tabs:
  - **Moorhen**: core's project tabs, and under them the full Moorhen app (Moorhen's own web component, all its menus and tools) opened at once in the chosen project. No buttons.
  - **Settings**: the build each user runs (facility default, Stable or Dev). For page `admin`: the default build, the server folders, the CCP4 monomer library, and the file helper's state.
- In Moorhen's own **File** menu: **Open from server…** and **Save to server…**. In its **Help** menu: the documentation copy on this server.
- Moorhen's own backups (its "time capsule") are kept on the server, per user and per project. They are not kept in the browser.

## Identity, folders, permissions

- **Identity:** the server account is the one whose name is exactly the MFF username (university IDs such as `c2049725`, found with `getent`/SSSD). It is refused if there is no such account, for root, for uid < 1000, and for `nobody`. This is the same rule as mff-doppio. A matching name does not prove who someone is, so check usernames when approving MFF accounts.
- **Run as the user:** every listing, read and save runs **as that account** through one root-owned helper:

      /usr/bin/sudo -n -u <user> -- /usr/local/libexec/mff-moorhen/moorhen-files

  It takes no arguments and gets one JSON request on standard input. The kernel decides every access, and saved files belong to the user (mode 0644, never replacing a file).
- **Folders:** set in Settings. The default is `~` (the user's home), `<data-folder>` and `<local-folder>`. Users go into them as far as their account may. The helper refuses hidden names, `.`/`..`, and paths or links leading out of a folder.
- **Projects:** a Moorhen window opens in the project chosen in the tabs (read access needed); saving needs write access to that project. What the project holds from Moorhen is recorded as **Science project items** (`callModuleAsUser('science', 'POST', '/external/projects/:id/items')`, as the user; manifest `requires: ["science"]`, `actsAsUsers: true`). They show on the project page and in the project tabs' counts, visible by the project's sharing:
  - `session`: a Moorhen window, recorded once it does real work (first server file opened or model saved), not on every visit;
  - `model`: each saved model, titled with its path.

  Core events (`coreApi.events`) are not in core yet. They will be used, feature-tested, once they are.

### Install the helper (root, once per new helper version)

From a checkout of this repo:

    sudo install -d -o root -g root -m 0755 /usr/local/libexec/mff-moorhen
    sudo install -o root -g root -m 0755 helper/moorhen-files /usr/local/libexec/mff-moorhen/moorhen-files
    sha256sum /usr/local/libexec/mff-moorhen/moorhen-files    # must be 9f28d79e310b64889a42d34ab6e4b11fe58ad5e90e3cb2f2947d20d217f30ace
    sudo /usr/sbin/visudo -cf helper/sudoers.example
    sudo install -o root -g root -m 0440 helper/sudoers.example /etc/sudoers.d/mff-moorhen
    sudo /usr/sbin/visudo -c

The sudoers line (the only non-comment line of `helper/sudoers.example`):

    <backend-account> ALL=(%<facility-users-group>) NOPASSWD: /usr/local/libexec/mff-moorhen/moorhen-files ""

`<backend-account>` is the account running the MFF backend on <server>; `""` means no arguments. The Settings tab says whether the helper is installed (root-owned, not writable by others). Each user's Settings tab says whether it works for them.

## The two Moorhen builds (Stable and Dev)

Both are installed from npm with this module and served by MFF itself. **Nothing is loaded from moorhen.org or a CDN at run time.**

| Build | npm | Version | Note |
|---|---|---|---|
| Stable | `moorhen` | 1.1.6 | The release moorhen.org serves (same wasm, byte for byte in size) |
| Dev | `moorhen-dev` = `npm:moorhen@1.2.0-beta.0` | 1.2.0-beta.0 | Moorhen's newest pre-release on npm (25/11/2026) |

- Exact versions and integrity hashes are in `package-lock.json`. Core's Install/Update runs `npm ci`, which fetches them into `node_modules` (about 105 MB + 119 MB).
- moorhen.org/dev itself (built 30/11/2026) matches no published release, so it cannot be pinned reproducibly. The newest npm pre-release is the closest reproducible build.
- `npm run moorhen:check` lists what npm offers against what is pinned.
- To move a build:
  1. `npm install moorhen@<version>` or `npm install moorhen-dev@npm:moorhen@<version>`;
  2. commit `package.json` and `package-lock.json`;
  3. Update the module in MFF.
- Asset URLs carry the version, so browsers fetch the new files once and never mix versions.
- Administrators set the default build on the Settings tab. Each user may pick the other build on the Moorhen tab.

## Hosting: apps origin, headers, browsers

Moorhen's WebAssembly uses threads, so it needs `SharedArrayBuffer`, so its page must be **cross-origin isolated**.

- The viewer is served only on **core's apps origin** (`coreApi.appsOrigin`; manifest `identifiedRoutes` `/viewer`, `"origin": "apps"`), never on MFF's own address. If the apps origin is not set up, the Moorhen tab says so.
- Every viewer response carries:
  - `Cross-Origin-Opener-Policy: same-origin`;
  - `Cross-Origin-Embedder-Policy: require-corp`;
  - `Document-Isolation-Policy: isolate-and-require-corp`;
  - `Cross-Origin-Resource-Policy: same-origin`.
- The page's `Content-Security-Policy` allows scripts only from its own origin. `'unsafe-eval'` is needed because Moorhen's bundled gemmi builds functions with `new Function`.
- The documentation copy (`npm run moorhen:docs` refreshes it; `moorhen-docs/SNAPSHOT.json` says when) is served on MFF's own address at `/mff-api/moorhen/help/`. It is public and read-only, and it is sandboxed so its scripts cannot reach MFF. The licence of the docs is **not confirmed** (Moorhen itself is BSD-3-Clause). All files come from the same origin, so no CORS is needed. The web server in front must pass these headers through unchanged.
- Sign-in on the apps origin:
  1. The MFF page asks the backend for a one-use link (valid 60 s).
  2. The link sets an HttpOnly, `SameSite=Strict` cookie for `/mff-api/moorhen/viewer` (8 h at most). It ends when the user's MFF sign-in ends, and a backend restart also ends it.
  3. The cookie page moves on by itself to the viewer. It is not an HTTP redirect: Firefox labels a redirected frame load as cross-site.
  4. Each opened viewer is bound to its user.
- **Browsers, tested 02/12/2026 in headless browsers on <server>:**
  - **Inside the MFF page** needs `Document-Isolation-Policy`, which today only Chromium-based browsers have (Google Chrome 158 tested: works; Edge should behave the same, not tested).
  - **Firefox** (153 ESR tested; v0.1.3) runs it in its own tab. The Moorhen tab then shows one line only, a link "Open Moorhen in its own tab".
  - **Safari**: not tested; expected to behave like Firefox.
  - The Claude desktop app's built-in browser has no WebGL, so Moorhen (moorhen.org too) cannot draw there.
- Moorhen's scripting console is off (`allowScripting = false`, as the web component guide's start-up options allow).
- Moorhen's own menus show some dates in Moorhen's own format: third-party UI, accepted.
- Ligand restraints: the **CCP4 monomer library folder** is a setting on the Settings tab. The default is `CLIBD_MON` if the backend has it, otherwise `<ccp4-folder>/lib/data/monomers`. It is served read-only on the same origin.

## Licences

- Moorhen: BSD-3-Clause (https://github.com/moorhen-coot/Moorhen).
- The WebAssembly inside it includes Coot, the CCP4 libraries, gemmi and others under their own licences. Their sources are linked from Moorhen's repository.
- This module only installs and serves Moorhen's published npm packages unchanged.

## Tests done

- **v0.1.3 (02/12/2026)**: headless Chrome 158, both builds. Moorhen inside the page with Coot's tutorial PDB and MTZ from <server>; the maps drew; a save came back as a 1465-atom mmCIF. In Firefox 153 ESR, the frame offers its own tab, and that works.
- **This version**, focused API tests on a stand-in core (26 pass):
  - username = account; an unknown username is refused with a reason;
  - project access to open; a read-only project cannot save;
  - browse `~` and `<data-folder>` through the helper (run directly as <backend-account>; no root here);
  - `..` and hidden names refused;
  - the real PDB read byte-identical;
  - the save is owned by <backend-account>, 0644, never overwritten;
  - backups per user and project (2.5 MB chunked; list without data);
  - "no sudo rule" is reported plainly;
  - another user cannot use a viewer session.
- **v0.1.5, with the helper installed on <server> (checksum matches) and real sudo**, two real accounts:
  - the status works for both;
  - each account's home root is its own;
  - the kernel denies the second account on a 700 folder of the first and lets the owner in;
  - it may read a world-readable file but cannot write in the other's folder;
  - MTZ read identical; the save is owned by the user, 0644;
  - project items: one session item after real work, one model item per save, none in a read-only project.
- **Not tested yet**: a real mff-core, production's Apache, Safari, a browser walk of v0.1.4/0.1.5.

---

# Module conventions (from the template)

## Page state persistence

Every page, tab and sub-tab must keep its state when the user leaves and comes back, or reloads: selected tab, selected year/project/item, filters, search, sort, open/collapsed sections, and unsaved drafts. Use `coreApi.usePageState(key, defaultValue, validate?)` (returns `[value, setValue, reset]`; per user, survives reload and logout) with keys named `<moduleId>.<page>.<what>`; see "`usePageState`" in `docs/MFF-Core_module-core-api.md`. The template shows both patterns: `frontend/components/Dashboard.js` remembers the selected tab, and `frontend/components/PageAccessTab.js` keeps its unsaved edits as a draft and calls `reset()` after saving. Test leave, return and reload before calling a page finished.

## Sortable tables

Every table, in every module, gets two sort buttons per data column (ascending and descending), natural order, and a sort choice saved per user. Use core's shared helpers, never your own: `coreApi.useSortedRows(rows, columns, { rememberAs: '<moduleId>.<page>.<table>', defaultSort })` and `<coreApi.ui.SortHeader table={table} column="name">`, then render `table.rows`. Give columns raw values (not formatted cell text), and call the hook before any early return. See "Sortable tables" in `docs/MFF-Core_module-core-api.md`; `frontend/components/PageAccessTab.js` is the template's example. Needs core v0.1.223 or later.

## Dates

Every date shown anywhere is **day month year**: `dd/MM/yyyy`, with time `dd/MM/yyyy HH:mm`, or `dd MMM yyyy`. This covers tables, forms, date pickers, tooltips, exports, e-mails and messages. Never year-first, never month-first, and never the browser or locale default. ISO is for storage and APIs only: never put a raw database or API date on screen.

Use core's shared date formatter and date boxes (core v0.1.247 or later), never your own. On an older core, check that `coreApi.dates` and `coreApi.ui.DateInput` exist. `frontend/components/OverviewTab.js` is the template's example.

- **Showing a date** (web app and backend have the same `coreApi.dates`): `formatDate(value, empty = '')` gives `30/11/2026`; `formatDateTime` gives `30/11/2026 14:05` (a date-only value stays a date); `formatDateShort` gives `30 Nov 2026`; there is also `formatDateTimeShort`, and `MONTHS_SHORT`. This includes exports, e-mails, tooltips and messages.
- **What they read:** a `Date`, milliseconds, ISO text or day-first text; anything else comes out empty. ISO text with `Z` or an offset is shown in local time (on the server, the server's time zone). ISO text without a zone is shown as written, so add the `Z` to a UTC time stored without one.
- **Storage and APIs:** use `toIsoDate` / `toIsoDateTime` (local time) instead of `toISOString()`. `parseDisplayDate` / `parseDisplayDateTime(text)` turn typed text into ISO, or `null`.
- **Picking a date:** `coreApi.ui.DateInput` and `coreApi.ui.DateTimeInput` replace the native `date` and `datetime-local` inputs. `value` has the same form as theirs (`2026-11-30`, `2026-11-30T14:05`) but is shown and typed day first. `onChange(value, { text, problem })` gets the value, not an event. `value` is `''` while the box is empty, half typed, wrong or outside `min`/`max`. `onChange` runs when the value changes, and on every text change while the value is `''`. If a date may be empty, don't save `''` while `text.trim()` is not `''`; this needs core v0.1.248 or later (in v0.1.247, `onChange` did not run again while the value stayed `''`, so a page could not tell an emptied box from a wrong date). From core v0.1.250, `coreApi.ui.dateInputReportsText === true` marks boxes that report every text change while empty. There is no `label` prop: use `<label htmlFor={id}>` or `aria-label`.
- **Tables:** keep giving `useSortedRows` raw values, not formatted text.

`npm run lint` rejects `toLocaleDateString()`, `toLocaleTimeString()`, `toDateString()`, `toTimeString()`, `toUTCString()`, `new Date(...).toLocaleString()`, `Intl.DateTimeFormat` and the native `date`, `datetime-local`, `month` and `week` inputs (they follow the browser's locale). Lint cannot see everything: a raw value such as `{row.created_at}`, an ISO string on screen, `toLocaleString()` on a date held in a variable, and backend text such as e-mails and exports still need checking by hand.

## Automatic reload after an update

From core v0.1.266, open MFF pages reload themselves after a core or module update. A reload keeps only page state, so your module must hold it off while it would lose anything else:

- chosen files not yet sent;
- uploads or saves sent with the module's own `fetch` or `XMLHttpRequest`;
- a live session, terminal or remote desktop;
- an embedded application with unsaved work;
- forms that are not in page state.

Core already waits for changes and blob downloads sent through its API client, and for 30 seconds after typing. The template needs no hold: it saves through `coreApi.api` and keeps its unsaved draft in `usePageState`.

Older cores lack the helpers, so test first (`typeof coreApi.holdReload === 'function'`). `coreApi.useHoldReload(active, reason)` is the hook and `coreApi.holdReload(reason)` returns `release()`; `reason` is shown to the person. `coreApi.onBeforeReload(async () => {})` runs before a reload and returns `unsubscribe`. See "Automatic reload after an update" in `docs/MFF-Core_module-core-api.md`.

## Installing into a real mff-core checkout

How installing/updating actually works is core's own mechanism — see `docs/MFF-Core_module-database-provisioning.md`. `docs/MFF-Module-template_install.md` only covers why this repo has no install script of its own.
