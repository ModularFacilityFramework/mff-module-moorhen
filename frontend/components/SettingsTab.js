// Settings tab.
//  - Everyone with Moorhen: which build they use (Stable or the facility
//    default, or Dev), kept per user through core's page state.
//  - Page `admin` only: the default build, the server folders Moorhen opens
//    from ("~" = each user's own home), the CCP4 monomer library, and the
//    state of the file helper that runs as each user.
import React, { useCallback, useEffect, useState } from 'react';
import manifest from '../../module.manifest.json';
import { BUILD_KEY } from './MoorhenTab';
import { textStyle, buttonStyle, secondaryButtonStyle, errorStyle, labelStyle, warnStyle, errorText } from './styles';

const ID = manifest.id;
const isDraft = v => v === null || (v && typeof v.defaultChannel === 'string' && typeof v.roots === 'string' && typeof v.monomerLibrary === 'string');

function PersonalSettings({ coreApi, status }) {
  const [build, setBuild] = coreApi.usePageState(BUILD_KEY, '', ['', 'stable', 'dev']);
  const def = status.channels.find(c => c.key === status.defaultChannel) || {};
  return (
    <div style={{ marginBottom: '24px' }}>
      <label htmlFor="moorhen-build" style={labelStyle}>Moorhen build you use</label>
      <select id="moorhen-build" value={build} onChange={e => setBuild(e.target.value)} style={{ fontSize: '13px' }}>
        <option value="">Facility default ({def.label} {def.version})</option>
        {status.channels.filter(c => c.installed).map(c => <option key={c.key} value={c.key}>{c.label} ({c.version})</option>)}
      </select>
      <p style={textStyle}>
        Server files are opened and saved as your server account{status.account ? ` (${status.account})` : ''}.
        {!status.serverFiles.ok && ` Not available now: ${status.serverFiles.reason}`}
      </p>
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
  const [draft, setDraft, resetDraft] = usePageState(`${ID}.settings.draft`, null, isDraft);

  const load = useCallback(() => {
    api.get(`/${ID}/admin/settings`).then(res => setSettings(res.data)).catch(err => setError(errorText(err)));
  }, [api]);
  useEffect(load, [load]);

  if (error) return <div style={errorStyle}>{error}</div>;
  if (!settings) return <div>Loading...</div>;

  const form = draft || { defaultChannel: settings.defaultChannel, roots: settings.roots.join('\n'), monomerLibrary: settings.monomerLibrary };
  const setForm = patch => setDraft({ ...form, ...patch });

  const save = async () => {
    setMessage('');
    try {
      const res = await api.put(`/${ID}/admin/settings`, {
        defaultChannel: form.defaultChannel,
        roots: form.roots.split('\n').map(s => s.trim()).filter(Boolean),
        monomerLibrary: form.monomerLibrary.trim()
      });
      setSettings({ ...settings, ...res.data });
      resetDraft();
      setMessage('Saved.');
    } catch (err) {
      setMessage(errorText(err));
    }
  };

  return (
    <div>
      <h4 style={{ marginTop: 0 }}>Facility settings</h4>
      {!settings.helper.installed && <div style={warnStyle}>{settings.helper.reason} Server files cannot be opened until it is installed (see the module README).</div>}
      {!settings.appsOrigin && <div style={warnStyle}>MFF's apps address (APPS_ORIGIN) is not set up: Moorhen cannot open.</div>}

      <div style={{ margin: '14px 0' }}>
        <label htmlFor="moorhen-default-channel" style={labelStyle}>Default build</label>
        <select id="moorhen-default-channel" value={form.defaultChannel} onChange={e => setForm({ defaultChannel: e.target.value })} style={{ fontSize: '13px' }}>
          {settings.channels.map(c => <option key={c.key} value={c.key}>{c.label}{c.version ? ` (${c.version})` : ' (not installed)'}</option>)}
        </select>
      </div>

      <div style={{ margin: '14px 0' }}>
        <label htmlFor="moorhen-roots" style={{ ...labelStyle, display: 'block', marginBottom: '4px' }}>
          Server folders Moorhen opens from (one per line; ~ = each user's own home)
        </label>
        <textarea
          id="moorhen-roots"
          rows={4}
          value={form.roots}
          placeholder={settings.defaultRoots.join('\n')}
          onChange={e => setForm({ roots: e.target.value })}
          style={{ width: '100%', maxWidth: '560px', fontFamily: 'monospace', fontSize: '13px' }}
        />
        <p style={textStyle}>Each user goes into these as far as their own server account may: the server decides.</p>
      </div>

      <div style={{ margin: '14px 0' }}>
        <label htmlFor="moorhen-monomers" style={{ ...labelStyle, display: 'block', marginBottom: '4px' }}>
          CCP4 monomer library folder (ligand restraints)
        </label>
        <input
          id="moorhen-monomers"
          type="text"
          value={form.monomerLibrary}
          placeholder={settings.monomerLibraryDefault}
          onChange={e => setForm({ monomerLibrary: e.target.value })}
          spellCheck={false}
          style={{ width: '100%', maxWidth: '560px', fontFamily: 'monospace', fontSize: '13px' }}
        />
        <p style={textStyle}>{settings.monomerLibraryFound ? 'Found.' : 'Not found: Moorhen uses only its bundled monomers.'} Empty means {settings.monomerLibraryDefault}.</p>
      </div>

      <button type="button" style={buttonStyle} onClick={save}>Save settings</button>
      {draft && <button type="button" style={{ ...secondaryButtonStyle, marginLeft: '6px' }} onClick={resetDraft}>Discard changes</button>}
      {message && <span style={{ marginLeft: '10px', fontSize: '13px' }}>{message}</span>}
    </div>
  );
}

function SettingsTab({ coreApi }) {
  const { api } = coreApi;
  const access = coreApi.useModuleAccess(ID);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/${ID}/status`).then(res => setStatus(res.data)).catch(err => setError(errorText(err)));
  }, [api]);

  if (error) return <div style={errorStyle}>{error}</div>;
  if (!status || access.loading) return <div>Loading...</div>;
  const isAdmin = access.pages === null || access.pages.includes('admin');

  return (
    <div>
      <PersonalSettings coreApi={coreApi} status={status} />
      {isAdmin && <FacilitySettings coreApi={coreApi} />}
    </div>
  );
}

export default SettingsTab;
