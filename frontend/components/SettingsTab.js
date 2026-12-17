// Settings tab.
//  - Everyone with Moorhen: the build they use (facility default, Stable or
//    Dev; core's page state) and their own extra server folders.
//  - Page `admin` (the module's Setup): the facility's default build, the
//    folders for everyone and the monomer library (core's .env counts until
//    one is saved here), and the state of the site's settings.
import React, { useCallback, useEffect, useState } from 'react';
import manifest from '../../module.manifest.json';
import { BUILD_KEY } from './MoorhenTab';
import { canWrite, NO_WRITE } from './access';
import { C, textStyle, sectionTitleStyle, linkStyle, buttonStyle, secondaryButtonStyle, errorStyle, labelStyle, tableStyle, thStyle, tdStyle, errorText } from './styles';

const ID = manifest.id;
const READ_ONLY = 'Read-only while viewing as someone else.';

// User help (core v0.1.303): "?" icons and field tips from docs/help/moorhen/.
// On an older core they draw nothing and leave the text as it is.
function helpParts(coreApi) {
  const ui = coreApi.ui || {};
  return {
    HelpIcon: ui.HelpIcon || (() => null),
    HelpTip: ui.HelpTip || (({ children }) => children || null)
  };
}

function PersonalSettings({ coreApi, status, onSaved, readOnlyNote }) {
  const { api, usePageState } = coreApi;
  const { HelpTip } = helpParts(coreApi);
  const [build, setBuild] = usePageState(BUILD_KEY, '', ['', 'stable', 'dev']);
  const [draft, setDraft, resetDraft] = usePageState(`${ID}.settings.myFolders`, null, v => v === null || typeof v === 'string');
  const [message, setMessage] = useState('');
  const def = status.channels.find(c => c.key === status.defaultChannel) || {};
  const folders = draft !== null && !readOnlyNote ? draft : status.myFolders.join('\n');

  const save = async () => {
    setMessage('');
    try {
      await api.put(`/${ID}/my/folders`, { folders: folders.split('\n').map(s => s.trim()).filter(Boolean) });
      resetDraft();
      setMessage('Saved.');
      onSaved();
    } catch (err) {
      setMessage(errorText(err));
    }
  };

  return (
    <div style={{ marginBottom: '28px' }}>
      <div style={{ marginBottom: '14px' }}>
        <label htmlFor="moorhen-build" style={labelStyle}>
          <HelpTip module={ID} tab={ID} tipKey="build" anchor="build">Moorhen build you use</HelpTip>
        </label>
        <select id="moorhen-build" value={build} onChange={e => setBuild(e.target.value)} style={{ fontSize: '13px' }}>
          <option value="">Facility default ({def.label} {def.version})</option>
          {status.channels.filter(c => c.installed).map(c => <option key={c.key} value={c.key}>{c.label} ({c.version})</option>)}
        </select>
      </div>
      <p style={textStyle}>
        Server files are opened and saved as your server account{status.account ? ` (${status.account})` : ''}.
        {!status.serverFiles.ok && ` Not available now: ${status.serverFiles.reason}`}
      </p>
      <p style={textStyle}>Folders for everyone: {status.siteFolders.length ? status.siteFolders.join(', ') : 'none configured'}.</p>
      <label htmlFor="moorhen-my-folders" style={{ ...labelStyle, display: 'block', marginBottom: '4px' }}>
        <HelpTip module={ID} tab={ID} tipKey="my-folders" anchor="my-folders">Your own extra folders</HelpTip> (one absolute path per line)
      </label>
      <textarea
        id="moorhen-my-folders"
        rows={3}
        value={folders}
        onChange={e => setDraft(e.target.value)}
        readOnly={!!readOnlyNote}
        style={{ width: '100%', maxWidth: '560px', fontFamily: 'monospace', fontSize: '13px' }}
      />
      {readOnlyNote ? (
        <p style={textStyle}>{readOnlyNote}</p>
      ) : (
        <div style={{ marginTop: '6px' }}>
          <button type="button" style={buttonStyle} onClick={save}>Save my folders</button>
          {draft !== null && <button type="button" style={{ ...secondaryButtonStyle, marginLeft: '6px' }} onClick={resetDraft}>Discard changes</button>}
          {message && <span style={{ marginLeft: '10px', fontSize: '13px' }}>{message}</span>}
        </div>
      )}
      {status.help && (
        <p style={textStyle}>
          <a href={status.help.path} style={linkStyle}>Moorhen documentation</a>
          {' '}(copy of {status.help.source} taken {coreApi.dates ? coreApi.dates.formatDate(status.help.fetchedAt) : ''})
        </p>
      )}
    </div>
  );
}

