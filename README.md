# QRスキャンカウンター

QRコードが何回スキャンされたかを計測できるサイトです。**Vercel + Upstash Redis** で動作します。

- **スキャン回数の確認**は、QRコード先のリンク（スキャン先ページ）から誰でもできます。スキャンした人は、そのQRコード1件の回数だけを閲覧できます。
- **QRコードの作成・QR画像の生成/ダウンロード・回数のリセット**は、パスワードで保護された管理画面からのみ行えます。
- 公開URLにデプロイすれば、**外出先の他人のスマホからスキャンしても自動でカウント**されます。

## 構成

- Node.js + Express（Vercel のサーバーレス関数として実行）
- Upstash Redis（スキャン回数の保存。`@upstash/redis`）
- 署名付きCookie による管理者認証（サーバーレスでも状態を持てる）
- QR画像生成（`qrcode`）／テンプレート（`ejs`）

---

## Vercel へのデプロイ手順

### 1. このリポジトリを GitHub に用意
すでに GitHub 上にあるので、このリポジトリを使います。

### 2. Vercel でプロジェクトを作成
1. [vercel.com](https://vercel.com/) にログイン（GitHubアカウントでOK）
2. **Add New → Project** → このリポジトリ（`QR-tester`）を **Import**
3. フレームワークは **Other**（自動検出のままでOK）。設定はいじらず一旦 Deploy しても構いません。

### 3. Upstash Redis を追加（データ保存先）
1. Vercel のプロジェクト画面 → **Storage** タブ → **Marketplace** から **Upstash** を選び、**Redis** データベースを作成
2. 作成したら、このプロジェクトに **Connect / Link** する
3. これにより `UPSTASH_REDIS_REST_URL` と `UPSTASH_REDIS_REST_TOKEN` が自動でプロジェクトの環境変数に追加されます

### 4. 環境変数を設定
プロジェクトの **Settings → Environment Variables** で次を追加します（Production / Preview 両方推奨）:

| 変数 | 値 | 必須 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | 管理画面のログインパスワード（自分で決める） | ✅ |
| `SESSION_SECRET` | 十分に長いランダムな文字列（Cookie署名用） | ✅ |
| `BASE_URL` | 公開URL（例 `https://your-app.vercel.app`） | 推奨 |
| `UPSTASH_REDIS_REST_URL` | Upstash連携で自動設定 | ✅（自動） |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash連携で自動設定 | ✅（自動） |

> `BASE_URL` を設定すると、QR画像に焼き込まれるURLが本番ドメインに固定され確実です。最初のデプロイでドメインが決まってから設定し、再デプロイしてください。

### 5. 再デプロイ
環境変数を追加したら **Deployments → 最新のデプロイ → Redeploy**（または GitHub に push）で反映します。

### 6. 使う
1. `https://your-app.vercel.app/admin` を開き、`ADMIN_PASSWORD` でログイン
2. ラベルを入れてQRコードを作成 → スキャンURL（`/s/xxxx`）とQR画像が発行される
3. 「QR画像をダウンロード」で保存し、ポスターなどに掲示
4. 誰か（外出先の他人のスマホでもOK）がそのQRを読み取るたびに回数が +1 され、その場で回数が表示される
5. 管理画面で各QRの回数を確認、「回数をリセット」で0に戻せる（ログイン必須）

---

## ローカルで試す（任意）

```bash
npm install
cp .env.example .env      # ADMIN_PASSWORD を設定
npm start                 # http://localhost:3000
```

`.env` に Upstash の情報を入れなければ **メモリ保存** で動きます（再起動でデータは消えます。動作確認用）。
本番同様に永続化したい場合は `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` を `.env` に設定してください。

---

## 注意点

- **HTTPS必須**: 本番では認証Cookieが `Secure` 属性付きで発行されるため、HTTPS（Vercelは自動でHTTPS）でのみ動作します。
- **プリフェッチによるカウント**: 一部のアプリ（メッセージのリンクプレビュー等）がURLを先読みすると、人がタップしなくても1カウント増える場合があります。厳密な計測が必要な場合はご相談ください。
- **レート制限**: ログイン試行回数の制限は実装していません。必要に応じて追加できます。
