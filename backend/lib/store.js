// This module's own database access (tables in ../db/schema.sql).
async function withConn(pool, fn) {
  let conn;
  try {
    conn = await pool.getConnection();
    return await fn(conn);
  } finally {
    if (conn) conn.release();
  }
}

const DEFAULT_MONOMERS = process.env.CLIBD_MON || '<ccp4-folder>/lib/data/monomers';
const DEFAULTS = { default_channel: 'stable', extra_roots: '[]', monomer_library: DEFAULT_MONOMERS };

// Settings are read on every viewer request (monomer files included), so a
// short cache; saving clears it.
let cached = null;
const CACHE_MS = 10 * 1000;

async function getSettings(pool) {
  if (cached && cached.at > Date.now() - CACHE_MS) return cached.value;
  const rows = await withConn(pool, c => c.query('SELECT setting_key, setting_value FROM moorhen_settings'));
  const map = { ...DEFAULTS };
  for (const r of rows) map[r.setting_key] = r.setting_value;
  let extraRoots = [];
  try {
    const parsed = JSON.parse(map.extra_roots);
    if (Array.isArray(parsed)) extraRoots = parsed.filter(p => typeof p === 'string');
  } catch (_) {
    extraRoots = [];
  }
  const value = {
    defaultChannel: map.default_channel === 'dev' ? 'dev' : 'stable',
    extraRoots,
    monomerLibrary: map.monomer_library || DEFAULT_MONOMERS
  };
  cached = { at: Date.now(), value };
  return value;
}

async function saveSettings(pool, { defaultChannel, extraRoots, monomerLibrary }, userId) {
  cached = null;
  await withConn(pool, async c => {
    const put = (k, v) => c.query(
      'INSERT INTO moorhen_settings (setting_key, setting_value, updated_by) VALUES (?, ?, ?) ' +
      'ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)',
      [k, v, userId]
    );
    await put('default_channel', defaultChannel);
    await put('extra_roots', JSON.stringify(extraRoots));
    await put('monomer_library', monomerLibrary);
  });
  cached = null;
}

async function getUnixName(pool, userId) {
  const rows = await withConn(pool, c => c.query('SELECT unix_name FROM moorhen_unix_accounts WHERE user_id = ?', [userId]));
  return rows.length ? rows[0].unix_name : null;
}

async function listLinks(pool) {
  return withConn(pool, c => c.query('SELECT user_id, unix_name, linked_by, linked_at FROM moorhen_unix_accounts'));
}

async function setLink(pool, userId, unixName, byUserId) {
  await withConn(pool, c => c.query(
    'INSERT INTO moorhen_unix_accounts (user_id, unix_name, linked_by) VALUES (?, ?, ?) ' +
    'ON DUPLICATE KEY UPDATE unix_name = VALUES(unix_name), linked_by = VALUES(linked_by), linked_at = CURRENT_TIMESTAMP',
    [userId, unixName, byUserId]
  ));
}

async function removeLink(pool, userId) {
  await withConn(pool, c => c.query('DELETE FROM moorhen_unix_accounts WHERE user_id = ?', [userId]));
}

async function recordSave(pool, row) {
  await withConn(pool, c => c.query(
    'INSERT INTO moorhen_saves (user_id, unix_name, root_key, file_path, size_bytes, channel) VALUES (?, ?, ?, ?, ?, ?)',
    [row.userId, row.unixName, row.rootKey, row.filePath, row.size, row.channel]
  ));
}

async function listSaves(pool, userId) {
  return withConn(pool, c => c.query(
    'SELECT id, root_key, file_path, size_bytes, channel, created_at FROM moorhen_saves WHERE user_id = ? ORDER BY created_at DESC LIMIT 500',
    [userId]
  ));
}

async function getState(pool, userId, key) {
  const rows = await withConn(pool, c => c.query(
    'SELECT state_value FROM moorhen_user_state WHERE user_id = ? AND state_key = ?', [userId, key]
  ));
  if (!rows.length) return null;
  try {
    return JSON.parse(rows[0].state_value);
  } catch (_) {
    return null;
  }
}

async function setState(pool, userId, key, value) {
  await withConn(pool, c => c.query(
    'INSERT INTO moorhen_user_state (user_id, state_key, state_value) VALUES (?, ?, ?) ' +
    'ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)',
    [userId, key, JSON.stringify(value)]
  ));
}

module.exports = {
  DEFAULT_MONOMERS, getSettings, saveSettings, getUnixName, listLinks, setLink, removeLink,
  recordSave, listSaves, getState, setState
};