// The user's own Moorhen work in projects they can no longer open: shown
// as "project deleted" (or no longer shared), never removed; files untouched.
function GoneProjects({ coreApi }) {
  const { api, useSortedRows, dates } = coreApi;
  const { SortHeader } = coreApi.ui;
  const { HelpIcon, HelpTip } = helpParts(coreApi);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/${ID}/my/gone-projects`).then(res => setData(res.data)).catch(err => setError(errorText(err)));
  }, [api]);
  const rows = data ? data.rows : [];
  const table = useSortedRows(rows, {
    project: { value: r => r.projectId, type: 'number' },
    kind: { value: r => r.kind, type: 'text' },
    detail: { value: r => r.detail, type: 'text' },
    date: { value: r => r.date, type: 'date' }
  }, { rememberAs: `${ID}.settings.goneProjects`, defaultSort: { column: 'date', direction: 'desc' } });

  if (error) return <div style={errorStyle}>{error}</div>;
  if (!data || rows.length === 0) return null;
  return (
    <div style={{ marginBottom: '28px' }}>
      <div style={sectionTitleStyle}>
        Your Moorhen work in projects that are gone <HelpIcon module={ID} page={ID} anchor="gone-projects" label="Projects that are gone" />
      </div>
      <p style={textStyle}>
        These projects were deleted, or are no longer shared with you. Your files on the server are untouched; Moorhen keeps these records for you.
      </p>
      <table style={{ ...tableStyle, maxWidth: '980px' }}>
        <thead>
          <tr>
            <SortHeader table={table} column="project" label="Project" style={thStyle}><HelpTip module={ID} tab={ID} tipKey="gone.project" anchor="gone-projects">Project</HelpTip></SortHeader>
            <SortHeader table={table} column="kind" label="What" style={thStyle}><HelpTip module={ID} tab={ID} tipKey="gone.what" anchor="gone-projects">What</HelpTip></SortHeader>
            <SortHeader table={table} column="detail" label="Details" style={thStyle}><HelpTip module={ID} tab={ID} tipKey="gone.details" anchor="gone-projects">Details</HelpTip></SortHeader>
            <SortHeader table={table} column="date" label="Date" style={thStyle}><HelpTip module={ID} tab={ID} tipKey="gone.date" anchor="gone-projects">Date</HelpTip></SortHeader>
          </tr>
        </thead>
        <tbody>
          {table.rows.map(r => (
            <tr key={r.key}>
              <td style={tdStyle}>#{r.projectId} <span style={{ color: C.danger }}>(project deleted)</span></td>
              <td style={tdStyle}>{r.kind}</td>
              <td style={{ ...tdStyle, wordBreak: 'break-all' }}>{r.detail}</td>
              <td style={tdStyle}>{dates ? dates.formatDateTime(r.date) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FacilitySettings({ coreApi, readOnly, onSaved }) {
  const { api, usePageState, useSortedRows } = coreApi;
  const { SortHeader } = coreApi.ui;
  const { HelpIcon, HelpTip } = helpParts(coreApi);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft, resetDraft] = usePageState(`${ID}.settings.defaultBuild`, null, v => v === null || v === 'stable' || v === 'dev');
  const [foldersDraft, setFoldersDraft, resetFolders] = usePageState(`${ID}.settings.siteFolders`, null, v => v === null || typeof v === 'string');
  const [libraryDraft, setLibraryDraft, resetLibrary] = usePageState(`${ID}.settings.monomerLibrary`, null, v => v === null || typeof v === 'string');
  const [folderMessage, setFolderMessage] = useState('');

  const load = useCallback(() => {
    api.get(`/${ID}/admin/settings`).then(res => setSettings(res.data)).catch(err => setError(errorText(err)));
  }, [api]);
  useEffect(load, [load]);

  const keyRows = settings ? Object.entries(settings.site).map(([k, v]) => ({ key: k, name: `MODULE_MOORHEN_${k}`, ...v })) : [];
  const keyTable = useSortedRows(keyRows, {
    name: { value: r => r.name, type: 'text' },
    set: { value: r => (r.set ? 'yes' : 'no'), type: 'text' },
    note: { value: r => r.note, type: 'text' }
  }, { rememberAs: `${ID}.settings.siteKeys` });

  if (error) return <div style={errorStyle}>{error}</div>;
  if (!settings) return <div>Loading...</div>;
  const value = draft || settings.defaultChannel;

  const save = async () => {
    setMessage('');
    try {
      const res = await api.put(`/${ID}/admin/settings`, { defaultChannel: value });
      setSettings(res.data);
      resetDraft();
      setMessage('Saved.');
    } catch (err) {
      setMessage(errorText(err));
    }
  };

  const folders = foldersDraft !== null && !readOnly ? foldersDraft : settings.folders.roots.join('\n');
  const library = libraryDraft !== null && !readOnly ? libraryDraft : settings.folders.monomerLibrary;
  const changed = foldersDraft !== null || libraryDraft !== null;
  const discardFolders = () => { resetFolders(); resetLibrary(); setFolderMessage(''); };
  // Only what was changed is sent, so the other one stays on core's .env.
  const saveFolders = async () => {
    setFolderMessage('');
    const body = {};
    if (foldersDraft !== null) body.roots = foldersDraft.split('\n').map(s => s.trim()).filter(Boolean);
    if (libraryDraft !== null) body.monomerLibrary = libraryDraft.trim();
    try {
      const res = await api.put(`/${ID}/admin/settings`, body);
      setSettings(res.data);
      resetFolders();
      resetLibrary();
      setFolderMessage('Saved.');
      onSaved();
    } catch (err) {
      setFolderMessage(errorText(err));
    }
  };

  return (
    <div>
      <div style={sectionTitleStyle}>
        Facility settings <HelpIcon module={ID} page="admin" label="Facility settings" />
      </div>
      <div style={{ margin: '0 0 14px' }}>
        <label htmlFor="moorhen-default-channel" style={labelStyle}>
          <HelpTip module={ID} tab="admin" tipKey="default-build" anchor="default-build">Default build</HelpTip>
        </label>
        <select id="moorhen-default-channel" value={value} onChange={e => setDraft(e.target.value)} disabled={!!readOnly} style={{ fontSize: '13px' }}>
          {settings.channels.map(c => <option key={c.key} value={c.key}>{c.label}{c.version ? ` (${c.version})` : ' (not installed)'}</option>)}
        </select>
        {readOnly
          ? <span style={{ ...textStyle, marginLeft: '8px', fontSize: '13px' }}>{readOnly}</span>
          : <button type="button" style={{ ...buttonStyle, marginLeft: '8px' }} onClick={save}>Save</button>}
        {message && <span style={{ marginLeft: '10px', fontSize: '13px' }}>{message}</span>}
      </div>
      <div style={{ margin: '0 0 14px', maxWidth: '560px' }}>
        <label htmlFor="moorhen-site-folders" style={{ ...labelStyle, display: 'block', marginBottom: '4px' }}>
          <HelpTip module={ID} tab="admin" tipKey="site-folders" anchor="site-folders">Folders for everyone</HelpTip> (one per line; ~ is each user's own home)
        </label>
        <textarea
          id="moorhen-site-folders"
          rows={4}
          value={folders}
          onChange={e => setFoldersDraft(e.target.value)}
          readOnly={!!readOnly}
          style={{ width: '100%', fontFamily: 'monospace', fontSize: '13px' }}
        />
        <label htmlFor="moorhen-monomer-library" style={{ ...labelStyle, display: 'block', margin: '8px 0 4px' }}>
          <HelpTip module={ID} tab="admin" tipKey="monomer-library" anchor="monomer-library">CCP4 monomer library folder</HelpTip>
        </label>
        <input
          id="moorhen-monomer-library"
          type="text"
          value={library}
          onChange={e => setLibraryDraft(e.target.value)}
          readOnly={!!readOnly}
          style={{ width: '100%', fontFamily: 'monospace', fontSize: '13px' }}
        />
        {!readOnly && (
          <div style={{ marginTop: '6px' }}>
            <button type="button" style={buttonStyle} onClick={saveFolders} disabled={!changed}>Save folders</button>
            {changed && <button type="button" style={{ ...secondaryButtonStyle, marginLeft: '6px' }} onClick={discardFolders}>Discard changes</button>}
            {folderMessage && <span style={{ marginLeft: '10px', fontSize: '13px' }}>{folderMessage}</span>}
          </div>
        )}
      </div>
      <p style={textStyle}>
        <HelpTip module={ID} tab="admin" tipKey="site-settings" anchor="site-settings">Site configuration</HelpTip>. The file helper path is set by the server administrator in core's .env; for the two folder settings the value in .env counts until one is saved above.
      </p>
      <table style={{ ...tableStyle, maxWidth: '760px' }}>
        <thead>
          <tr>
            <SortHeader table={keyTable} column="name" style={thStyle}>Key</SortHeader>
            <SortHeader table={keyTable} column="set" style={thStyle}>Set</SortHeader>
            <SortHeader table={keyTable} column="note" style={thStyle}>State</SortHeader>
          </tr>
        </thead>
        <tbody>
          {keyTable.rows.map(r => (
            <tr key={r.key}>
              <td style={tdStyle}><code>{r.name}</code></td>
              <td style={tdStyle}>{r.set ? 'yes' : 'no'}</td>
              <td style={{ ...tdStyle, color: r.ok ? C.ink : C.danger }}>{r.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SettingsTab({ coreApi }) {
  const { api } = coreApi;
  const access = coreApi.useModuleAccess(ID);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.get(`/${ID}/status`).then(res => setStatus(res.data)).catch(err => setError(errorText(err)));
  }, [api]);
  useEffect(load, [load]);

  if (error) return <div style={errorStyle}>{error}</div>;
  if (!status || access.loading) return <div>Loading...</div>;
  const isAdmin = access.pages === null || access.pages.includes('admin');
  // Why the page cannot change anything ('' when it can): "view as", or
  // read-only access to that page on core's Access page.
  const noteFor = key => (status.readOnly ? READ_ONLY : canWrite(access, key) ? '' : NO_WRITE);

  return (
    <div>
      <PersonalSettings coreApi={coreApi} status={status} onSaved={load} readOnlyNote={noteFor('view')} />
      <GoneProjects coreApi={coreApi} />
      {isAdmin && <FacilitySettings coreApi={coreApi} readOnly={noteFor('admin')} onSaved={load} />}
    </div>
  );
}

export default SettingsTab;
