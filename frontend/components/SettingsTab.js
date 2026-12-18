// Settings tab.
//  - Everyone with Moorhen: the build they use (facility default, Stable or
//    Dev; core's page state) and their own extra server folders.
//  - Page `admin`: the facility's default build, and what the site has
//    configured in core's .env (MODULE_MOORHEN_*), read-only here.
import React, { useCallback, useEffect, useState } from 'react';
import manifest from '../../module.manifest.json';
import { BUILD_KEY } from './MoorhenTab';
import { canWrite, NO_WRITE } from './access';
import { errorText } from './errorText';

const ID = manifest.id;
const READ_ONLY = 'Read-only while viewing as someone else.';

function PersonalSettings({ coreApi, status, onSaved, readOnlyNote }) {
  const { api, usePageState } = coreApi;
  const { HelpTip } = coreApi.ui;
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
      <div className="mff-field">
        <label htmlFor="moorhen-build" className="mff-label">
          <HelpTip module={ID} tab={ID} tipKey="build" anchor="build">Moorhen build you use</HelpTip>
        </label>
        <select id="moorhen-build" className="mff-input" value={build} onChange={e => setBuild(e.target.value)}>
          <option value="">Facility default ({def.label} {def.version})</option>
          {status.channels.filter(c => c.installed).map(c => <option key={c.key} value={c.key}>{c.label} ({c.version})</option>)}
        </select>
      </div>
      <p className="mff-muted">
        Server files are opened and saved as your server account{status.account ? ` (${status.account})` : ''}.
        {!status.serverFiles.ok && ` Not available now: ${status.serverFiles.reason}`}
      </p>
      <p className="mff-muted">Folders for everyone: {status.siteFolders.length ? status.siteFolders.join(', ') : 'none configured'}.</p>
      <label htmlFor="moorhen-my-folders" className="mff-label" style={{ display: 'block' }}>
        <HelpTip module={ID} tab={ID} tipKey="my-folders" anchor="my-folders">Your own extra folders</HelpTip> (one absolute path per line)
      </label>
      <textarea
        id="moorhen-my-folders"
        className="mff-input mff-mono"
        rows={3}
        value={folders}
        onChange={e => setDraft(e.target.value)}
        readOnly={!!readOnlyNote}
        style={{ width: '100%', maxWidth: '560px' }}
      />
      {readOnlyNote ? (
        <p className="mff-muted">{readOnlyNote}</p>
      ) : (
        <div className="mff-toolbar">
          <button type="button" className="mff-btn mff-btn-primary" onClick={save}>Save my folders</button>
          {draft !== null && <button type="button" className="mff-btn" onClick={resetDraft}>Discard changes</button>}
          {message && <span className="mff-hint">{message}</span>}
        </div>
      )}
      {status.help && (
        <p className="mff-muted">
          <a href={status.help.path}>Moorhen documentation</a>
          {' '}(copy of {status.help.source} taken {coreApi.dates.formatDate(status.help.fetchedAt)})
        </p>
      )}
    </div>
  );
}

