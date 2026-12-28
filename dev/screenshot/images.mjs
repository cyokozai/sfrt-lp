// 差し替え用の絵（dev/placeholders/*.svg）を 192×108 の PNG にする。写真が来たら写真に替え、is-placeholder と「写真準備中」の札を消す。
// 絵の中の <image href="crest-*.svg"> は、public/ の紋章をそのまま埋め込む（紋章を描き直さない）。
// 実行: docker compose --profile screenshot run --rm --build images
import { chromium } from "playwright";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";

const SRC = "/placeholders";
const OUT = "/out";
const [W, H] = [192, 108];

mkdirSync(`${OUT}/hero`, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
for (const file of readdirSync(SRC).filter((f) => f.endsWith(".svg"))) {
  const svg = readFileSync(`${SRC}/${file}`, "utf8").replace(/href="(crest[\w-]*\.svg)"/g, (_, crest) =>
    `href="data:image/svg+xml;base64,${readFileSync(`${OUT}/${crest}`).toString("base64")}"`);
  await page.setContent(`<!doctype html><style>html,body{margin:0}img{display:block;width:${W}px;height:${H}px}</style><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}">`);
  await page.locator("img").evaluate((img) => img.decode());
  const out = `${OUT}/hero/${file.replace(/\.svg$/, "")}-placeholder.png`;
  writeFileSync(out, await page.screenshot({ type: "png" }));
  console.log(`${out} ${W}x${H}`);
}
await browser.close();
