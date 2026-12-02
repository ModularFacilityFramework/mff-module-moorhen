// Settings (page `admin`): the default Moorhen build, the extra server
// folders users may browse, and which Unix account each MFF user's server
// files are checked as. Only administrators set the Unix link: an MFF
// username proves nothing about a Unix account.
import React, { useCallback, useEffect, useState } from 'react';
import manifest from '../../module.manifest.json';
import {
  tableStyle, thStyle, tdStyle, textStyle, buttonStyle, secondaryButtonStyle, linkButtonStyle,
  errorStyle, labelStyle, warnStyle, errorText
} from './styles';

const ID = manifest.id;
const isDraft = v => v === null || (v && typeof v.defaultChannel === 'string' && typeof v.extraRoots === 'string' && typeof v.monomerLibrary === 'string');

function SettingsTab({ coreApi }) {
  const { api, usePageState, useSortedRows, dates } = coreApi;
  const { SortHeader } = coreApi.ui;
  const [settings, setSettings] = useState(null);
  const [accounts, setAccounts] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft, resetDraft] = usePageState(`${ID}.settings.draft`, null, isDraft);
  const [linkDrafts, setLinkDrafts] = usePageState(`${ID}.settings.linkDrafts`, {}, v => v && typeof v === 'object' && !Array.isArray(v));
  const [userFilter, setUserFilter] = usePageState(`${ID}.settings.userFilter`, '', v => typeof v === 'string');
  const [rowError, setRowError] = useState({});

  const loadAll = useCallback(() => {
    api.get(`/${ID}/admin/settings`).then(res => setSettings(res.data)).catch(err => setError(errorText(err)));
    api.get(`/${ID}/admin/accounts`).then(res => setAccounts(res.data)).catch(err => setError(errorText(err)));
  }, [api]);
  useEffect(loadAll, [loadAll]);

  const needle = userFilter.trim().toLowerCase();
  const shown = (accounts || []).filter(a => !needle
    || a.username.toLowerCase().includes(needle)
    || (a.name || '').toLowerCase().includes(needle)
    || (a.unixName || '').toLowerCase().includes(needle));
  const table = useSortedRows(shown, {
    user: { value: a => `${a.name} ${a.username}`, type: 'text' },
    status: { value: a => a.status, type: 'text' },
    unix: { value: a => a.unixName, type: 'text' },
    linked: { value: a => a.linkedAt, type: 'date' }
  }, { rememberAs: `${ID}.settings.accounts`, defaultSort: { column: 'user', direction: 'asc' } });

  if (error) return <div style={errorStyle}>{error}</div>;
  if (!settings || !accounts) return <div>Loading...</div>;

  const form = draft || { defaultChannel: settings.defaultChannel, extraRoots: settings.extraRoots.join('\n'), monomerLibrary: settings.monomerLibrary };
  const setForm = patch => setDraft({ ...form, ...patch });

  const saveSettings = async () => {
    setMessage('');
    try {
      const res = await api.put(`/${ID}/admin/settings`, {
        defaultChannel: form.defaultChannel,
        extraRoots: form.extraRoots.split('\n').map(s => s.trim()).filter(Boolean),
        monomerLibrary: form.monomerLibrary.trim()
      });
      setSettings({ ...settings, ...res.data });
      resetDraft();
      setMessage('Saved.');
    } catch (err) {
      setMessage(errorText(err));
    }
  };

  const linkValue = a => (Object.prototype.hasOwnProperty.call(linkDrafts, a.userId) ? linkDrafts[a.userId] : (a.unixName || ''));
  const setLinkValue = (a, v) => setLinkDrafts(prev => ({ ...prev, [a.userId]: v }));
  const clearLinkDraft = a => setLinkDrafts(prev => {
    const next = { ...prev };
    delete next[a.userId];
    return next;
  });

  const saveLink = async a => {
    setRowError(prev => ({ ...prev, [a.userId]: '' }));
    const unixName = linkValue(a).trim();
    try {
      if (!unixName) await api.delete(`/${ID}/admin/accounts/${a.userId}`);
      else await api.put(`/${ID}/admin/accounts/${a.userId}`, { unixName });
      clearLinkDraft(a);
      const res = await api.get(`/${ID}/admin/accounts`);
      setAccounts(res.data);
    } catch (err) {
      setRowError(prev => ({ ...prev, [a.userId]: errorText(err) }));
    }
  };

  return (
    <div>
      <h4 style={{ marginTop: 0 }}>Moorhen builds</h4>
      <ul style={{ fontSize: '13px' }}>
        {settings.channels.map(c => (
          <li key={c.key}>{c.label}: {c.installed ? `Moorhen ${c.version}` : 'not installed'}</li>
        ))}
      </ul>
      <p style={textStyle}>
        Both are installed from npm with this module (exact versions in its package-lock.json) and served by MFF itself; nothing is loaded from moorhen.org.
      </p>
      {!settings.appsOrigin && (
        <div style={warnStyle}>MFF's apps address (APPS_ORIGIN) is not set up: nobody can open Moorhen until it is.</div>
      )}
      {settings.appsOrigin && <p style={textStyle}>Moorhen runs on the apps address {settings.appsOrigin}.</p>}


      <div style={{ margin: '14px 0' }}>
        <label htmlFor="moorhen-default-channel" style={labelStyle}>Default build for everyone</label>
        <select id="moorhen-default-channel" value={form.defaultChannel} onChange={e => setForm({ defaultChannel: e.target.value })} style={{ fontSize: '13px' }}>
          {settings.channels.map(c => <option key={c.key} value={c.key}>{c.label}{c.version ? ` (${c.version})` : ''}</option>)}
        </select>
        <p style={textStyle}>Each user can still choose the other build on the Moorhen tab.</p>
      </div>

      <div style={{ margin: '14px 0' }}>
        <label htmlFor="moorhen-extra-roots" style={{ ...labelStyle, display: 'block', marginBottom: '4px' }}>
          Extra server folders users may browse (one absolute path per line)
        </label>
        <textarea
          id="moorhen-extra-roots"
          rows={4}
          value={form.extraRoots}
          onChange={e => setForm({ extraRoots: e.target.value })}
          style={{ width: '100%', maxWidth: '560px', fontFamily: 'monospace', fontSize: '13px' }}
        />
        <p style={textStyle}>
          Every linked user may browse their own home folder and these folders. Inside them, each user sees and opens only what their own Unix account may read, and saves only where it may write.
        </p>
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
        <p style={textStyle}>
          {settings.monomerLibraryFound
            ? 'Found. Moorhen reads ligand dictionaries from it.'
            : 'Not found: Moorhen uses only the few monomers bundled with it.'} Empty means the default, {settings.monomerLibraryDefault}.
        </p>
      </div>
      <button type="button" style={buttonStyle} onClick={saveSettings}>Save settings</button>
      {draft && <button type="button" style={{ ...secondaryButtonStyle, marginLeft: '6px' }} onClick={resetDraft}>Discard changes</button>}
      {message && <span style={{ marginLeft: '10px', fontSize: '13px' }}>{message}</span>}

      <h4 style={{ marginTop: '28px' }}>Unix accounts</h4>
      <p style={textStyle}>
        Server files are read and checked as the Unix account linked here. A user with no link cannot browse server folders. The backend reads and writes files as its own account, after checking the linked account's permissions; files saved from Moorhen therefore belong to the backend's account.
      </p>
      <input
        type="search"
        aria-label="Filter users"
        placeholder="Filter users"
        value={userFilter}
        onChange={e => setUserFilter(e.target.value)}
        style={{ fontSize: '13px', padding: '4px 6px', marginBottom: '10px', width: '260px' }}
      />
      <table style={tableStyle}>
        <thead>
          <tr>
            <SortHeader table={table} column="user" label="MFF user" style={thStyle}>MFF user</SortHeader>
            <SortHeader table={table} column="status" style={thStyle}>Status</SortHeader>
            <SortHeader table={table} column="unix" label="Unix account" style={thStyle}>Unix account</SortHeader>
            <SortHeader table={table} column="linked" style={thStyle}>Linked</SortHeader>
            <th style={thStyle}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {table.rows.length === 0 && <tr><td style={tdStyle} colSpan={5}>No users.</td></tr>}
          {table.rows.map(a => {
            const value = linkValue(a);
            const changed = value.trim() !== (a.unixName || '');
            return (
              <tr key={a.userId}>
                <td style={tdStyle}>{a.name ? `${a.name} (${a.username})` : a.username}</td>
                <td style={tdStyle}>{a.status}</td>
                <td style={tdStyle}>
                  <input
                    type="text"
                    aria-label={`Unix account for ${a.username}`}
                    value={value}
                    onChange={e => setLinkValue(a, e.target.value)}
                    style={{ fontSize: '13px', width: '120px' }}
                    spellCheck={false}
                  />
                  {a.unixName && !a.unixAccountFound && <div style={errorStyle}>Not found on this server</div>}
                  {rowError[a.userId] && <div style={errorStyle}>{rowError[a.userId]}</div>}
                </td>
                <td style={tdStyle}>{a.linkedAt && dates ? dates.formatDateTime(a.linkedAt) : ''}</td>
                <td style={tdStyle}>
                  {!a.unixName && !changed && (
                    <button type="button" style={linkButtonStyle} onClick={() => setLinkValue(a, a.username)}>Use "{a.username}"</button>
                  )}
                  {changed && (
                    <>
                      <button type="button" style={{ ...buttonStyle, padding: '4px 10px' }} onClick={() => saveLink(a)}>{value.trim() ? 'Link' : 'Unlink'}</button>
                      <button type="button" style={{ ...linkButtonStyle, marginLeft: '6px' }} onClick={() => clearLinkDraft(a)}>Cancel</button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default SettingsTab;
