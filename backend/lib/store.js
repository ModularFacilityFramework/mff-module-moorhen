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

const DEFAULTS = { default_channel: 'stable' };

// Settings are read on every viewer request, so a short cache; saving clears it.
let cached = null;
const CACHE_MS = 10 * 1000;

async function getSettings(pool) {
  if (cached && cached.at > Date.now() - CACHE_MS) return cached.value;
  const rows = await withConn(pool, c => c.query('SELECT setting_key, setting_value FROM moorhen_settings'));
  const map = { ...DEFAULTS };
  for (const r of rows) map[r.setting_key] = r.setting_value;
  // roots and monomerLibrary: null while nothing is saved (core's .env then
  // counts, see ./siteConfig.js).
  let roots = null;
  if (typeof map.site_roots === 'string') {
    try {
      const list = JSON.parse(map.site_roots);
      if (Array.isArray(list)) roots = list.filter(r => typeof r === 'string');
    } catch (_) {
      // unreadable: as if nothing was saved
    }
  }
  const value = {
    defaultChannel: map.default_channel === 'dev' ? 'dev' : 'stable',
    roots,
    monomerLibrary: typeof map.monomer_library === 'string' ? map.monomer_library : null
  };
  cached = { at: Date.now(), value };
  return value;
}

// Saves only the settings given (undefined = left as it is).
async function saveSettings(pool, { defaultChannel, roots, monomerLibrary }, userId) {
  const rows = [
    ['default_channel', defaultChannel],
    ['site_roots', roots === undefined ? undefined : JSON.stringify(roots)],
    ['monomer_library', monomerLibrary]
  ].filter(([, v]) => v !== undefined);
  cached = null;
  await withConn(pool, async c => {
    for (const [key, v] of rows) {
      await c.query(
        'INSERT INTO moorhen_settings (setting_key, setting_value, updated_by) VALUES (?, ?, ?) ' +
        'ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)',
        [key, v, userId]
      );
    }
  });
  cached = null;
}

async function recordSession(pool, { userId, projectId, channel }) {
  const r = await withConn(pool, c => c.query(
    'INSERT INTO moorhen_sessions (user_id, project_id, channel) VALUES (?, ?, ?)',
    [userId, projectId, channel]
  ));
  return Number(r.insertId);
}

async function recordSave(pool, row) {
  const r = await withConn(pool, c => c.query(
    'INSERT INTO moorhen_saved_models (session_id, user_id, project_id, account_name, file_path, size_bytes) VALUES (?, ?, ?, ?, ?, ?)',
    [row.sessionId, row.userId, row.projectId, row.accountName, row.filePath, row.size]
  ));
  return Number(r.insertId);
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

// ---- Moorhen backups, per user and project ----
const CHUNK = 1024 * 1024;
const BACKUP_QUOTA = 1024 * 1024 * 1024; // per user and project

async function listBackups(pool, userId, projectId) {
  const rows = await withConn(pool, c => c.query(
    'SELECT meta FROM moorhen_backups WHERE user_id = ? AND project_id = ? ORDER BY updated_at', [userId, projectId]
  ));
  return rows.map(r => JSON.parse(r.meta));
}

async function loadBackup(pool, userId, projectId, serNo) {
  return withConn(pool, async c => {
    const rows = await c.query(
      'SELECT id, meta FROM moorhen_backups WHERE user_id = ? AND project_id = ? AND ser_no = ?', [userId, projectId, String(serNo)]
    );
    if (!rows.length) return null;
    const chunks = await c.query('SELECT data FROM moorhen_backup_chunks WHERE backup_id = ? ORDER BY seq', [rows[0].id]);
    const data = Buffer.concat(chunks.map(ch => Buffer.from(ch.data))).toString('utf8');
    return { ...JSON.parse(rows[0].meta), data };
  });
}

// Saves (or replaces) one backup. `data` is a string; `meta` the other fields.
async function saveBackup(pool, userId, projectId, serNo, meta, data) {
  const buf = Buffer.from(data, 'utf8');
  return withConn(pool, async c => {
    const used = await c.query(
      'SELECT COALESCE(SUM(size_bytes), 0) AS n FROM moorhen_backups WHERE user_id = ? AND project_id = ? AND ser_no <> ?',
      [userId, projectId, String(serNo)]
    );
    if (Number(used[0].n) + buf.length > BACKUP_QUOTA) {
      const err = new Error('Moorhen backups for this project are over 1 GB; remove old ones first.');
      err.quota = true;
      throw err;
    }
    await c.beginTransaction();
    try {
      await c.query(
        'INSERT INTO moorhen_backups (user_id, project_id, ser_no, meta, size_bytes) VALUES (?, ?, ?, ?, ?) ' +
        'ON DUPLICATE KEY UPDATE meta = VALUES(meta), size_bytes = VALUES(size_bytes), updated_at = CURRENT_TIMESTAMP',
        [userId, projectId, String(serNo), JSON.stringify(meta), buf.length]
      );
      const row = await c.query(
        'SELECT id FROM moorhen_backups WHERE user_id = ? AND project_id = ? AND ser_no = ?', [userId, projectId, String(serNo)]
      );
      const id = row[0].id;
      await c.query('DELETE FROM moorhen_backup_chunks WHERE backup_id = ?', [id]);
      for (let i = 0, seq = 0; i < buf.length || seq === 0; i += CHUNK, seq += 1) {
        await c.query('INSERT INTO moorhen_backup_chunks (backup_id, seq, data) VALUES (?, ?, ?)', [id, seq, buf.subarray(i, i + CHUNK)]);
        if (buf.length === 0) break;
      }
      await c.commit();
    } catch (err) {
      await c.rollback();
      throw err;
    }
  });
}

async function removeBackup(pool, userId, projectId, serNo) {
  await withConn(pool, async c => {
    const rows = await c.query(
      'SELECT id FROM moorhen_backups WHERE user_id = ? AND project_id = ? AND ser_no = ?', [userId, projectId, String(serNo)]
    );
    if (!rows.length) return;
    await c.query('DELETE FROM moorhen_backup_chunks WHERE backup_id = ?', [rows[0].id]);
    await c.query('DELETE FROM moorhen_backups WHERE id = ?', [rows[0].id]);
  });
}

// The user's own Moorhen records, per project (for projects that are gone).
async function myWorkByProject(pool, userId) {
  return withConn(pool, async c => {
    const saves = await c.query(
      'SELECT id, project_id, file_path, size_bytes, created_at FROM moorhen_saved_models WHERE user_id = ? ORDER BY created_at DESC LIMIT 2000',
      [userId]
    );
    const sessions = await c.query(
      'SELECT project_id, COUNT(*) AS n, MAX(opened_at) AS last FROM moorhen_sessions WHERE user_id = ? GROUP BY project_id',
      [userId]
    );
    const backups = await c.query(
      'SELECT project_id, COUNT(*) AS n, SUM(size_bytes) AS bytes, MAX(updated_at) AS last FROM moorhen_backups WHERE user_id = ? GROUP BY project_id',
      [userId]
    );
    return { saves, sessions, backups };
  });
}

module.exports = {
  myWorkByProject,
  getSettings, saveSettings, recordSession, recordSave, getState, setState,
  listBackups, loadBackup, saveBackup, removeBackup
};
