// ブランドガイドライン（Claude Design から書き出した GuideFreight.dc.html）から、紋章の SVG とロゴの PNG を書き出す。
// ガイドラインの画像はボードの中のインライン SVG なので、図版の下の説明文（「カラー（基本）」など）で図版を探して取り出す。
// - 紋章の「芝貨」は <text>（禅角ゴシック アンチック）なので、書体の無い環境では別の字形になる。
//   書体を Google Fonts から取り、opentype.js で字形を輪郭（path）にして、書体に頼らない SVG にする
// - ロゴの社名（佑字 粛）も書体に頼るので、ガイドラインの組みをそのまま Chromium で描いて PNG にする
// 実行: BRAND_GUIDE=<GuideFreight.dc.html の絶対パス> docker compose --profile screenshot run --rm --build brand
import { chromium } from "playwright";
import opentype from "opentype.js";
import { readFileSync, writeFileSync } from "node:fs";

const GUIDE = "/brand/guide.html";
const OUT = "/out";

// 説明文 → 書き出すファイル
const CRESTS = {
  "カラー（基本）": "crest.svg",
  "鋼灰地（金具は赤錆）": "crest-steel.svg",
  "黒一色（白地）": "crest-mono.svg",
  "赤錆地・反転（コンテナ側面）": "crest-rust.svg",
};
// 説明文 → ロゴの PNG。dropEnglish: 英名の行を外す（ロゴの最小幅 200px 未満で使うため）
const LOGOS = {
  "英名なし": { file: "logo-color.png", dropEnglish: false },
  "鋼灰地・反転": { file: "logo-steel.png", dropEnglish: true },
  // 印刷用。白抜きのロゴは白紙に残らないので、フッターは印刷のときこれに替える
  "黒一色（FAX・スタンプ・刻印）": { file: "logo-mono.png", dropEnglish: true },
};
const SCALE = 4;
// 書体で描いた字と輪郭の違いのしきい値（%）。いまの違いは 5.36%（canvas の字を alpha > 127 で 2 値にしたときの縁の差）。
// 縁の差は書体やブラウザの版が変わっても数 % 動く程度なので、1.5 倍の余裕を取って 8% にする。
// 別の書体の字を当てたときの違いは、対照（下）で実測してしきい値を超えることを確かめている
const MAX_GLYPH_DIFF_PCT = 8;

