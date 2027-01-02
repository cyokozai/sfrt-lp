# sfrt-lp

架空の貨物鉄道会社「芝山貨物鐵道輸送（SHIBAYAMA FREIGHT RAIL TRANSPORT / SFRT）」の 1 ページのサイト。実在の団体・事業とは関係ない。

## ページの構成

実在の貨物鉄道会社の公式サイトのトップの型（構成・情報の置き方・役割の色分け）に寄せている。各社のロゴ・写真・文言は写していない。上から次の順に並ぶ。

1. ヘッダー: ロゴ（英名なしの組み）、電話番号と受付時間の札、赤錆の「お問い合わせ」、鋼灰のナビの帯（サービスのご案内／貨物鉄道の特長／安全への取り組み／会社情報／採用情報）
2. メインビジュアル: 赤錆の面に社名とキャッチ、右に横長の絵。写真が無いので差し替え用の絵（`dev/placeholders/train.svg` から作った `public/hero/train-placeholder.png`）を置き、「写真準備中」の札を付けている。文字は絵の上に重ねない。スライドにはしていない
3. 現在の輸送状況の帯（日時と状況は札、「詳しく見る」は準備中）
4. お知らせ（種別のタブで切り替える。← → Home End でタブを移れる。JS が無いときはタブを出さず全件を出す）
5. サービスのご案内（コンテナ輸送／車扱輸送／コンテナのサイズ・種類／時刻・料金・輸送日数）
6. 貨物鉄道の特長（鋼灰の全面の帯。数字は札）
7. 安全への取り組み、会社情報、採用情報、お問い合わせ（会社情報・サービスのご案内・採用情報には、紹介動画へのテキストリンクを 1 つずつ置く。埋め込みはしない）
8. フッター: サイトマップ（下の階層の項目は親の節の中を指す）、ロゴ、架空の会社である旨、著作権表示

`[ここに〇〇]` の札は、まだ決まっていない中身。数字（台数・駅の数・CO2 の値など）は芝山貨物としては作らず、札のままにしてある。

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
docker compose --profile screenshot run --rm --build images       # 差し替え用の絵を 192×108 の PNG にする（dev/screenshot/images.mjs）
```

`e2e.mjs` が見ているもの: 節の並び、ナビの項目、電話番号の札、お問い合わせのボタンとナビの帯の色、メインビジュアルの差し替え用の絵（札・pixelated・文字が重ならないこと・スライドの部品が無いこと）、社名が 1 行で面に収まること、キャッチが「、」の後でだけ折れること、輸送状況の帯、お知らせのタブ（tablist・tab・tabpanel の aria、aria-selected と tabindex、クリック、← → Home End、Tab でタブの外へ出ること、JS なしで全件）、サービスと特長の語と数字を作らないこと、会社情報の札、フッターのサイトマップと親子の組み、h1 と見出しのレベル、横はみ出し（全要素の矩形）、ロゴの幅、メニューの開閉、スキップリンク、動きを減らす設定、画面に出ている全部の文字と地の色の比、紋章の色の組み合わせ、ロゴの PNG、Caddy と `src/worker.js` のヘッダーの一致、書体、菱形の比、四隅の金具を飾りに使わないこと、印刷（白紙の上の文字の比、黒一色のロゴ）、JS が data-* で要素を指すこと、CSS に定義の無い class と参照の無い変数、`<img>` の寸法、紹介動画への 3 つのテキストリンク（href・target・rel・埋め込みが無いこと・横はみ出し）。1 件でも FAIL なら終了コード 1。検査の間は Google Fonts の応答を URL ごとに覚えて使い回す（回線が遅いと、開くたびに取り直して読み込みの待ちで落ちるため）。

多くの検査に対照（わざと壊した入力で FAIL すること）を置いている。例: 幅 2000px の要素、赤錆と鋼灰を入れ替えた紋章、絵に重ねた文字、印刷で白にした見出し、幅を 5 文字にしたキャッチ、サイトマップの組み違い、`X-Frame-Options` を変えた worker.js。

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
| `crest-mono.svg` | 紋章 黒一色（白地） | 未使用 |
| `crest-rust.svg` | ロゴ 赤錆地・反転（コンテナ側面）の紋章 | 差し替え用の絵のコンテナ |
| `logo-color.png` | ロゴ 英名なし | ヘッダー |
| `logo-steel.png` | ロゴ 鋼灰地・反転から英名を外したもの | フッター |
| `logo-mono.png` | ロゴ 黒一色（FAX・スタンプ・刻印）から英名を外したもの | フッター（印刷のとき） |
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
