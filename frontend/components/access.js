// Core v0.1.329 page levels: read or write on each page, set on core's Access
// page only. An older core has no canWrite: everyone with the page may write.
export function canWrite(access, pageKey) {
  return !access || typeof access.canWrite !== 'function' || access.canWrite(pageKey) !== false;
}

export const NO_WRITE = 'Read-only: your access to Moorhen lets you look but not change anything.';
