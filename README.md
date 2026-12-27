# sfrt-lp

架空の貨物鉄道会社「芝山貨物鐵道輸送（SHIBAYAMA FREIGHT RAIL TRANSPORT / SFRT）」の 1 ページのサイト。実在の団体・事業とは関係ない。

静的サイトで、`public/` をそのまま配信する（ビルド工程なし）。本番は Cloudflare Workers（`wrangler.toml`、`src/worker.js`）。ホストには何も入れず、配信・検査・画像づくりはすべて Docker のコンテナで行う。

## 開発環境（Docker + Caddy）

```sh
docker compose up -d      # http://localhost:8080 で配信
docker compose logs -f caddy
docker compose down       # 停止
```

- Web サーバは Caddy（`Caddyfile`）。`public/` を読み取り専用でマウントしているので、保存すればそのまま反映される
- `src/worker.js` と同じ 3 つのセキュリティヘッダーを付ける。ヘッダーを変えるときは 2 つを同時に変える
- 手元だけ `Cache-Control: no-store` を付け、古い CSS が残らないようにしている

## 検査

検査のサービスは `profiles: ["screenshot"]` にあり、`docker compose up` では起動しない。どれも image `sfrt-lp-devtools`（`mcr.microsoft.com/playwright:v1.66.1-noble` が元）を `dev/screenshot/` から作る。

```sh
docker compose up -d
docker compose --profile screenshot run --rm --build e2e          # dev/screenshot/e2e.mjs
docker compose --profile screenshot run --rm --build screenshot   # 幅 375 / 768 / 1280 で screenshots/ に撮る
```

`e2e.mjs` が見ているもの: h1 が 1 つで見出しのレベルが飛ばないこと、各節の `aria-labelledby`、ページ内リンクの行き先、横スクロールが出ないこと、紋章が 32px 以上・ロゴが幅 200px 以上で出ること、メニューの開閉（`aria-expanded`・名前・Esc・リンク）、JS なしで全部読めること、スキップリンク、動きを減らす設定、文字と地の色の比（4.5:1 以上）、紋章とロゴの画像、セキュリティヘッダー、コンソールのエラーと 400 以上の応答。1 件でも FAIL なら終了コード 1。

対照として、注記の色を薄くすると色の比の検査が落ちること、動きを減らす設定が無いときは動きがあることも見ている。

## 紋章とロゴ

紋章とロゴは、ブランドガイドライン（Claude Design の「芝山貨物鐵道輸送 ブランドガイドライン 確定版」、`GuideFreight.dc.html`）から機械的に書き出している。ガイドラインのファイルはこのリポジトリに入れない。

```sh
BRAND_GUIDE=/path/to/GuideFreight.dc.html docker compose --profile screenshot run --rm --build brand   # dev/screenshot/brand.mjs
```

`brand.mjs` は、ガイドラインの図版を下の説明文（「カラー（基本）」など）で探して取り出し、`public/` に次を書く。

| ファイル | 元の図版 | 使う所 |
|---|---|---|
| `crest.svg` | 紋章 カラー（基本） | favicon |
| `crest-steel.svg` | 紋章 鋼灰地（金具は赤錆） | 未使用（鋼灰の地に置くとき） |
| `crest-mono.svg` | 紋章 黒一色（白地） | 未使用（印刷） |
| `crest-rust.svg` | ロゴ 赤錆地・反転（コンテナ側面）の紋章 | トップ |
| `logo-color.png` | ロゴ 英名なし | ヘッダー |
| `logo-steel.png` | ロゴ 鋼灰地・反転から英名を外したもの | フッター |
| `favicon-32.png`、`apple-touch-icon.png` | `crest.svg` | favicon、ホーム画面 |

- 紋章の「芝貨」はガイドラインでは書体（禅角ゴシック アンチック）に頼る文字なので、`<img>` で読むと書体の無い環境で別の字形になる。`brand.mjs` は書体を Google Fonts から取り、opentype.js で字形を輪郭にして、書体に頼らない SVG にする
- ロゴの社名（佑字 粛）も書体に頼るので、ガイドラインの組みをそのまま Chromium で描いて透過 PNG にする（4 倍の解像度）
- ロゴの幅が 200px 未満になる所では英名を外す（ガイドラインの「ロゴの最小」）。ヘッダーとフッターは英名なしの組みを使う

## デプロイ

`wrangler.toml` の `[assets] directory = "./public"` を Cloudflare Workers に配信する。wrangler もコンテナで動かす（例）。

```sh
docker run --rm -it -v "$PWD":/app -w /app -e CLOUDFLARE_API_TOKEN node:22 npx wrangler@4 deploy
```

この手順はまだ実行して確かめていない。API トークンはリポジトリに置かず、環境変数で渡す。
