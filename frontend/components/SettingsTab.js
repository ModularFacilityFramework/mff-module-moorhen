// Settings tab.
//  - Everyone with Moorhen: the build they use (facility default, Stable or
//    Dev; core's page state) and their own extra server folders.
//  - Page `admin`: the facility's default build, and what the site has
//    configured in core's .env (MODULE_MOORHEN_*), read-only here.
import React, { useCallback, useEffect, useState } from 'react';
import manifest from '../../module.manifest.json';
import { BUILD_KEY } from './MoorhenTab';
import { textStyle, buttonStyle, secondaryButtonStyle, errorStyle, labelStyle, tableStyle, thStyle, tdStyle, errorText } from './styles';

const ID = manifest.id;

function PersonalSettings({ coreApi, status, onSaved }) {
  const { api, usePageState } = coreApi;
  const [build, setBuild] = usePageState(BUILD_KEY, '', ['', 'stable', 'dev']);
  const [draft, setDraft, resetDraft] = usePageState(`${ID}.settings.myFolders`, null, v => v === null || typeof v === 'string');
  const [message, setMessage] = useState('');
  const def = status.channels.find(c => c.key === status.defaultChannel) || {};
  const folders = draft !== null ? draft : status.myFolders.join('\n');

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
        <label htmlFor="moorhen-build" style={labelStyle}>Moorhen build you use</label>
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
        Your own extra folders (one absolute path per line)
      </label>
      <textarea
        id="moorhen-my-folders"
        rows={3}
        value={folders}
        onChange={e => setDraft(e.target.value)}
        style={{ width: '100%', maxWidth: '560px', fontFamily: 'monospace', fontSize: '13px' }}
      />
      <div style={{ marginTop: '6px' }}>
        <button type="button" style={buttonStyle} onClick={save}>Save my folders</button>
        {draft !== null && <button type="button" style={{ ...secondaryButtonStyle, marginLeft: '6px' }} onClick={resetDraft}>Discard changes</button>}
        {message && <span style={{ marginLeft: '10px', fontSize: '13px' }}>{message}</span>}
      </div>
      {status.help && (
        <p style={textStyle}>
          <a href={status.help.path} target="_blank" rel="noopener noreferrer" style={{ color: '#007bff' }}>Moorhen documentation</a>
          {' '}(copy of {status.help.source} taken {coreApi.dates ? coreApi.dates.formatDate(status.help.fetchedAt) : ''})
        </p>
      )}
    </div>
  );
}

function FacilitySettings({ coreApi }) {
  const { api, usePageState } = coreApi;
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft, resetDraft] = usePageState(`${ID}.settings.defaultBuild`, null, v => v === null || v === 'stable' || v === 'dev');

  const load = useCallback(() => {
    api.get(`/${ID}/admin/settings`).then(res => setSettings(res.data)).catch(err => setError(errorText(err)));
  }, [api]);
  useEffect(load, [load]);

  if (error) return <div style={errorStyle}>{error}</div>;
  if (!settings) return <div>Loading...</div>;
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

  const keys = Object.entries(settings.site);
  return (
    <div>
      <h4 style={{ marginTop: 0 }}>Facility settings</h4>
      <div style={{ margin: '0 0 14px' }}>
        <label htmlFor="moorhen-default-channel" style={labelStyle}>Default build</label>
        <select id="moorhen-default-channel" value={value} onChange={e => setDraft(e.target.value)} style={{ fontSize: '13px' }}>
          {settings.channels.map(c => <option key={c.key} value={c.key}>{c.label}{c.version ? ` (${c.version})` : ' (not installed)'}</option>)}
        </select>
        <button type="button" style={{ ...buttonStyle, marginLeft: '8px' }} onClick={save}>Save</button>
        {message && <span style={{ marginLeft: '10px', fontSize: '13px' }}>{message}</span>}
      </div>
      <p style={textStyle}>
        Site configuration, set by the server administrator in core's .env (keys MODULE_MOORHEN_*), read-only here.
        {!settings.appsOrigin && ' MFF\'s apps address (APPS_ORIGIN) is not set up: Moorhen cannot open.'}
      </p>
      <table style={{ ...tableStyle, maxWidth: '760px' }}>
        <thead>
          <tr><th style={thStyle}>Key</th><th style={thStyle}>Set</th><th style={thStyle}>State</th></tr>
        </thead>
        <tbody>
          {keys.map(([k, v]) => (
            <tr key={k}>
              <td style={tdStyle}><code>MODULE_MOORHEN_{k}</code></td>
              <td style={tdStyle}>{v.set ? 'yes' : 'no'}</td>
              <td style={{ ...tdStyle, color: v.ok ? '#333' : '#dc3545' }}>{v.note}</td>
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

  return (
    <div>
      <PersonalSettings coreApi={coreApi} status={status} onSaved={load} />
      {isAdmin && <FacilitySettings coreApi={coreApi} />}
    </div>
  );
}

export default SettingsTab;
