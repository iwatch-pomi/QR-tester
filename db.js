'use strict';

const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS qrcodes (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    scan_count  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL
  );
`);

// 衝突しにくい短いID（URL向け）を生成
function generateId() {
  return crypto.randomBytes(6).toString('hex'); // 12文字
}

const statements = {
  insert: db.prepare(
    'INSERT INTO qrcodes (id, name, scan_count, created_at) VALUES (?, ?, 0, ?)'
  ),
  get: db.prepare('SELECT * FROM qrcodes WHERE id = ?'),
  list: db.prepare('SELECT * FROM qrcodes ORDER BY created_at DESC'),
  increment: db.prepare(
    'UPDATE qrcodes SET scan_count = scan_count + 1 WHERE id = ?'
  ),
  reset: db.prepare('UPDATE qrcodes SET scan_count = 0 WHERE id = ?'),
  remove: db.prepare('DELETE FROM qrcodes WHERE id = ?'),
};

function createQr(name) {
  const id = generateId();
  const createdAt = new Date().toISOString();
  statements.insert.run(id, name, createdAt);
  return statements.get.get(id);
}

function getQr(id) {
  return statements.get.get(id);
}

function listQrs() {
  return statements.list.all();
}

// スキャンを1件記録。対象が存在すれば更新後のレコードを返し、無ければ null
function incrementScan(id) {
  const result = statements.increment.run(id);
  if (result.changes === 0) return null;
  return statements.get.get(id);
}

// 回数を0にリセット。成功時 true
function resetCount(id) {
  const result = statements.reset.run(id);
  return result.changes > 0;
}

function deleteQr(id) {
  const result = statements.remove.run(id);
  return result.changes > 0;
}

module.exports = {
  db,
  createQr,
  getQr,
  listQrs,
  incrementScan,
  resetCount,
  deleteQr,
};
