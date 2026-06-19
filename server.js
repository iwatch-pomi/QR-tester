'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const QRCode = require('qrcode');

const store = require('./db');
const auth = require('./auth');

const app = express();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

if (!ADMIN_PASSWORD) {
  console.error(
    '[警告] 環境変数 ADMIN_PASSWORD が未設定です。管理画面にログインできません。'
  );
}

app.set('view engine', 'ejs');
// Vercel(サーバーレス)でもローカルでも解決できるようプロジェクトルート基準にする
app.set('views', path.join(process.cwd(), 'views'));

app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(express.static(path.join(process.cwd(), 'public')));

// http(s) の絶対URLだけを許可（簡易バリデーション）
function sanitizeUrl(url) {
  const v = (url || '').trim();
  return /^https?:\/\//i.test(v) ? v : '';
}

// スキャンURL（QR画像の中身）を組み立てる
function buildScanUrl(req, id) {
  const base = process.env.BASE_URL
    ? process.env.BASE_URL.replace(/\/+$/, '')
    : `${req.protocol}://${req.get('host')}`;
  return `${base}/s/${id}`;
}

// ---- 公開ルート ----------------------------------------------------------

app.get('/', (req, res) => {
  res.render('index');
});

// QRスキャン先：対象1件のみカウント＆表示（他QRの情報は出さない）
app.get('/s/:id', async (req, res) => {
  const qr = await store.incrementScan(req.params.id);
  if (!qr) {
    return res.status(404).render('scan', { qr: null, content: null });
  }
  // 管理画面で設定された「現在の表示内容」を取得
  const content = await store.getContent(req.params.id);
  // 外部URL転送モードなら、カウント後にそのURLへ飛ばす
  if (content && content.mode === 'redirect' && content.url) {
    return res.redirect(content.url);
  }
  res.render('scan', { qr, content });
});

// ---- 管理ルート（パスワード認証必須） ------------------------------------

// ログイン画面 or ダッシュボード
app.get('/admin', async (req, res) => {
  if (auth.isAuthed(req)) {
    const qrs = await store.listQrs();
    const contents = await Promise.all(
      qrs.map((qr) => store.getContent(qr.id))
    );
    qrs.forEach((qr, i) => {
      qr.content = contents[i];
    });
    return res.render('admin', {
      qrs,
      buildScanUrl: (id) => buildScanUrl(req, id),
    });
  }
  res.render('login', { error: null });
});

app.post('/admin/login', (req, res) => {
  const { password } = req.body;
  if (ADMIN_PASSWORD && password === ADMIN_PASSWORD) {
    auth.setAuthCookie(res);
    return res.redirect('/admin');
  }
  res.status(401).render('login', { error: 'パスワードが違います。' });
});

app.post('/admin/logout', (req, res) => {
  auth.clearAuthCookie(res);
  res.redirect('/admin');
});

// QRコード新規作成（管理画面のみ）
app.post('/admin/create', auth.requireAuth, async (req, res) => {
  const name = (req.body.name || '').trim() || '無題のQRコード';
  await store.createQr(name);
  res.redirect('/admin');
});

// 回数リセット（管理画面のみ）
app.post('/admin/:id/reset', auth.requireAuth, async (req, res) => {
  await store.resetCount(req.params.id);
  res.redirect('/admin');
});

// 名前（ラベル）変更（管理画面のみ）。QRコード自体・リンクは変わらない
app.post('/admin/:id/rename', auth.requireAuth, async (req, res) => {
  const name = (req.body.name || '').trim();
  if (name) {
    await store.renameQr(req.params.id, name);
  }
  res.redirect('/admin');
});

// QRコード削除（管理画面のみ）
app.post('/admin/:id/delete', auth.requireAuth, async (req, res) => {
  await store.deleteQr(req.params.id);
  res.redirect('/admin');
});

// スキャン時の表示内容を設定/更新（管理画面のみ）
app.post('/admin/:id/content', auth.requireAuth, async (req, res) => {
  const qr = await store.getQr(req.params.id);
  if (!qr) return res.redirect('/admin');

  const mode = req.body.mode === 'redirect' ? 'redirect' : 'page';
  if (mode === 'redirect') {
    const url = sanitizeUrl(req.body.url);
    if (!url) {
      // 不正なURLなら設定せずに戻る
      return res.redirect('/admin');
    }
    await store.setContent(req.params.id, { mode: 'redirect', url });
  } else {
    await store.setContent(req.params.id, {
      mode: 'page',
      title: (req.body.title || '').trim(),
      body: (req.body.body || '').trim(),
      linkUrl: sanitizeUrl(req.body.linkUrl),
      linkLabel: (req.body.linkLabel || '').trim(),
    });
  }
  res.redirect('/admin');
});

// スキャン時の表示内容をクリア（回数表示のみに戻す・管理画面のみ）
app.post('/admin/:id/content/clear', auth.requireAuth, async (req, res) => {
  await store.clearContent(req.params.id);
  res.redirect('/admin');
});

// QR画像の生成・ダウンロード（管理画面のみ）
app.get('/admin/:id/qr.png', auth.requireAuth, async (req, res) => {
  const qr = await store.getQr(req.params.id);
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

// ローカル実行時のみサーバを起動（Vercelでは app をエクスポートして使う）
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`QRスキャンカウンターを起動しました: http://localhost:${PORT}`);
  });
}

module.exports = app;
