'use strict';

const crypto = require('crypto');

// ---------------------------------------------------------------------------
// データ層。
// - 本番(Vercel): Upstash Redis を使用（環境変数があれば自動的にこちら）
// - ローカル開発: 環境変数が無ければメモリ保存にフォールバック（再起動で消える）
//
// 公開API（すべて async）:
//   createQr(name) -> qr
//   getQr(id)      -> qr | null
//   listQrs()      -> qr[]            （作成日時の新しい順）
//   incrementScan(id) -> qr | null    （対象が無ければ null）
//   resetCount(id) -> boolean
//   renameQr(id, name) -> boolean      （QR自体は変えず名前だけ変更）
//   deleteQr(id)   -> boolean
//   getContent(id)        -> entry | null  （スキャン時に表示する現在内容）
//   setContent(id, entry) -> void
//   clearContent(id)      -> void
//
// qr = { id, name, scan_count(number), created_at(ISO string) }
// entry = { mode: "page"|"redirect", title, body, linkUrl, linkLabel, url }
// ---------------------------------------------------------------------------

function generateId() {
  return crypto.randomBytes(6).toString('hex'); // 12文字
}

function normalize(id, raw) {
  if (!raw) return null;
  return {
    id,
    name: raw.name,
    scan_count: Number(raw.scan_count) || 0,
    created_at: raw.created_at,
  };
}

const UPSTASH_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const UPSTASH_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

let backend;

if (UPSTASH_URL && UPSTASH_TOKEN) {
  // --- Upstash Redis バックエンド -----------------------------------------
  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url: UPSTASH_URL, token: UPSTASH_TOKEN });

  const key = (id) => `qr:${id}`;
  const contentKey = (id) => `content:${id}`;
  const INDEX = 'qr:index';

  backend = {
    async createQr(name) {
      const id = generateId();
      const createdAt = new Date().toISOString();
      await redis.hset(key(id), {
        name,
        scan_count: 0,
        created_at: createdAt,
      });
      await redis.zadd(INDEX, { score: Date.now(), member: id });
      return { id, name, scan_count: 0, created_at: createdAt };
    },

    async getQr(id) {
      const raw = await redis.hgetall(key(id));
      return normalize(id, raw);
    },

    async listQrs() {
      const ids = await redis.zrange(INDEX, 0, -1, { rev: true });
      if (!ids || ids.length === 0) return [];
      const rows = await Promise.all(ids.map((id) => redis.hgetall(key(id))));
      return ids
        .map((id, i) => normalize(id, rows[i]))
        .filter((q) => q !== null);
    },

    async incrementScan(id) {
      const exists = await redis.exists(key(id));
      if (!exists) return null;
      await redis.hincrby(key(id), 'scan_count', 1);
      return this.getQr(id);
    },

    async resetCount(id) {
      const exists = await redis.exists(key(id));
      if (!exists) return false;
      await redis.hset(key(id), { scan_count: 0 });
      return true;
    },

    async renameQr(id, name) {
      const exists = await redis.exists(key(id));
      if (!exists) return false;
      await redis.hset(key(id), { name });
      return true;
    },

    async deleteQr(id) {
      const removed = await redis.del(key(id));
      await redis.zrem(INDEX, id);
      await redis.del(contentKey(id));
      return removed > 0;
    },

    async getContent(id) {
      // @upstash/redis は JSON を自動でシリアライズ/デシリアライズする
      const raw = await redis.get(contentKey(id));
      return raw || null;
    },

    async setContent(id, entry) {
      await redis.set(contentKey(id), entry);
    },

    async clearContent(id) {
      await redis.del(contentKey(id));
    },
  };
  console.log('[db] Upstash Redis を使用します');
} else {
  // --- メモリ バックエンド（ローカル開発用） ------------------------------
  const mem = new Map(); // id -> { name, scan_count, created_at }
  const contents = new Map(); // id -> entry

  backend = {
    async createQr(name) {
      const id = generateId();
      const createdAt = new Date().toISOString();
      mem.set(id, { name, scan_count: 0, created_at: createdAt });
      return { id, name, scan_count: 0, created_at: createdAt };
    },
    async getQr(id) {
      return normalize(id, mem.get(id));
    },
    async listQrs() {
      return [...mem.entries()]
        .map(([id, raw]) => normalize(id, raw))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    },
    async incrementScan(id) {
      const raw = mem.get(id);
      if (!raw) return null;
      raw.scan_count = Number(raw.scan_count) + 1;
      return normalize(id, raw);
    },
    async resetCount(id) {
      const raw = mem.get(id);
      if (!raw) return false;
      raw.scan_count = 0;
      return true;
    },
    async renameQr(id, name) {
      const raw = mem.get(id);
      if (!raw) return false;
      raw.name = name;
      return true;
    },
    async deleteQr(id) {
      contents.delete(id);
      return mem.delete(id);
    },
    async getContent(id) {
      return contents.get(id) || null;
    },
    async setContent(id, entry) {
      contents.set(id, entry);
    },
    async clearContent(id) {
      contents.delete(id);
    },
  };
  console.warn(
    '[db] Upstash の環境変数が未設定のため、メモリ保存で動作します（再起動でデータは消えます）。本番では UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN を設定してください。'
  );
}

module.exports = backend;
