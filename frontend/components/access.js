// Page levels (read or write on each page) are set on core's Access page only.
export function canWrite(access, pageKey) {
  return access.canWrite(pageKey) !== false;
}

export const NO_WRITE = 'Read-only: your access to Moorhen lets you look but not change anything.';
