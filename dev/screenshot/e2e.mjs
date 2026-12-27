// ページの検査。見出しの構造、JS なしの表示、横スクロール、エラー、メニューの開閉、動きを減らす設定、
// 文字と地の色の比、紋章とロゴの画像、ヘッダーを確かめる。
// 実行: docker compose --profile screenshot run --rm --build e2e
import { chromium } from "playwright";

const base = process.env.BASE_URL ?? "http://caddy";
const WIDTHS = [375, 768, 1280];
let failed = 0;

const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failed += 1;
};

const browser = await chromium.launch();

// 開いて、コンソールのエラーと 400 以上の応答を集める
async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  page.on("requestfailed", (r) => errors.push(`failed ${r.url()}`));
  await page.goto(base + "/", { waitUntil: "networkidle" });
  return { context, page, errors };
}

// 見出しの並び（h1〜h6 の数字）と、レベルが飛んでいる所
const headingOutline = (page) => page.evaluate(() => {
  const hs = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6"));
  const levels = hs.map((h) => Number(h.tagName[1]));
  const skips = [];
  levels.forEach((l, i) => { if (i > 0 && l > levels[i - 1] + 1) skips.push(`${hs[i - 1].tagName}→${hs[i].tagName} "${hs[i].textContent.trim()}"`); });
  return { levels, skips, first: levels[0] };
});

// 文字の色と、その後ろの地の色（背景色を持つ祖先をたどる）の比。WCAG 2.1 の式
const contrastOf = (page, selector) => page.evaluate((selector) => {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r, g, b, a };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const els = Array.from(document.querySelectorAll(selector));
  if (els.length === 0) return { min: 0, detail: "要素なし" };
  let min = Infinity;
  let detail = "";
  for (const el of els) {
    const fg = parse(getComputedStyle(el).color);
    let node = el;
    let bg = null;
    while (node && node.nodeType === 1) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c && c.a > 0) { bg = c; break; }
      node = node.parentElement;
    }
    bg = bg ?? { r: 255, g: 255, b: 255, a: 1 };
    const [l1, l2] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    if (ratio < min) { min = ratio; detail = `${getComputedStyle(el).color} on rgb(${bg.r}, ${bg.g}, ${bg.b})`; }
  }
  return { min, detail };
}, selector);