// The user's own Moorhen work in projects they can no longer open: shown
// as "project deleted" (or no longer shared), never removed; files untouched.
function GoneProjects({ coreApi }) {
  const { api, useSortedRows, useSearchedRows, dates } = coreApi;
  const { SortHeader, SearchBox, HelpIcon, HelpTip } = coreApi.ui;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/${ID}/my/gone-projects`).then(res => setData(res.data)).catch(err => setError(errorText(err)));
  }, [api]);
  const rows = data ? data.rows : [];
  const search = useSearchedRows(rows, { rememberAs: `${ID}.settings.goneProjects` });
  const table = useSortedRows(search.rows, {
    project: { value: r => r.projectId, type: 'number' },
    kind: { value: r => r.kind, type: 'text' },
    detail: { value: r => r.detail, type: 'text' },
    date: { value: r => r.date, type: 'date' }
  }, { rememberAs: `${ID}.settings.goneProjects`, defaultSort: { column: 'date', direction: 'desc' } });

  if (error) return <div className="mff-error">{error}</div>;
  if (!data || rows.length === 0) return null;
  return (
    <div style={{ marginBottom: '28px' }}>
      <div className="mff-box-title">
        Your Moorhen work in projects that are gone <HelpIcon module={ID} page={ID} anchor="gone-projects" label="Projects that are gone" />
      </div>
      <p className="mff-muted">
        These projects were deleted, or are no longer shared with you. Your files on the server are untouched; Moorhen keeps these records for you.
      </p>
      <SearchBox search={search} placeholder="Search your Moorhen work in projects that are gone" />
      <div className="mff-table-wrap" style={{ maxWidth: '980px' }}>
      <table className="mff-table">
        <thead>
          <tr>
            <SortHeader table={table} column="project" label="Project"><HelpTip module={ID} tab={ID} tipKey="gone.project" anchor="gone-projects">Project</HelpTip></SortHeader>
            <SortHeader table={table} column="kind" label="What"><HelpTip module={ID} tab={ID} tipKey="gone.what" anchor="gone-projects">What</HelpTip></SortHeader>
            <SortHeader table={table} column="detail" label="Details"><HelpTip module={ID} tab={ID} tipKey="gone.details" anchor="gone-projects">Details</HelpTip></SortHeader>
            <SortHeader table={table} column="date" label="Date"><HelpTip module={ID} tab={ID} tipKey="gone.date" anchor="gone-projects">Date</HelpTip></SortHeader>
          </tr>
        </thead>
        <tbody>
          {table.rows.map(r => (
            <tr key={r.key}>
              <td>#{r.projectId} <span className="mff-danger-text">(project deleted)</span></td>
              <td>{r.kind}</td>
              <td style={{ wordBreak: 'break-all' }}>{r.detail}</td>
              <td>{dates.formatDateTime(r.date)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function FacilitySettings({ coreApi, readOnly }) {
  const { api, usePageState, useSortedRows } = coreApi;
  const { SortHeader, HelpIcon, HelpTip } = coreApi.ui;
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft, resetDraft] = usePageState(`${ID}.settings.defaultBuild`, null, v => v === null || v === 'stable' || v === 'dev');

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

  if (error) return <div className="mff-error">{error}</div>;
  if (!settings) return <div className="mff-loading">Loading...</div>;
  const value = draft || settings.defaultChannel;

  const save = async () => {
    setMessage('');
    try {
      const res = await api.put(`/${ID}/admin/settings`, { defaultChannel: value });
      setSettings({ ...settings, ...res.data });
      resetDraft();
      setMessage('Saved.');
    } catch (err) {
      setMessage(errorText(err));
    }
  };

  return (
    <div>
      <div className="mff-box-title">
        Facility settings <HelpIcon module={ID} page="admin" label="Facility settings" />
      </div>
      <div className="mff-field">
        <label htmlFor="moorhen-default-channel" className="mff-label">
          <HelpTip module={ID} tab="admin" tipKey="default-build" anchor="default-build">Default build</HelpTip>
        </label>
        <select id="moorhen-default-channel" className="mff-input" value={value} onChange={e => setDraft(e.target.value)} disabled={!!readOnly}>
          {settings.channels.map(c => <option key={c.key} value={c.key}>{c.label}{c.version ? ` (${c.version})` : ' (not installed)'}</option>)}
        </select>
        {readOnly
          ? <span className="mff-muted">{readOnly}</span>
          : <button type="button" className="mff-btn mff-btn-primary" onClick={save}>Save</button>}
        {message && <span className="mff-hint">{message}</span>}
      </div>
      <p className="mff-muted">
        <HelpTip module={ID} tab="admin" tipKey="site-settings" anchor="site-settings">Site configuration</HelpTip>, set by the server administrator in core's .env (keys MODULE_MOORHEN_*), read-only here.
      </p>
      <div className="mff-table-wrap" style={{ maxWidth: '760px' }}>
      <table className="mff-table">
        <thead>
          <tr>
            <SortHeader table={keyTable} column="name">Key</SortHeader>
            <SortHeader table={keyTable} column="set">Set</SortHeader>
            <SortHeader table={keyTable} column="note">State</SortHeader>
          </tr>
        </thead>
        <tbody>
          {keyTable.rows.map(r => (
            <tr key={r.key}>
              <td><code>{r.name}</code></td>
              <td>{r.set ? 'yes' : 'no'}</td>
              <td className={r.ok ? undefined : 'mff-danger-text'}>{r.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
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

  if (error) return <div className="mff-error">{error}</div>;
  if (!status || access.loading) return <div className="mff-loading">Loading...</div>;
  const isAdmin = access.pages === null || access.pages.includes('admin');
  // Why the page cannot change anything ('' when it can): "view as", or
  // read-only access to that page on core's Access page.
  const noteFor = key => (status.readOnly ? READ_ONLY : canWrite(access, key) ? '' : NO_WRITE);

  return (
    <div>
      <PersonalSettings coreApi={coreApi} status={status} onSaved={load} readOnlyNote={noteFor('view')} />
      <GoneProjects coreApi={coreApi} />
      {isAdmin && <FacilitySettings coreApi={coreApi} readOnly={noteFor('admin')} />}
    </div>
  );
}

export default SettingsTab;
