// The module's page: its own sub-tab bar (docs/MFF-Core_module-ui-guide.md).
// Tabs follow the pages declared in module.manifest.json, as granted by core
// (Setup -> Preferences -> Access): `view` gives Moorhen and Saved files,
// `admin` gives Settings.
import React from 'react';
import manifest from '../../module.manifest.json';
import ViewerTab from './ViewerTab';
import SavesTab from './SavesTab';
import SettingsTab from './SettingsTab';
import { tabBarStyle, tabStyle, panelStyle } from './styles';

const TABS = [
  { key: 'viewer', label: 'Moorhen', page: 'view', component: ViewerTab },
  { key: 'saves', label: 'Saved files', page: 'view', component: SavesTab },
  { key: 'settings', label: 'Settings', page: 'admin', component: SettingsTab }
];

function Dashboard({ coreApi }) {
  const { usePageState, useModuleAccess } = coreApi;
  const access = useModuleAccess(manifest.id);
  const [activeTab, setActiveTab] = usePageState(`${manifest.id}.page.tab`, 'viewer', TABS.map(t => t.key));

  if (access.loading) return <div style={{ textAlign: 'center', padding: '20px' }}>Loading...</div>;
  const visibleTabs = TABS.filter(t => access.pages === null || access.pages.includes(t.page));
  const current = visibleTabs.find(t => t.key === activeTab) || visibleTabs[0];
  if (!current) return <div style={{ padding: '20px' }}>You do not have access to any part of Moorhen.</div>;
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
      <div style={panelStyle}>
        <Active coreApi={coreApi} />
      </div>
    </div>
  );
}

export default Dashboard;