try {
  // 1. 見出しの構造・節の名前・ページ内リンク・架空の表示
  {
    const { context, page, errors } = await open();
    check("h1 が 1 つ", (await page.locator("h1").count()) === 1, String(await page.locator("h1").count()));
    check("h1 の名前に社名が入っている",
      (await page.getByRole("heading", { level: 1, name: /芝山貨物鐵道輸送/ }).count()) === 1);
    const o = await headingOutline(page);
    check("見出しは h1 から始まり、レベルが飛ばない", o.first === 1 && o.skips.length === 0 && o.levels.length > 1,
      o.skips.join(" | ") || o.levels.join(""));
    const sections = await page.evaluate(() => Array.from(document.querySelectorAll("main section")).map((s) => {
      const id = s.getAttribute("aria-labelledby");
      const h = id ? document.getElementById(id) : null;
      return { id: s.id, ok: !!h && /^H[1-3]$/.test(h.tagName) && h.id === `${s.id}-heading` };
    }));
    check("main の節が 5 つ以上", sections.length >= 5, String(sections.length));
    check("各節の aria-labelledby が「id-heading」の見出しを指す", sections.length > 0 && sections.every((s) => s.ok),
      sections.filter((s) => !s.ok).map((s) => s.id).join(","));
    const broken = await page.evaluate(() => Array.from(document.querySelectorAll('a[href^="#"]'))
      .map((a) => a.getAttribute("href").slice(1)).filter((id) => id && !document.getElementById(id)));
    const nLinks = await page.locator('a[href^="#"]').count();
    check("ページ内リンクがあり、行き先がすべてある", nLinks > 0 && broken.length === 0, broken.join(",") || String(nLinks));
    check("フッターに架空の団体である旨がある", /架空/.test(await page.locator("footer").innerText().catch(() => "")));
    check("グローバルナビに名前がある", (await page.getByRole("navigation", { name: "グローバルナビゲーション" }).count()) === 1);
    check("エラー・400 以上の応答が無い", errors.length === 0, errors.join(" | "));
    await context.close();
  }

  // 2. 幅ごと: 横スクロールなし・紋章が最小 32px 以上・ロゴの幅が 200px 以上・エラーなし
  for (const width of WIDTHS) {
    const { context, page, errors } = await open({ viewport: { width, height: 900 } });
    const m = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      crests: Array.from(document.querySelectorAll("[data-crest]")).map((e) => Math.round(e.getBoundingClientRect().width)),
      logos: Array.from(document.querySelectorAll("[data-logo]")).map((e) => Math.round(e.getBoundingClientRect().width)),
      wordmarks: Array.from(document.querySelectorAll("[data-logo]")).map((e) => e.complete && e.naturalWidth > 0),
    }));
    check(`${width}: 横スクロールが出ない`, m.scrollWidth <= m.innerWidth, `${m.scrollWidth} > ${m.innerWidth}`);
    check(`${width}: 紋章があり、どれも 32px 以上`, m.crests.length > 0 && m.crests.every((w) => w >= 32), m.crests.join(","));
    check(`${width}: ロゴがあり、どれも幅 200px 以上で読み込めている`,
      m.logos.length > 0 && m.logos.every((w) => w >= 200) && m.wordmarks.every(Boolean), m.logos.join(","));
    check(`${width}: エラー無し`, errors.length === 0, errors.join(" | "));
    await context.close();
  }

  // 3. メニューの開閉（狭い画面）
  {
    const { context, page } = await open({ viewport: { width: 375, height: 812 } });
    const toggle = page.locator(".nav-toggle");
    const nav = page.getByRole("navigation", { name: "グローバルナビゲーション" });
    check("375: メニューのボタンが見える", await toggle.isVisible().catch(() => false));
    check("375: 最初は閉じている（aria-expanded=false、リンクが見えない）",
      (await toggle.getAttribute("aria-expanded").catch(() => null)) === "false" && !(await nav.getByRole("link").first().isVisible().catch(() => true)));
    check("375: aria-controls がメニューの一覧を指す",
      (await page.evaluate(() => { const t = document.querySelector(".nav-toggle"); const id = t && t.getAttribute("aria-controls"); return !!id && !!document.getElementById(id); })));
    await toggle.click().catch(() => {});
    check("375: 押すと開く（aria-expanded=true、名前が「閉じる」）",
      (await toggle.getAttribute("aria-expanded").catch(() => null)) === "true" && ((await toggle.getAttribute("aria-label").catch(() => "")) ?? "").includes("閉じる"));
    check("375: 開くとリンクが見える", await nav.getByRole("link").first().isVisible().catch(() => false));
    await page.keyboard.press("Escape");
    check("375: Esc で閉じ、フォーカスがボタンに戻る",
      (await toggle.getAttribute("aria-expanded").catch(() => null)) === "false" && (await toggle.evaluate((el) => el === document.activeElement).catch(() => false)));
    await toggle.click().catch(() => {});
    await nav.getByRole("link").nth(1).click().catch(() => {});
    check("375: リンクを押すと閉じる", (await toggle.getAttribute("aria-expanded").catch(() => null)) === "false");
    await context.close();
  }
  {
    const { context, page } = await open({ viewport: { width: 1280, height: 900 } });
    check("1280: メニューのボタンは出ない", !(await page.locator(".nav-toggle").isVisible().catch(() => true)));
    check("1280: ナビのリンクが見える",
      await page.getByRole("navigation", { name: "グローバルナビゲーション" }).getByRole("link").first().isVisible().catch(() => false));
    await context.close();
  }

  // 4. JS なしでも全部読める
  {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    await page.goto(base + "/", { waitUntil: "networkidle" });
    const hidden = await page.evaluate(() => Array.from(document.querySelectorAll("main h2"))
      .filter((h) => !h.checkVisibility()).map((h) => h.textContent.trim()));
    check("JS なし: 節の見出しがすべて見える", (await page.locator("main h2").count()) > 0 && hidden.length === 0, hidden.join(","));
    check("JS なし: ナビのリンクが見える",
      await page.getByRole("navigation", { name: "グローバルナビゲーション" }).getByRole("link").first().isVisible().catch(() => false));
    check("JS なし: メニューのボタンは出ない", !(await page.locator(".nav-toggle").isVisible().catch(() => true)));
    await context.close();
  }

  // 5. スキップリンクと、動きを減らす設定
  {
    const { context, page } = await open({ reducedMotion: "reduce" });
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "本文へスキップ" });
    check("最初の Tab で「本文へスキップ」にフォーカスが来る", await skip.evaluate((el) => el === document.activeElement).catch(() => false));
    await page.keyboard.press("Enter");
    check("スキップすると main にフォーカスが移る", await page.evaluate(() => document.activeElement && document.activeElement.id === "main-content"));
    const sb = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
    check("reduce: スクロールは滑らかにしない（scroll-behavior: auto）", sb === "auto", sb);
    const tr = await page.evaluate(() => { const el = document.querySelector(".nav-toggle-icon"); return el ? getComputedStyle(el).transitionDuration : "要素なし"; });
    check("reduce: 動きを止める（メニューの印の transition-duration 0s）", tr !== "要素なし" && tr.split(",").every((d) => parseFloat(d) === 0), tr);
    await context.close();
    // 対照: 設定が無いときは滑らかにスクロールし、動きがある
    const n = await open();
    const nsb = await n.page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
    const ntr = await n.page.evaluate(() => { const el = document.querySelector(".nav-toggle-icon"); return el ? getComputedStyle(el).transitionDuration : "要素なし"; });
    check("対照: 設定なしでは smooth で、メニューの印に動きがある", nsb === "smooth" && ntr !== "要素なし" && parseFloat(ntr) > 0, `${nsb} ${ntr}`);
    await n.context.close();
  }

  // 6. 文字と地の色の比（WCAG 2.1 AA の本文 4.5:1）。対照: 注記の色を薄くすると落ちること
  {
    const { context, page } = await open();
    const targets = ["body p", "main li", ".section-note", ".hero p", ".site-footer p", ".site-footer a", ".global-nav a", ".is-slot", "dd"];
    for (const t of targets) {
      const r = await contrastOf(page, t);
      check(`色の比 ${t} が 4.5:1 以上`, r.min >= 4.5, `${r.min.toFixed(2)}:1 ${r.detail}`);
    }
    await page.addStyleTag({ content: ".section-note { color: #BBBBBB !important; }" });
    const control = await contrastOf(page, ".section-note");
    check("対照: 注記を #BBB にすると 4.5:1 を割る（ものさしが効いている）", control.detail !== "要素なし" && control.min < 4.5, `${control.min.toFixed(2)}:1`);
    await context.close();
  }

  // 7. 紋章とロゴの画像。SVG は書体に頼らない（<text> を持たない）
  {
    const context = await browser.newContext();
    for (const file of ["crest.svg", "crest-steel.svg", "crest-rust.svg", "crest-mono.svg"]) {
      const r = await context.request.get(`${base}/${file}`);
      const body = r.status() === 200 ? await r.text() : "";
      check(`${file} が SVG として 200 で読める`, r.status() === 200 && (r.headers()["content-type"] ?? "").includes("image/svg+xml"),
        `${r.status()} ${r.headers()["content-type"]}`);
      check(`${file} は <text> を持たず、菱形 2 つと金具 4 つがある`,
        !/<text/.test(body) && (body.match(/<rect /g) ?? []).length === 4 && (body.match(/<path /g) ?? []).length >= 3);
    }
    for (const file of ["logo-color.png", "logo-steel.png", "favicon-32.png", "apple-touch-icon.png"]) {
      const r = await context.request.get(`${base}/${file}`);
      check(`${file} が PNG として 200 で読める`, r.status() === 200 && (r.headers()["content-type"] ?? "").includes("image/png"),
        `${r.status()} ${r.headers()["content-type"]}`);
    }
    // ロゴは透過（地の色の上に置くため）。左上の画素が透明で、中に描かれた画素がある
    {
      const p = await context.newPage();
      await p.goto(base + "/", { waitUntil: "networkidle" });
      for (const file of ["logo-color.png", "logo-steel.png"]) {
        const a = await p.evaluate(async (src) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.naturalWidth; c.height = img.naturalHeight;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const { data } = ctx.getImageData(0, 0, c.width, c.height);
          let opaque = 0;
          for (let i = 3; i < data.length; i += 4) if (data[i] > 200) opaque += 1;
          return { corner: data[3], opaque: opaque / (data.length / 4) };
        }, `${base}/${file}`).catch((e) => ({ corner: -1, opaque: 0, e: e.message }));
        check(`${file} は透過で、絵がある（左上の不透明度 0、塗りの画素 5% 以上）`, a.corner === 0 && a.opaque > 0.05,
          `corner=${a.corner} opaque=${(a.opaque * 100).toFixed(1)}%`);
      }
      await p.close();
    }
    // 本番の Worker と同じ 3 つのヘッダー
    const r = await context.request.get(`${base}/`);
    const h = r.headers();
    check("セキュリティヘッダーが 3 つ付く",
      h["x-content-type-options"] === "nosniff" && h["referrer-policy"] === "strict-origin-when-cross-origin" && h["x-frame-options"] === "SAMEORIGIN",
      JSON.stringify([h["x-content-type-options"], h["referrer-policy"], h["x-frame-options"]]));
    await context.close();
  }
} catch (e) {
  console.log(`FAIL 例外: ${e.message}`);
  failed += 1;
}

await browser.close();
console.log(failed === 0 ? "結果: すべて PASS" : `結果: FAIL ${failed} 件`);
process.exit(failed === 0 ? 0 : 1);
