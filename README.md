# MFF-Module-Moorhen (module `moorhen`)

Moorhen (https://moorhen.org), the Coot-based molecular graphics program for the web, inside MFF. Users open models, maps and MTZ files from the server **as their own Unix account**, and save models back to the server as new files.

## What users get

- A **Moorhen** entry in the left menu, with three tabs:
  - **Moorhen**: choose the build (Stable or Dev), optionally tick server files to open, then open Moorhen **in this page** or **in its own browser tab**.
  - **Saved files**: every model the user saved from Moorhen.
  - **Settings**: for the page `admin` only.
- Inside Moorhen, a bar with:
  - **Server files**: browse server folders and open models (`.pdb .ent .cif .mmcif`), maps (`.map .mrc .ccp4`, also `.gz`) and `.mtz` files.
  - **Save to server**: write the current coordinates as mmCIF or PDB, as a **new file** in the folder open in "Server files". An existing file is never replaced.
  - Moorhen's own menus. Files from the user's computer open there too and stay in the browser.
- Choices on the MFF page are kept per user through core's page state: build, display, folder, selected files, sort. The last folder used inside Moorhen is kept in this module's database.

## Which server folders a user can browse, and how permissions are checked

1. **Unix account link (Settings tab).** An administrator links each MFF user to a Unix account. The user cannot set it, because an MFF username proves nothing about a Unix account. Root and system accounts (uid < 1000) are refused. A user with no link browses no server folders.
2. **Folders (confinement).** A user can browse only:
   - the linked account's **home folder** (from the system's account database);
   - the **extra folders** an administrator lists in Settings;
   - the user's **MFF workspace**, if core has one.

   Nothing outside these: no hidden (dot) names, no `.`/`..`, and no symbolic link leading out of the folder. Real paths are compared, and such links are not even listed.
3. **Unix permissions.** Inside the home and listed folders, every listing, read and save is first checked for the linked account, as the kernel would. The check covers:
   - its uid and all its groups;
   - search (x) on every folder from `/` down;
   - r to read, r+x to list, w+x on the folder to save;
   - POSIX ACLs (read with `getfacl`): named users and groups, and the mask.

   It is checked again on every file read, so a permission change applies at once.
4. **What actually reads and writes is the MFF backend's own account**, after the check. A user therefore never gets more than their Unix account would allow, nor more than the backend's account can reach. **Saved files belong to the backend's account** (mode 644), not to the user. Note: on <server>, home folders are `drwxr-xr-x`, so a Unix account may read other people's homes; but browsing is confined to the folders in point 2.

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

- The viewer is served only on **core's apps origin** (`coreApi.appsOrigin`; manifest `identifiedRoutes` `/viewer`, `"origin": "apps"`), never on MFF's own address. If the apps origin is not set up, the Open button says so.
- Every viewer response carries:
  - `Cross-Origin-Opener-Policy: same-origin`;
  - `Cross-Origin-Embedder-Policy: require-corp`;
  - `Document-Isolation-Policy: isolate-and-require-corp`;
  - `Cross-Origin-Resource-Policy: same-origin`.
- The page's `Content-Security-Policy` allows scripts only from its own origin. `'unsafe-eval'` is needed because Moorhen's bundled gemmi builds functions with `new Function`. All files come from the same origin, so no CORS is needed. The web server in front must pass these headers through unchanged.
- Sign-in on the apps origin:
  1. The MFF page asks the backend for a one-use link (valid 60 s).
  2. The link sets an HttpOnly, `SameSite=Strict` cookie for `/mff-api/moorhen/viewer` (8 h at most). It ends when the user's MFF sign-in ends, and a backend restart also ends it.
  3. The cookie page moves on by itself to the viewer. It is not an HTTP redirect: Firefox labels a redirected frame load as cross-site.
  4. Each opened viewer is bound to its user.
- **Browsers, tested 02/12/2026 in headless browsers on <server>:**
  - **Inside the MFF page** needs `Document-Isolation-Policy`, which today only Chromium-based browsers have (Google Chrome 158 tested: works; Edge should behave the same, not tested).
  - **Firefox** (153 ESR tested) shows "This browser cannot run Moorhen inside an MFF page" with a link to its own tab, where it works fully.
  - **Safari**: not tested; expected to behave like Firefox.
  - Choosing "in its own browser tab" works in all of them.
  - The Claude desktop app's built-in browser has no WebGL, so Moorhen (moorhen.org too) cannot draw there.
- Moorhen's own backups (its "time capsule") are switched off: they would go to the browser's storage on the apps origin, shared by every MFF user of that browser. Users save models to the server instead.
- Moorhen's scripting console is off (`allowScripting = false`).
- Moorhen's own menus show some dates in Moorhen's own format: third-party UI, accepted.
- Ligand restraints: the **CCP4 monomer library folder** is a setting on the Settings tab. The default is `CLIBD_MON` if the backend has it, otherwise `<ccp4-folder>/lib/data/monomers`. It is served read-only on the same origin.

## Licences

- Moorhen: BSD-3-Clause (https://github.com/moorhen-coot/Moorhen).
- The WebAssembly inside it includes Coot, the CCP4 libraries, gemmi and others under their own licences. Their sources are linked from Moorhen's repository.
- This module only installs and serves Moorhen's published npm packages unchanged.

## Tests done (02/12/2026, before the first push)

- **Stand-in core** written from `docs/MFF-Core_module-core-api.md`:
  - MFF's port and the apps port;
  - the flagged-path, cross-site, identify and page checks;
  - bodies not parsed on the apps port;
  - with this module's real backend, a throwaway MariaDB, and real <server> accounts and files.
- **API**: 51 checks pass. They cover:
  - roots per user, the `..`/hidden/symlink refusals;
  - another account refused on a 700 folder;
  - ACL grant and deny for named users;
  - ticket use once, cookie flags, isolation headers;
  - the real PDB streamed byte-identical;
  - monomer files (`AUX.cif` → `AUX_AUX.cif`);
  - save never overwrites;
  - cross-site save refused;
  - sign-out ends the viewer;
  - root refused as a Unix account.

  The two remaining "failures" were outdated expectations in the test itself.
- **Headless Google Chrome 158 (software WebGL), both builds**:
  - the MFF page opens Moorhen inside the page with Coot's `tutorial-modern.pdb` and `rnasa-1.8-all_refmac1.mtz` from <server>;
  - the model, 2Fo-Fc and difference maps draw;
  - the model saves back as a new mmCIF (1465 atoms) and reopens from the server;
  - the own-tab mode is isolated.
- **Headless Firefox 153 ESR**: the in-page message is shown, and the own tab loads the files.
- **Not tested**: a real mff-core, production's Apache in front of the apps port, Safari, Edge, a real GPU, large cryo-EM maps.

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