const html = readFileSync(GUIDE, "utf8");
if (!html.includes("芝山貨物鐵道輸送")) throw new Error(`${GUIDE} がガイドラインではない（BRAND_GUIDE を確かめる）`);

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: SCALE });
// ガイドラインのスクリプト（support.js）は読まず、組みと書体の <link> だけを使う
await page.setContent(html.replace(/<script[\s\S]*?<\/script>/g, ""), { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
// document.fonts.check は、一致する書体が 1 つも無いと true を返す（存在しない書体名でも true）。
// load が返す FontFace の数で、その書体を実際に読めたかを確かめる
const fontsLoaded = await page.evaluate(async () => [
  (await document.fonts.load('700 54px "Zen Kaku Gothic Antique"', "芝貨")).length,
  (await document.fonts.load('62px "Yuji Syuku"', "芝山貨物鐵道輸送")).length,
]);
if (!fontsLoaded.every((n) => n > 0)) throw new Error(`書体が読めない（禅角ゴシック アンチック, 佑字 粛）: 読めた数 ${fontsLoaded}`);

// 説明文の直前にある図版の枠を返す
const tileOf = (caption) => page.evaluateHandle((caption) => {
  const label = Array.from(document.querySelectorAll("div")).find((d) => d.children.length === 0 && d.textContent.trim() === caption);
  return label ? label.previousElementSibling : null;
}, caption);

// 「芝貨」の字形を輪郭にする。<text x="100" y="…" text-anchor="middle" font-size="54"> と同じ位置に置く
const glyphCss = await (await fetch("https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+Antique:wght@700&text=" + encodeURIComponent("芝貨"))).text();
const fontUrl = glyphCss.match(/src: url\(([^)]+)\) format\('truetype'\)/)?.[1];
if (!fontUrl) throw new Error("禅角ゴシック アンチックの truetype が取れない");
const font = opentype.parse(await (await fetch(fontUrl)).arrayBuffer());
const outline = (text) => {
  const size = Number(text.size);
  const x = Number(text.x) - font.getAdvanceWidth(text.content, size) / 2;
  return font.getPath(text.content, x, Number(text.y), size).toPathData(2);
};

for (const [caption, file] of Object.entries(CRESTS)) {
  const tile = await tileOf(caption);
  const svg = await tile.evaluate((t) => {
    const s = t && t.querySelector('svg[viewBox="0 0 200 200"]');
    if (!s) return null;
    const text = s.querySelector("text");
    return {
      shapes: Array.from(s.querySelectorAll("path, rect")).map((e) => e.outerHTML),
      text: text && { content: text.textContent, x: text.getAttribute("x"), y: text.getAttribute("y"), size: text.getAttribute("font-size"), fill: text.getAttribute("fill"), anchor: text.getAttribute("text-anchor") },
    };
  });
  if (!svg || !svg.text || svg.text.anchor !== "middle" || svg.shapes.length !== 6) throw new Error(`「${caption}」の紋章の形が想定と違う`);
  const d = outline(svg.text);
  const out = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" role="img" aria-label="芝山貨物鐵道輸送 紋章">',
    ...svg.shapes.map((s) => "  " + s.replace(/><\/(path|rect)>/, "/>")),
    `  <path d="${d}" fill="${svg.text.fill}"/>`,
    "</svg>",
    "",
  ].join("\n");
  writeFileSync(`${OUT}/${file}`, out);

  // 確かめ: 書体で描いた元の紋章と、輪郭にした紋章を同じ大きさで描き、違う画素の割合を出す
  const measure = (font) => page.evaluate(async ({ original, outlined, font }) => {
    // 同じ大きさ（2 倍）で、書体の字と輪郭の字を canvas に描いて比べる
    await document.fonts.load(font, original.content);
    const c = document.createElement("canvas");
    c.width = 400; c.height = 400;
    const ctx = c.getContext("2d");
    const pixels = (paint) => { ctx.clearRect(0, 0, 400, 400); paint(); return ctx.getImageData(0, 0, 400, 400).data; };
    const a = pixels(() => {
      ctx.font = font;
      ctx.textAlign = "center";
      ctx.fillStyle = "#000";
      ctx.fillText(original.content, 200, Number(original.y) * 2);
    });
    const b = pixels(() => {
      const p = new Path2D(outlined);
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.fillStyle = "#000";
      ctx.fill(p);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    });
    let inkA = 0, differ = 0;
    for (let i = 3; i < a.length; i += 4) {
      if (a[i] > 127) inkA += 1;
      if ((a[i] > 127) !== (b[i] > 127)) differ += 1;
    }
    return { inkA, differ };
  }, { original: svg.text, outlined: d, font });
  const rate = async (font) => { const m = await measure(font); return 100 * m.differ / Math.max(1, m.inkA); };
  const diffPct = await rate('700 108px "Zen Kaku Gothic Antique"');
  console.log(`${file} 書体で描いた字と輪郭の違い ${diffPct.toFixed(2)}%（しきい値 ${MAX_GLYPH_DIFF_PCT}%）`);
  if (!(diffPct <= MAX_GLYPH_DIFF_PCT)) throw new Error(`${file}: 書体で描いた字と輪郭の違いが ${diffPct.toFixed(2)}% で、しきい値 ${MAX_GLYPH_DIFF_PCT}% を超えた（字形の取り違えか書体の読み込み失敗）`);
  // 対照: 別の書体（Yuji Syuku の明朝系）で描いた字と比べると、しきい値を超える。しきい値が効いている確かめ
  const controlPct = await rate('700 108px "Yuji Syuku"');
  if (!(controlPct > MAX_GLYPH_DIFF_PCT)) throw new Error(`${file}: 対照（別の書体）の違いが ${controlPct.toFixed(2)}% で、しきい値 ${MAX_GLYPH_DIFF_PCT}% を超えない。しきい値が効いていない`);
  console.log(`${file} 対照（別の書体）の違い ${controlPct.toFixed(2)}% > しきい値`);
}

for (const [caption, { file, dropEnglish }] of Object.entries(LOGOS)) {
  const tile = await tileOf(caption);
  const logo = await tile.evaluateHandle((t, dropEnglish) => {
    const block = t && t.firstElementChild;
    if (!block || !block.querySelector("svg")) return null;
    // 図版の枠とボード（白地）の背景を外し、透過の PNG にする
    for (let n = t; n; n = n.parentElement) n.style.background = "transparent";
    if (dropEnglish) {
      const en = Array.from(block.querySelectorAll("div")).find((d) => d.children.length === 0 && /^SHIBAYAMA FREIGHT/.test(d.textContent));
      if (en) en.remove();
    }
    return block;
  }, dropEnglish);
  const buf = await logo.asElement().screenshot({ type: "png", omitBackground: true });
  writeFileSync(`${OUT}/${file}`, buf);
  const box = await logo.asElement().boundingBox();
  console.log(`${file} ${Math.round(box.width)}x${Math.round(box.height)}（CSS px）×${SCALE} ${Math.round(buf.length / 1024)}KB`);
}

// favicon と、ホーム画面のアイコン（白地に、余白 = 紋章の幅 × 1/4）
const crest = readFileSync(`${OUT}/crest.svg`, "utf8");
for (const [file, size, pad, bg] of [["favicon-32.png", 32, 0, "transparent"], ["apple-touch-icon.png", 180, 30, "#FFFFFF"]]) {
  const p = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await p.setContent(`<!doctype html><style>html,body{margin:0;background:${bg}}img{display:block;width:${size - pad * 2}px;height:${size - pad * 2}px;margin:${pad}px}</style><img src="data:image/svg+xml;base64,${Buffer.from(crest).toString("base64")}">`);
  await p.locator("img").evaluate((img) => img.decode());
  writeFileSync(`${OUT}/${file}`, await p.screenshot({ type: "png", omitBackground: bg === "transparent" }));
  console.log(`${file} ${size}x${size}`);
  await p.close();
}

await browser.close();
