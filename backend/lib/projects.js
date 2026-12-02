// Moorhen works inside a project (core's ProjectTabs; Science provides the
// projects). The server checks every open and save with coreApi.projects:
// read access to open Moorhen in a project, write access to save from it.
function available(api) {
  return !!(api.projects && typeof api.projects.available === 'function' && api.projects.available());
}

async function access(api, user, projectId) {
  if (!Number.isInteger(projectId) || projectId <= 0 || !available(api)) return { canRead: false, canWrite: false };
  const a = await api.projects.access(user, projectId);
  return { canRead: !!(a && a.ok && a.can_read), canWrite: !!(a && a.ok && a.can_write), project: a && a.project };
}

// Records that belong to the project (sessions opened, models saved). Kept
// in this module's own tables (moorhen_sessions, moorhen_saves) with their
// project id; how they also reach the project's own lists (core events,
// Science items) is filled in once mff-core and mff-science have answered.
async function sessionOpened(_api, _user, _info) {
  return undefined;
}

async function saveRecorded(_api, _user, _info) {
  return undefined;
}

module.exports = { available, access, sessionOpened, saveRecorded };
