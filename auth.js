'use strict';

const crypto = require('crypto');

// サーバーレス(Vercel)ではメモリにセッションを保持できないため、
// 署名付きCookieによるステートレスな認証を行う。
// Cookie値 = "<有効期限ms(base64)>.<HMAC-SHA256署名(hex)>"

const SESSION_SECRET = process.env.SESSION_SECRET || 'change-me-in-production';
const COOKIE_NAME = 'auth';
const MAX_AGE_MS = 1000 * 60 * 60 * 8; // 8時間

function sign(payload) {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('hex');
}

function createToken() {
  const expiry = Buffer.from(String(Date.now() + MAX_AGE_MS)).toString(
    'base64'
  );
  return `${expiry}.${sign(expiry)}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return false;
  const [expiry, sig] = token.split('.');
  if (!expiry || !sig) return false;

  const expected = sign(expiry);
  // タイミング攻撃対策で長さを揃えてから比較
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  const expiryMs = Number(Buffer.from(expiry, 'base64').toString('utf8'));
  if (!Number.isFinite(expiryMs) || Date.now() > expiryMs) return false;

  return true;
}

function setAuthCookie(res) {
  res.cookie(COOKIE_NAME, createToken(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_MS,
    path: '/',
  });
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

// 管理画面用ミドルウェア（未認証はログイン画面へ）
function requireAuth(req, res, next) {
  if (verifyToken(req.cookies && req.cookies[COOKIE_NAME])) return next();
  return res.redirect('/admin');
}

function isAuthed(req) {
  return verifyToken(req.cookies && req.cookies[COOKIE_NAME]);
}

module.exports = {
  COOKIE_NAME,
  setAuthCookie,
  clearAuthCookie,
  requireAuth,
  isAuthed,
};
