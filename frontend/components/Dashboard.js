// The module's page: its own sub-tab bar (docs/MFF-Core_module-ui-guide.md).
// Two tabs: Moorhen (page `view`) and Settings (page `view`: the personal
// build choice; its facility part needs page `admin`).
// Registered as a viewer (core v0.1.275): core puts no padding around the
// page, so Moorhen fills it; Settings keeps core's usual 8 px itself.
import React, { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import manifest from '../../module.manifest.json';
import MoorhenTab from './MoorhenTab';
import SettingsTab from './SettingsTab';
import { tabBarStyle, tabStyle, C } from './styles';

const TABS = [
  { key: 'viewer', label: 'Moorhen', page: 'view', component: MoorhenTab, padding: 0 },
  { key: 'settings', label: 'Settings', page: 'view', component: SettingsTab, padding: '8px' }
];

function Dashboard({ coreApi }) {
  const { usePageState, useModuleAccess } = coreApi;
  const access = useModuleAccess(manifest.id);
  const [activeTab, setActiveTab] = usePageState(`${manifest.id}.page.tab`, 'viewer', TABS.map(t => t.key));
  // Another module sent the user here to open models (/moorhen?open=<id>).
  const [params] = useSearchParams();
  const opening = params.has('open');
  useEffect(() => {
    if (opening && activeTab !== 'viewer') setActiveTab('viewer');
  }, [opening, activeTab, setActiveTab]);

  if (access.loading) return <div style={{ textAlign: 'center', padding: '20px', color: C.ink }}>Loading...</div>;
  const visibleTabs = TABS.filter(t => access.pages === null || access.pages.includes(t.page));
  const current = visibleTabs.find(t => t.key === activeTab) || visibleTabs[0];
  if (!current) return <div style={{ padding: '20px', color: C.ink }}>You do not have access to any part of Moorhen.</div>;
  const Active = current.component;

  return (
    <div>
      <div style={tabBarStyle}>
        {visibleTabs.map(tab => (
          <div key={tab.key} style={tabStyle(tab.key === current.key)} onClick={() => setActiveTab(tab.key)}>
            {tab.label}
          </div>
        ))}
      </div>
      <div style={{ padding: current.padding, color: C.ink }}>
        <Active coreApi={coreApi} />
      </div>
    </div>
  );
}

export default Dashboard;
