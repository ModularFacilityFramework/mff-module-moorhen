# MFF-Module-Moorhen (module `moorhen`)

Moorhen (https://moorhen.org), the Coot-based molecular graphics program for the web, running in MFF **as the signed-in user**, inside a project.

## What users get

- **Moorhen** on the MFF Dashboard (a tab) and in the left sidebar (its own page). Both entries are always registered; do not remove either without the user's OK.
- Core's layout (core v0.1.275): both entries are registered as a viewer (`viewer: true`, `focus: true`, icon `Mh`), so the Moorhen tab has no padding, fills the window below core's bars and can go into Focus mode (F, Esc). Colours are core's theme variables only, so dark mode follows core; the Moorhen page gets them from the MFF page by message (it is isolated).
- Two tabs:
  - **Moorhen**: core's project tabs, and under them the full Moorhen app (Moorhen's own web component, all its menus and tools) opened at once in the chosen project. No buttons.
  - **Settings**: each user's build (facility default, Stable or Dev) and own extra folders. For page `admin`: the default build, and the site configuration (read-only).
- **Who sees what:** only core's Access page decides. The manifest declares two pages, `view` (the Moorhen tab and the personal part of Settings; `openByDefault`, so everyone starts with write) and `admin` (the facility part of Settings; `"admin": true`, nobody but administrators and developers until granted), with `"accessLevels": true` (core v0.1.329: none, read or write). Routes check them with `coreApi.requirePage`, every change with `requirePage(key, { level: 'write' })`; the tabs use `coreApi.useModuleAccess` and its `canWrite`. The module keeps no access setting, role list or table of its own.
- **Look-only users** (read, no write): they open Moorhen and read server files as themselves (`POST /open` and `POST /viewer/s/:sid/files` only look, so they are `readRoutes`). Nothing is changed for them: no saving to the server, no project items, no remembered folder, Moorhen's backups can be restored but not kept, and Settings shows why instead of Save. `/open` asks `coreApi.hasPage(user, 'view', { level: 'write' })` and tells the viewer window.
- In Moorhen's own **File** menu: **Open from server…** and **Save to server…**. The Settings tab links to the documentation copy on this server (same tab).
- **MFF's own screens open nothing in a new tab or window** (user's rule, 08/12/2026). Moorhen itself and its documentation pages keep their own behaviour (the rule covers MFF, not other programs).
- Moorhen's own backups (its "time capsule") are kept on the server, per user and per project. They are not kept in the browser.
- **Session kept in the project** (user's request, 08/12/2026): Moorhen's session is stored for that user and project once when it starts, after every action that changes it (1 s after the last one, so a burst makes one save) and when Moorhen loses focus (window blur, hidden page, another MFF tab or module). No timer, no popup or button. The next Moorhen window in that project restores it. How:
  - It is a Moorhen backup in Moorhen's own format (time capsule `fetchSession(false)`, as its automatic backups), serial number `mff-session`, type `manual` (never pruned by Moorhen), replaced each time; maps and MTZ data are stored once as Moorhen's data files. Moorhen's backup menu lists it as "Kept by MFF when you left Moorhen".
  - Switching inside MFF removes the frame at once, so the frame sends the session to the MFF page (`postMessage`), which stores it (`PUT /session?projectId=`, octet-stream, write level) and outlives the frame. Changes are edits (`newMoleculeChangedCallback`) and molecules or maps opened, closed or shown differently (the store's `molecules` and `maps`).
  - Cheap: one snapshot at a time, nothing sent when unchanged, one upload at a time with only the newest waiting.
  - Read-only users: restored, never stored.

## Identity, folders, permissions

- **Identity:** the server account is the one matching the signed-in MFF user. Accounts that may not be used are refused. The exact rule is in the internal notes.
- **Run as the user:** every listing, read and save runs **as that account**, through a small root-installed helper (`helper/moorhen-files` in this repo). The kernel decides every access, and saved files belong to the user. A file is never replaced.
- **Folders:** the site's folders (`MODULE_MOORHEN_ROOTS` in core's .env; `~` = each user's own home) plus each user's own extra folders (their Settings tab). Users go into them as far as their account may. The helper refuses hidden names, `.`/`..`, and paths or links leading out of a folder.
- **Projects:** a Moorhen window opens in the project chosen in the tabs (read access needed); saving needs write access to that project. What the project holds from Moorhen is recorded as **Science project items** (`callModuleAsUser('science', 'POST', '/external/projects/:id/items')`, as the user; manifest `requires: ["science"]`, `actsAsUsers: true`). They show on the project page and in the project tabs' counts, visible by the project's sharing:
  - `session`: a Moorhen window, recorded once it does real work (first server file opened or model saved), not on every visit;
  - `model`: each saved model, titled with its path.

  Core events (`coreApi.events`) are not in core yet. They will be used, feature-tested, once they are.
- **Deleted projects:** after a project is deleted (or no longer shared with the user), Moorhen fails nothing:
  - a Moorhen window still open in it says so and starts nothing; saving there is refused with that reason;
  - the user's own sessions, saved models and Moorhen backups from it are listed on their Settings tab, marked "project deleted". Their backups still load; files on the server are never touched.
  - Core answers the same for "deleted" and "no longer shared", so the text covers both.

### Daily report

Moorhen's part of core's daily report (`backend/dailyReport.js`): what is missing on the server (file helper, a Moorhen build, a folder for everyone, the monomer library), else how often Moorhen was opened and how many models were saved that day. Nothing to say: no entry.

### Opening models from another module

Another module's page can hand Moorhen models to open (AlphaPulldown's "open in Moorhen" button). It sends the file **contents**, read through its own route with its own permission check, so no server folder or helper is involved.

1. `coreApi.api.post('/moorhen/open-files', JSON.stringify({ projectId, files: [{ name, data }] }), { headers: { 'Content-Type': 'application/octet-stream' } })` answers `{ id }`, or an error with `message`.
2. Its page goes to `/moorhen?open=<id>` with react-router's `useNavigate`.
3. Moorhen opens in that project and adds the models to the session kept there.

Models only (`.pdb`, `.ent`, `.cif`, `.mmcif`; letters, digits, `. _ -` in the name), 1 to 50 files, 200 MB together. `projectId` may be left out. The models are held in memory for that user only, for 10 minutes or until loaded, one request per user. Show the button only to users who have Moorhen.

### Install the helper

Installed by root, once per new helper version. The commands, the checksum and the sudo rule are in the internal notes, not in this public repo (`helper/sudoers.example` is a template with placeholders). Its path goes in core's .env as `MODULE_MOORHEN_HELPER_PATH`.

### Site settings (core's .env)

Site-specific values are never in this code. They go in core's one `.env` (see `.env.example`, placeholders only), read with `coreApi.getModuleConfig()`. Without a value, the feature is off and the app says "not configured".

| Key | What | Unset |
|---|---|---|
| `MODULE_MOORHEN_HELPER_PATH` | absolute path of the installed file helper | server files off |
| `MODULE_MOORHEN_ROOTS` | folders everyone may open from, comma-separated; `~` = own home | users have only their own extra folders |
| `MODULE_MOORHEN_MONOMER_LIBRARY` | CCP4 monomer library folder | Moorhen's bundled monomers only |

The app's Settings hold only choices: the facility's default build (admins), each user's build and own extra folders. The Settings tab says whether the helper is installed (root-owned, not writable by others), and each user's Settings tab says whether it works for them.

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

## Hosting: same address as MFF, headers, browsers

Moorhen's WebAssembly uses threads, so it needs `SharedArrayBuffer`, so its page must be **cross-origin isolated**.

- Everything is served through MFF's own address and main backend, at `<api base>/moorhen/viewer/…`: the page, Moorhen's assets and WebAssembly, and the user's files. There is no second port and nothing extra in the web server.
- Only the `/viewer` responses carry the isolation headers. MFF's own pages are untouched:
  - `Cross-Origin-Opener-Policy: same-origin`;
  - `Cross-Origin-Embedder-Policy: require-corp`;
  - `Document-Isolation-Policy: isolate-and-require-corp`;
  - `Cross-Origin-Resource-Policy: same-origin`;
  - the page's `Content-Security-Policy`, which Moorhen's workers also take from their own responses.

  The module's headers replace core's defaults on these responses. The web server must pass them through unchanged.
- Scripts come only from this origin. `'unsafe-eval'` is needed because Moorhen's bundled gemmi builds functions with `new Function`.
- Sign-in:
  1. The browser loads the frame, scripts, workers and WebAssembly by itself and cannot add MFF's access-token header. So the MFF page asks the backend for a one-use link (60 s, same address).
  2. The link sets an HttpOnly, `SameSite=Strict` cookie whose path covers the viewer only (8 h at most). It ends when the user's MFF sign-in ends, and a backend restart also ends it.
  3. Each opened viewer is bound to its user.
- Requests the viewer sends (saves, backups) use `application/octet-stream`, so core's 1 MB JSON parser leaves them to the module.
- Moorhen's code now runs on MFF's own origin, by the user's choice (02/12/2026). It is the npm package pinned with integrity hashes. Its scripting console is off. User files are read by its WebAssembly, never shown as HTML.
- **Browsers:**
  - **Inside the MFF page** needs `Document-Isolation-Policy`, which today only Chromium-based browsers have. Tested in Google Chrome 158: the frame is isolated, and MFF's page is not.
  - **Moorhen opens only inside the MFF page** (user's order, 08/12/2026: no tab of its own). Firefox and Safari get one line on the Moorhen tab, "This browser cannot run Moorhen inside MFF. Use Chrome, Edge or another Chromium-based browser." The viewer sends no Cross-Origin-Opener-Policy of its own; opened on its own, it says so and stops.
  - The Claude desktop app's built-in browser has no WebGL, so Moorhen (moorhen.org too) cannot draw there.
- While Moorhen starts, the Moorhen tab shows one status line with each step, or the error in plain words. The line disappears when Moorhen is ready.
- Moorhen's scripting console is off (`allowScripting = false`).
- Moorhen's own menus show some dates in Moorhen's own format: third-party UI, accepted.
- Ligand restraints: the CCP4 monomer library folder (`MODULE_MOORHEN_MONOMER_LIBRARY`) is served read-only on the same address.
- The documentation copy (`npm run moorhen:docs` refreshes it; `moorhen-docs/SNAPSHOT.json` says when) is served at `<api base>/moorhen/help/`. It is public and read-only, and sandboxed so its scripts cannot reach MFF. The licence of the docs is **not confirmed** (Moorhen itself is BSD-3-Clause).

## Licences

- Moorhen: BSD-3-Clause (https://github.com/moorhen-coot/Moorhen).
- The WebAssembly inside it includes Coot, the CCP4 libraries, gemmi and others under their own licences. Their sources are linked from Moorhen's repository.
- This module only installs and serves Moorhen's published npm packages unchanged.

## Tests done

- **v0.1.3 (02/12/2026)**: headless Chrome 158, both builds. Moorhen ran inside the page with Coot's tutorial PDB and MTZ from the server; the maps drew; a save came back as a 1465-atom mmCIF. (Firefox then got a link to a tab of its own; removed in v0.1.18.)
- **v0.1.10 (one origin, as in production)**: headless Chrome 158 against a stand-in core on ONE origin, with core-like default headers and the 1 MB JSON parser in front:
  - the Moorhen frame is on MFF's address and cross-origin isolated; MFF's page is not;
  - Moorhen's own File menu → "Open from server…" opened Coot's tutorial PDB and MTZ (maps drawn);
  - "Save to server…" wrote a 1465-atom mmCIF as the user (real sudo);
  - the own-tab route is isolated too.
- **v0.1.4/0.1.5**, API tests on a stand-in core:
  - user = account; an unknown user is refused with a reason;
  - project read/write checks;
  - browsing through the helper; `..` and hidden names refused;
  - files read byte-identical; saves owned by the user, 0644, never overwritten;
  - backups per user and project; project items recorded as the user.
- **With the helper installed on the server and real sudo**, two real accounts:
  - each account's home root is its own;
  - the kernel refuses one account on the other's private folder and lets the owner in;
  - no writing in another account's folder.
- **Not tested yet**: a real mff-core, the production web server in front of the apps port, Safari, a browser walk of v0.1.4/0.1.5.

---

# Module conventions (from the template)

## Page state persistence

Every page, tab and sub-tab must keep its state when the user leaves and comes back, or reloads: selected tab, selected year/project/item, filters, search, sort, open/collapsed sections, and unsaved drafts. Use `coreApi.usePageState(key, defaultValue, validate?)` (returns `[value, setValue, reset]`; per user, survives reload and logout) with keys named `<moduleId>.<page>.<what>`; see "`usePageState`" in `docs/MFF-Core_module-core-api.md`. This module shows both patterns: `frontend/components/Dashboard.js` remembers the selected tab, and `frontend/components/SettingsTab.js` keeps unsaved folder and build edits as drafts and calls `reset()` after saving. Test leave, return and reload before calling a page finished.

## Sortable tables

Every table, in every module, gets two sort buttons per data column (ascending and descending), natural order, and a sort choice saved per user. Use core's shared helpers, never your own: `coreApi.useSortedRows(rows, columns, { rememberAs: '<moduleId>.<page>.<table>', defaultSort })` and `<coreApi.ui.SortHeader table={table} column="name">`, then render `table.rows`. Give columns raw values (not formatted cell text), and call the hook before any early return. See "Sortable tables" in `docs/MFF-Core_module-core-api.md`; the tables in `frontend/components/SettingsTab.js` are this module's examples. Needs core v0.1.223 or later.

## Dates

Every date shown anywhere is **day month year**: `dd/MM/yyyy`, with time `dd/MM/yyyy HH:mm`, or `dd MMM yyyy`. This covers tables, forms, date pickers, tooltips, exports, e-mails and messages. Never year-first, never month-first, and never the browser or locale default. ISO is for storage and APIs only: never put a raw database or API date on screen.

Use core's shared date formatter and date boxes (core v0.1.247 or later), never your own. On an older core, check that `coreApi.dates` and `coreApi.ui.DateInput` exist. `frontend/components/SettingsTab.js` is this module's example.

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

Core already waits for changes and blob downloads sent through its API client, and for 30 seconds after typing. From core v0.1.342 the reload is silent (no banner, no button) and nobody can override a hold, so hold only while a reload would really lose work.

Moorhen holds it only while a change is not yet on its way to the server (between a change and its debounced save, about 1 s plus the snapshot). The session is then stored through `coreApi.api` and restored on the next open, so a reload loses nothing.

Older cores lack the helpers, so test first (`typeof coreApi.holdReload === 'function'`). `coreApi.useHoldReload(active, reason)` is the hook and `coreApi.holdReload(reason)` returns `release()`; from core v0.1.342 `reason` is no longer shown. `coreApi.onBeforeReload(async () => {})` runs before a reload and returns `unsubscribe`. See "Automatic reload after an update" in `docs/MFF-Core_module-core-api.md`.

## Installing into a real mff-core checkout

How installing/updating actually works is core's own mechanism — see `docs/MFF-Core_module-database-provisioning.md`. `docs/MFF-Module-template_install.md` only covers why this repo has no install script of its own.
