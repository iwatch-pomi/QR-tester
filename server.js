'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const session = require('express-session');
const QRCode = require('qrcode');

const store = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET || 'change-me-in-production';

if (!ADMIN_PASSWORD) {
  console.error(
    '[起動エラー] 環境変数 ADMIN_PASSWORD が未設定です。.env を作成して設定してください。'
  );
  process.exit(1);
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 8, // 8時間
    },
  })
);

// スキャンURL（QR画像の中身）を組み立てる
function buildScanUrl(req, id) {
  const base = process.env.BASE_URL
    ? process.env.BASE_URL.replace(/\/+$/, '')
    : `${req.protocol}://${req.get('host')}`;
  return `${base}/s/${id}`;
}

// 管理画面用の認証ミドルウェア（未認証はログインへ）
function requireAuth(req, res, next) {
  if (req.session && req.session.authed) return next();
  return res.redirect('/admin');
}

// ---- 公開ルート ----------------------------------------------------------

app.get('/', (req, res) => {
  res.render('index');
});

// QRスキャン先：対象1件のみカウント＆表示（他QRの情報は出さない）
app.get('/s/:id', (req, res) => {
  const qr = store.incrementScan(req.params.id);
  if (!qr) {
    return res.status(404).render('scan', { qr: null });
  }
  res.render('scan', { qr });
});

// ---- 管理ルート（パスワード認証必須） ------------------------------------

// ログイン画面 or ダッシュボード
app.get('/admin', (req, res) => {
  if (req.session && req.session.authed) {
    const qrs = store.listQrs();
    return res.render('admin', {
      qrs,
      buildScanUrl: (id) => buildScanUrl(req, id),
    });
  }
  res.render('login', { error: null });
});

app.post('/admin/login', (req, res) => {
  const { password } = req.body;
  if (password && password === ADMIN_PASSWORD) {
    req.session.authed = true;
    return res.redirect('/admin');
  }
  res.status(401).render('login', { error: 'パスワードが違います。' });
});

app.post('/admin/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/admin'));
});

// QRコード新規作成（管理画面のみ）
app.post('/admin/create', requireAuth, (req, res) => {
  const name = (req.body.name || '').trim() || '無題のQRコード';
  store.createQr(name);
  res.redirect('/admin');
});

// 回数リセット（管理画面のみ）
app.post('/admin/:id/reset', requireAuth, (req, res) => {
  store.resetCount(req.params.id);
  res.redirect('/admin');
});

// QRコード削除（管理画面のみ）
app.post('/admin/:id/delete', requireAuth, (req, res) => {
  store.deleteQr(req.params.id);
  res.redirect('/admin');
});

// QR画像の生成・ダウンロード（管理画面のみ）
app.get('/admin/:id/qr.png', requireAuth, async (req, res) => {
  const qr = store.getQr(req.params.id);
  if (!qr) return res.status(404).send('Not found');
  try {
    const buffer = await QRCode.toBuffer(buildScanUrl(req, qr.id), {
      type: 'png',
      width: 512,
      margin: 2,
    });
    res.set('Content-Type', 'image/png');
    if (req.query.download) {
      res.set('Content-Disposition', `attachment; filename="qr-${qr.id}.png"`);
    }
    res.send(buffer);
  } catch (err) {
    console.error('QR生成エラー:', err);
    res.status(500).send('QR生成に失敗しました');
  }
});

app.listen(PORT, () => {
  console.log(`QRスキャンカウンターを起動しました: http://localhost:${PORT}`);
});
