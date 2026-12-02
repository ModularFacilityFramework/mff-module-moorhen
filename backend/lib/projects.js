// Moorhen works inside a project (core's ProjectTabs; Science provides the
// projects). The server checks every open and save with coreApi.projects:
// read access to open Moorhen in a project, write access to save from it.
//
// What a project holds from Moorhen is recorded as Science project items
// (mff-science, 02/12/2026: POST /external/projects/:id/items through
// callModuleAsUser, as the user; Science checks write access and shows them
// on the project page and in core's ProjectTabs counts):
//   - item_type "session": a Moorhen window, recorded once it does real work
//     (first server file opened or model saved), not on every visit;
//   - item_type "model": each model saved to the server.
// Core events (coreApi.events) are not in core yet; when they come, actions
// go there (feature-tested), never as both an item and an event.
const LINK = '/moorhen';

function available(api) {
  return !!(api.projects && typeof api.projects.available === 'function' && api.projects.available());
}

async function access(api, user, projectId) {
  if (!Number.isInteger(projectId) || projectId <= 0 || !available(api)) return { canRead: false, canWrite: false };
  const a = await api.projects.access(user, projectId);
  return { canRead: !!(a && a.ok && a.can_read), canWrite: !!(a && a.ok && a.can_write), project: a && a.project };
}

async function addItem(api, userId, projectId, item) {
  if (typeof api.callModuleAsUser !== 'function') return { ok: false, error: 'callModuleAsUser not available' };
  const res = await api.callModuleAsUser(userId, 'science', 'POST', `/external/projects/${projectId}/items`, {
    body: { link: LINK, ...item }
  });
  if (!res.ok) console.warn(`[moorhen] project item not recorded (project ${projectId}, ${item.item_type} ${item.item_id}): ${res.status} ${res.error || res.reason || ''}`);
  return res;
}

function when(api) {
  const now = new Date();
  return api.dates ? api.dates.formatDateTime(now) : '';
}

// The first time a window does real work, it becomes a project item.
async function sessionUsed(api, session, buildLabel) {
  if (session.itemRecorded) return;
  session.itemRecorded = true;
  await addItem(api, session.userId, session.projectId, {
    item_type: 'session',
    item_id: String(session.dbSessionId),
    title: `Moorhen session ${when(api)} (${buildLabel})`.slice(0, 255),
    status: 'used'
  });
}

async function modelSaved(api, session, { saveId, path: filePath }) {
  await addItem(api, session.userId, session.projectId, {
    item_type: 'model',
    item_id: String(saveId),
    title: filePath.length > 255 ? `…${filePath.slice(-254)}` : filePath,
    status: 'saved'
  });
}

module.exports = { available, access, sessionUsed, modelSaved };
