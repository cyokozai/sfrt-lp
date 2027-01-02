// ページの検査。節の並び（実在の貨物鉄道会社のトップの型）、ヘッダー、メインビジュアルの差し替え用の絵、
// 輸送状況の帯、お知らせの種別の切り替え、サービスのご案内・貨物鉄道の特長・会社情報の札、フッターのサイトマップ、
// 見出しの構造、JS なしの表示、横スクロール、エラー、メニューの開閉、動きを減らす設定、文字と地の色の比、
// 紋章とロゴの画像、書体、印刷、ヘッダーを確かめる。
// 実行: docker compose --profile screenshot run --rm --build e2e
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const base = process.env.BASE_URL ?? "http://caddy";
const WIDTHS = [375, 768, 1280];
let failed = 0;

const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failed += 1;
};

// ---- 文字列を調べるだけの検査器（対照のため、ページと切り離してある） ----

// 紋章 SVG の色。ガイドラインの組み合わせ: カラー基本 = 菱形・文字 赤錆／金具 鋼灰、鋼灰地版 = 金具 赤錆、
// 赤錆地版 = 金具 鋼灰、黒一色 = すべて墨、鋼灰地・赤錆地の菱形と文字は白抜き。
// 返すのは食い違いの一覧（空なら合っている）
function crestColorProblems(svg, want) {
  const problems = [];
  const lower = (s) => s.toLowerCase();
  const rects = [...svg.matchAll(/<rect [^>]*fill="([^"]+)"/g)].map((m) => lower(m[1]));
  const strokes = [...svg.matchAll(/<path [^>]*fill="none"[^>]*stroke="([^"]+)"/g)].map((m) => lower(m[1]));
  const glyph = [...svg.matchAll(/<path [^>]*d="[^"]{200,}"[^>]*fill="([^"]+)"/g)].map((m) => lower(m[1]));
  if (rects.length !== 4 || !rects.every((c) => c === lower(want.fitting))) problems.push(`金具 ${rects.join(",")} ≠ ${want.fitting}`);
  if (strokes.length !== 2 || !strokes.every((c) => c === lower(want.mark))) problems.push(`菱形 ${strokes.join(",")} ≠ ${want.mark}`);
  if (glyph.length !== 1 || glyph[0] !== lower(want.mark)) problems.push(`文字 ${glyph.join(",")} ≠ ${want.mark}`);
  return problems;
}

// main.js が見た目の class（.foo）で要素を探していないか（制約 4 節: JS から触る要素は data-* で指す）
const jsUsesClassSelector = (src) => /querySelector(All)?\(\s*(['"`])[^'"`]*\.[A-Za-z_-]/.test(src);

// worker.js の headers.set("名前", "値") を取り出す
const workerHeaders = (src) => Object.fromEntries([...src.matchAll(/headers\.set\(\s*"([^"]+)"\s*,\s*"([^"]*)"\s*\)/g)].map((m) => [m[1].toLowerCase(), m[2]]));

// HTML が使う class のうち、CSS に定義（.名前）が無いもの
const classesWithoutCss = (classes, css) => classes.filter((c) => !new RegExp(`\\.${c.replace(/[-]/g, "\\-")}(?![\\w-])`).test(css));

// :root で定義して、どこからも var(--名前) で参照していないカスタムプロパティ
const unusedCustomProps = (css) => [...css.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((m) => m[1])
  .filter((n, i, a) => a.indexOf(n) === i && !new RegExp(`var\\(${n}[,)]`).test(css));

// 芝山貨物として作った数字が無いか。札（[ここに…]）、特長の番号（01〜03）、CO2 の 2 を除いて、数字が残っていれば返す
const madeUpNumbers = (text) => text.replace(/\[[^\]]*\]/g, "").replace(/\b0[1-3]\b/g, "").replace(/CO\s*[2₂]/g, "").match(/[0-9０-９]+/g) ?? [];

// Google Fonts の応答を、検査の間だけ URL ごとに覚えて使い回す。コンテキストを開くたびに書体を取り直すと、
// 回線が遅いときに networkidle まで何十秒もかかり、検査が書体の待ちで落ちる（2026-12-29 実測: 最初の読み込みで 60 秒超）
const fontCache = new Map();
const FONT_HOSTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
async function serveFont(route) {
  const url = route.request().url();
  let hit = fontCache.get(url);
  // 回線が切れることがあるので 3 回まで取り直す。取れなければ中断し、エラーとして検査に出す
  for (let attempt = 1; !hit && attempt <= 3; attempt += 1) {
    try {
      const r = await route.fetch({ timeout: 120000 });
      hit = { status: r.status(), headers: r.headers(), body: await r.body() };
      if (r.ok()) fontCache.set(url, hit);
    } catch (e) {
      if (attempt === 3) return route.abort();
    }
  }
  await route.fulfill(hit);
}
const chromiumBrowser = await chromium.launch();
const browser = {
  newContext: async (options) => {
    const context = await chromiumBrowser.newContext(options);
    await context.route(FONT_HOSTS, serveFont);
    return context;
  },
  close: () => chromiumBrowser.close(),
};
// 最初に 1 回だけ、時間の上限を長くして書体を取り込む
{
  const context = await browser.newContext();
  await (await context.newPage()).goto(base + "/", { waitUntil: "networkidle", timeout: 300000 });
  await context.close();
}

// 画面の外（右端より外・左端より外）へ出ている要素。overflow-x: clip が隠したものも拾うよう、
// scrollWidth ではなく全要素の矩形で見る。画面外へ出す読み上げ用の要素（1px 四方以下）は除く
const offscreenElements = (page) => page.evaluate(() => {
  const w = window.innerWidth;
  return Array.from(document.querySelectorAll("body *")).flatMap((el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 && r.height <= 1) return [];
    return r.right > w + 0.5 || r.left < -0.5 ? [`${el.tagName.toLowerCase()}#${el.id}.${el.className} left=${r.left.toFixed(1)} right=${r.right.toFixed(1)}`] : [];
  });
});

// 開いて、コンソールのエラーと 400 以上の応答を集める
async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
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

// 文字の色と、その後ろの地の色（背景色を持つ祖先をたどる）の比。WCAG 2.1 の式。
// paper: true のときは地を白紙とみなす（印刷では背景の色が紙に出ないため）
const contrastOf = (page, selector, paper = false) => page.evaluate(({ selector, paper }) => {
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
  // 文字を直接持ち、画面に出ている要素だけを見る
  const els = Array.from(document.querySelectorAll(selector)).filter((el) =>
    el.checkVisibility() && Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim()));
  if (els.length === 0) return { min: 0, detail: "要素なし", n: 0 };
  let min = Infinity;
  let detail = "";
  for (const el of els) {
    const fg = parse(getComputedStyle(el).color);
    let node = el;
    let bg = null;
    while (!paper && node && node.nodeType === 1) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c && c.a > 0) { bg = c; break; }
      node = node.parentElement;
    }
    bg = bg ?? { r: 255, g: 255, b: 255, a: 1 };
    const [l1, l2] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    if (ratio < min) { min = ratio; detail = `${el.tagName.toLowerCase()}.${el.className} 「${el.textContent.trim().slice(0, 12)}」 ${getComputedStyle(el).color} on rgb(${bg.r}, ${bg.g}, ${bg.b})`; }
  }
  return { min, detail, n: els.length };
}, { selector, paper });

// 要素の地の色（rgb(…) の文字列）
const bgOf = (page, selector) => page.evaluate((s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).backgroundColor : "要素なし"; }, selector);
const RUST = "rgb(179, 58, 42)";
const STEEL = "rgb(47, 58, 66)";

// お知らせの行のうち、画面に出ているものの種別
const visibleNewsKinds = (page) => page.evaluate(() => Array.from(document.querySelectorAll("[data-news-item]"))
  .filter((li) => li.checkVisibility()).map((li) => li.dataset.newsKind));

try {
  // 1. 見出しの構造・節の並び・ページ内リンク・架空の表示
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
    // 実在の貨物鉄道会社のトップの型: 写真 → 輸送状況 → お知らせ → サービス → 特長 → 安全 → 会社 → 採用 → お問い合わせ
    const order = ["hero", "status", "news", "service", "features", "safety", "company", "recruit", "contact"];
    const got = sections.map((s) => s.id).filter((id) => order.includes(id));
    check("main の節がこの順に並ぶ: " + order.join("→"), got.join() === order.join(), sections.map((s) => s.id).join("→"));
    check("各節（お問い合わせを含む）の aria-labelledby が「id-heading」の見出しを指す", sections.length >= order.length && sections.every((s) => s.ok),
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

  // 2. ヘッダー: ナビの項目、電話番号の札、お問い合わせのボタン、ナビの帯の色
  {
    const { context, page } = await open();
    const navNames = await page.getByRole("navigation", { name: "グローバルナビゲーション" }).getByRole("link").allInnerTexts();
    const wantNav = ["サービスのご案内", "貨物鉄道の特長", "安全への取り組み", "会社情報", "採用情報"];
    check("ナビの項目がこの順: " + wantNav.join("／"), navNames.map((s) => s.trim()).join() === wantNav.join(), navNames.join("／"));
    const header = await page.locator("header").innerText().catch(() => "");
    check("ヘッダーに電話番号の札と受付時間の札がある（番号は作らない）", header.includes("[ここに電話番号]") && /受付時間/.test(header) && !/\d{2,4}-\d{2,4}-\d{3,4}/.test(header), header.replace(/\s+/g, " ").slice(0, 120));
    const contact = page.locator("header").getByRole("link", { name: "お問い合わせ" });
    check("ヘッダーに「お問い合わせ」のリンクがあり、#contact へ行く", (await contact.count()) === 1 && (await contact.getAttribute("href")) === "#contact");
    check("お問い合わせのボタンは赤錆", (await contact.evaluate((e) => getComputedStyle(e).backgroundColor).catch(() => "")) === RUST);
    check("1280: ナビの帯は鋼灰", (await bgOf(page, "header nav")) === STEEL, await bgOf(page, "header nav"));
    await context.close();
  }

  // 3. メインビジュアル: 差し替え用の絵（写真準備中）。文字を写真の上に重ねない。スライドの部品を残さない
  for (const width of WIDTHS) {
    const { context, page } = await open({ viewport: { width, height: 900 } });
    const h = await page.evaluate(() => {
      const hero = document.querySelector("#hero");
      const img = hero && hero.querySelector("img");
      if (!img) return null;
      const ir = img.getBoundingClientRect();
      // 画像の矩形と重なる、文字を持つ要素（「写真準備中」の札を除く）
      const overlaps = Array.from(hero.querySelectorAll("*")).filter((el) => !el.closest("[data-placeholder-label]") && el !== img
        && Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim()))
        .filter((el) => { const r = el.getBoundingClientRect(); return r.left < ir.right - 1 && r.right > ir.left + 1 && r.top < ir.bottom - 1 && r.bottom > ir.top + 1; })
        .map((el) => el.textContent.trim().slice(0, 12));
      const label = hero.querySelector("[data-placeholder-label]");
      return {
        placeholder: img.classList.contains("is-placeholder"), rendering: getComputedStyle(img).imageRendering,
        label: label ? label.textContent.trim() : null, overlaps, wide: ir.width / ir.height,
        carousel: document.querySelectorAll('[aria-roledescription="carousel"], [data-carousel], [data-carousel-next]').length,
      };
    });
    check(`${width}: メインビジュアルに差し替え用の絵（is-placeholder・pixelated・「写真準備中」の札）`,
      !!h && h.placeholder && h.rendering === "pixelated" && h.label === "写真準備中", JSON.stringify(h && { p: h.placeholder, r: h.rendering, l: h.label }));
    check(`${width}: メインビジュアルは横長（幅 > 高さ × 1.3）`, !!h && h.wide > 1.3, h ? h.wide.toFixed(2) : "画像なし");
    check(`${width}: キャッチなどの文字が絵の上に重ならない`, !!h && h.overlaps.length === 0, h ? h.overlaps.join(",") : "");
    if (width === 1280) {
      check("スライドの部品（carousel）を残さない", !!h && h.carousel === 0, h ? String(h.carousel) : "");
      // 対照: 絵の上に文字を置くと、重なりの検査が拾う
      const control = await page.evaluate(() => {
        const img = document.querySelector("#hero img");
        const p = document.createElement("p");
        p.textContent = "重ねた文字";
        p.style.cssText = "position:absolute;z-index:5";
        const r = img.getBoundingClientRect();
        p.style.left = `${r.left + window.scrollX + 20}px`;
        p.style.top = `${r.top + window.scrollY + 20}px`;
        document.querySelector("#hero").appendChild(p);
        const pr = p.getBoundingClientRect();
        const hit = pr.left < r.right && pr.right > r.left && pr.top < r.bottom && pr.bottom > r.top;
        p.remove();
        return hit;
      });
      check("対照: 絵の上に文字を置くと、重なりとして検出できる", control);
    }
    await context.close();
  }

  // 社名（h1）は 1 行で、面からはみ出さない。面が一番狭くなる 1024 と、375・1280 で見る
  for (const width of [375, 1024, 1280]) {
    const { context, page } = await open({ viewport: { width, height: 900 } });
    await page.evaluate(() => document.fonts.ready);
    const measure = () => page.evaluate(() => { const h = document.querySelector("h1"); const img = document.querySelector("#hero img").getBoundingClientRect(); const r = h.getBoundingClientRect(); const limit = img.left > r.left ? img.left : window.innerWidth; const lh = parseFloat(getComputedStyle(h).lineHeight); return { lines: Math.round(r.height / lh), fits: h.scrollWidth <= h.clientWidth + 0.5 && r.right <= limit + 0.5, right: Math.round(r.right), limit: Math.round(limit) }; });
    const t = await measure();
    check(`${width}: 社名（h1）は 1 行で、キャッチの面からはみ出さない`, t.lines === 1 && t.fits, JSON.stringify(t));
    if (width === 1024) {
      await page.addStyleTag({ content: "h1 { font-size: 3rem !important; }" });
      const c = await measure();
      check("対照: h1 を 3rem にすると、はみ出し（絵にかかる）として検出する", !(c.lines === 1 && c.fits), JSON.stringify(c));
    }
    await context.close();
  }

  // キャッチの文は文節の切れ目（「、」の後）でだけ折れる。「遠／くへ。」のような語の途中の折り返しを拾う
  const catchBreaks = (page) => page.evaluate(() => {
    const p = document.querySelector("#hero h1 + p");
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const chars = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      for (let i = 0; i < n.length; i += 1) {
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const rect = r.getClientRects()[0];
        if (rect) chars.push({ c: n.data[i], top: Math.round(rect.top) });
      }
    }
    const bad = [];
    for (let i = 1; i < chars.length; i += 1) {
      if (chars[i].top > chars[i - 1].top + 2 && chars[i - 1].c !== "、") bad.push(chars.slice(Math.max(0, i - 2), i).map((x) => x.c).join("") + "／" + chars.slice(i, i + 2).map((x) => x.c).join(""));
    }
    return { text: chars.map((x) => x.c).join(""), bad };
  });
  for (const width of [375, 768, 1024, 1280]) {
    const { context, page } = await open({ viewport: { width, height: 900 } });
    await page.evaluate(() => document.fonts.ready);
    const b = await catchBreaks(page);
    check(`${width}: キャッチの文は「、」の後でだけ折れる`, b.text.length > 0 && b.bad.length === 0, b.bad.join(" ") || b.text);
    if (width === 375) {
      await page.addStyleTag({ content: "#hero h1 + p { word-break: normal !important; overflow-wrap: anywhere !important; width: 5em !important; }" });
      const c = await catchBreaks(page);
      check("対照: キャッチの幅を 5 文字にすると、語の途中の折り返しとして検出する", c.bad.length > 0, c.bad.join(" "));
    }
    await context.close();
  }

  // 4. 輸送状況の帯
  {
    const { context, page } = await open();
    const s = await page.evaluate(() => {
      const sec = document.querySelector("#status");
      if (!sec) return null;
      const more = Array.from(sec.querySelectorAll("a, span, p")).find((e) => e.textContent.includes("詳しく見る"));
      return { text: sec.innerText, more: more ? { tag: more.tagName, href: more.hasAttribute("href"), text: more.textContent.trim() } : null,
        bg: getComputedStyle(sec).backgroundColor, width: sec.getBoundingClientRect().width, vw: document.documentElement.clientWidth };
    });
    check("輸送状況: 「現在の輸送状況」「[ここに日時] 現在」「[ここに輸送状況]」の札がある",
      !!s && s.text.includes("現在の輸送状況") && /\[ここに日時\]\s*現在/.test(s.text) && s.text.includes("[ここに輸送状況]"), s ? s.text.replace(/\s+/g, " ") : "節なし");
    check("輸送状況: 「詳しく見る」は href を持たず、準備中と書く", !!s && !!s.more && !s.more.href && /準備中/.test(s.more.text), JSON.stringify(s && s.more));
    check("輸送状況: 帯は画面の幅いっぱいで、地の色がある", !!s && Math.abs(s.width - s.vw) < 1 && s.bg !== "rgba(0, 0, 0, 0)", s ? `${s.width}/${s.vw} ${s.bg}` : "");
    await context.close();
  }

  // 5. お知らせ: 種別で切り替えるタブ（WAI-ARIA の tabs。選ぶと同時に切り替わる）。JS なしでは全件が見え、タブは出ない
  {
    const { context, page } = await open();
    const all = await visibleNewsKinds(page);
    const kinds = Array.from(new Set(all));
    check("お知らせ: 行が 3 件以上あり、種別が 3 つ以上ある", all.length >= 3 && kinds.length >= 3, all.join(","));
    const row = await page.evaluate(() => {
      const li = document.querySelector("[data-news-item]");
      return li ? { date: !!li.querySelector(".num"), label: !!li.querySelector("[data-news-label]"), text: li.innerText.replace(/\s+/g, " ") } : null;
    });
    check("お知らせ: 行は日付・種別ラベル・見出し（中身は札）", !!row && row.date && row.label && row.text.includes("[ここに日付]") && /\[ここに.*見出し\]/.test(row.text), JSON.stringify(row));
    const tablist = page.getByRole("tablist", { name: "お知らせの種別" });
    check("お知らせ: タブの一覧に名前がある（role=tablist、お知らせの種別）", (await tablist.count()) === 1 && (await tablist.isVisible().catch(() => false)));
    const tabs = tablist.getByRole("tab");
    const names = (await tabs.allInnerTexts()).map((s) => s.trim());
    check("お知らせ: タブは「すべて」と各種別", names[0] === "すべて" && ["お知らせ", "ニュースリリース", "ダイヤ改正"].every((n) => names.includes(n)), names.join("／"));
    // 選ばれているタブ（aria-selected=true）と、Tab で止まるタブ（tabindex=0）の名前
    const state = () => tabs.evaluateAll((ts) => ({
      selected: ts.filter((t) => t.getAttribute("aria-selected") === "true").map((t) => t.textContent.trim()),
      stops: ts.filter((t) => t.tabIndex === 0).map((t) => t.textContent.trim()),
      focused: ts.filter((t) => t === document.activeElement).map((t) => t.textContent.trim()),
    }));
    const s0 = await state();
    check("お知らせ: 最初は「すべて」だけが aria-selected=true で、Tab で止まるのもそれだけ", s0.selected.join() === "すべて" && s0.stops.join() === "すべて", JSON.stringify(s0));
    const panel = await page.evaluate(() => {
      const p = document.querySelector('[role="tabpanel"]');
      const tabsEls = Array.from(document.querySelectorAll('[role="tab"]'));
      return p ? { id: p.id, labelledby: p.getAttribute("aria-labelledby"), controls: tabsEls.every((t) => t.getAttribute("aria-controls") === p.id),
        selectedId: (tabsEls.find((t) => t.getAttribute("aria-selected") === "true") || {}).id, hasItems: p.querySelectorAll("[data-news-item]").length } : null;
    });
    check("お知らせ: 行の一覧は tabpanel で、どのタブも aria-controls で指し、選んだタブを aria-labelledby で指す",
      !!panel && panel.controls && panel.hasItems >= 3 && !!panel.selectedId && panel.labelledby === panel.selectedId, JSON.stringify(panel));
    await tablist.getByRole("tab", { name: "ニュースリリース" }).click().catch(() => {});
    const afterClick = await visibleNewsKinds(page);
    const s1 = await state();
    check("お知らせ: 「ニュースリリース」を押すと、その種別の行だけが見える", afterClick.length > 0 && afterClick.every((k) => k === "release") && afterClick.length < all.length, afterClick.join(","));
    check("お知らせ: 押したタブだけが aria-selected=true で、Tab で止まるのもそれだけ", s1.selected.join() === "ニュースリリース" && s1.stops.join() === "ニュースリリース", JSON.stringify(s1));
    const lb = await page.evaluate(() => { const id = document.querySelector('[role="tab"][aria-selected="true"]')?.id; return !!id && document.querySelector('[role="tabpanel"]')?.getAttribute("aria-labelledby") === id; });
    check("お知らせ: 切り替えると tabpanel の aria-labelledby も選んだタブに替わる", lb);
    // キーボード: → で次のタブへ移って切り替わる。End で最後、Home で最初、最後で → なら最初へ戻る
    await tablist.getByRole("tab", { name: "ニュースリリース" }).focus().catch(() => {});
    await page.keyboard.press("ArrowRight");
    const byKey = await visibleNewsKinds(page);
    const s2 = await state();
    check("お知らせ: キーボード（→）で「ダイヤ改正」に移って切り替わる", s2.focused.join() === "ダイヤ改正" && s2.selected.join() === "ダイヤ改正" && byKey.length > 0 && byKey.every((k) => k === "timetable"), JSON.stringify({ ...s2, byKey }));
    await page.keyboard.press("ArrowRight");
    const s3 = await state();
    check("お知らせ: 最後のタブで → を押すと最初の「すべて」へ戻り、全件が見える", s3.focused.join() === "すべて" && s3.selected.join() === "すべて" && (await visibleNewsKinds(page)).length === all.length, JSON.stringify(s3));
    await page.keyboard.press("ArrowLeft");
    const s4 = await state();
    check("お知らせ: 最初のタブで ← を押すと最後の「ダイヤ改正」へ移る", s4.focused.join() === "ダイヤ改正" && s4.selected.join() === "ダイヤ改正", JSON.stringify(s4));
    await page.keyboard.press("Home");
    const s5 = await state();
    await page.keyboard.press("End");
    const s6 = await state();
    check("お知らせ: Home で最初、End で最後のタブへ移る", s5.selected.join() === "すべて" && s6.selected.join() === "ダイヤ改正" && s6.focused.join() === "ダイヤ改正", JSON.stringify({ s5, s6 }));
    await page.keyboard.press("Tab");
    const leftTablist = s6.focused.length === 1 && await page.evaluate(() => !document.activeElement.closest('[role="tablist"]'));
    check("お知らせ: タブから Tab を押すと、タブの一覧の外へ出る（タブを 1 つずつ渡らない）", leftTablist);
    await context.close();
  }
  {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(base + "/", { waitUntil: "networkidle" });
    const total = await page.locator("[data-news-item]").count();
    const shown = (await visibleNewsKinds(page)).length;
    check("JS なし: お知らせの行が全件見える", total >= 3 && shown === total, `${shown}/${total}`);
    check("JS なし: 切り替えのタブは出ない", !(await page.locator("[data-news-tabs]").isVisible().catch(() => true)));
    check("JS なし: 行の一覧に tabpanel の役割を付けない（タブの無いパネルにしない）", (await page.locator('[role="tabpanel"]').count()) === 0);
    await context.close();
  }

  // 6. サービスのご案内・貨物鉄道の特長・会社情報: 実サイトで確かめた事業の語、数字を作らない、札
  {
    const { context, page } = await open();
    const svc = await page.evaluate(() => {
      const s = document.querySelector("#service");
      return s ? { h3: Array.from(s.querySelectorAll("h3")).map((h) => h.textContent.trim()), text: s.innerText } : null;
    });
    const wantSvc = ["コンテナ輸送", "車扱輸送", "コンテナのサイズ・種類", "時刻・料金・輸送日数"];
    check("サービス: 項目がこの順: " + wantSvc.join("／"), !!svc && svc.h3.join() === wantSvc.join(), svc ? svc.h3.join("／") : "節なし");
    check("サービス: 「複合一貫輸送」と戸口から戸口への語がある", !!svc && svc.text.includes("複合一貫輸送") && svc.text.includes("戸口から戸口"));
    const pageText = await page.locator("body").innerText();
    check("前の版の「貨車による輸送」「駅での積み替え」が残っていない", !/貨車による輸送|駅での積み替え/.test(pageText));
    check("サービス: 各項目に準備中の札がある", !!svc && (svc.text.match(/準備中/g) ?? []).length >= 4, svc ? String((svc.text.match(/準備中/g) ?? []).length) : "");
    const feat = await page.evaluate(() => {
      const s = document.querySelector("#features");
      return s ? { h3: Array.from(s.querySelectorAll("h3")).map((h) => h.textContent.replace(/\s+/g, " ").trim()), text: s.innerText,
        bg: getComputedStyle(s).backgroundColor, width: s.getBoundingClientRect().width, vw: document.documentElement.clientWidth } : null;
    });
    const wantFeat = [/^01\s*一度に大量に運べる$/, /^02\s*時間どおりに運べる$/, /^03\s*全国のネットワークにつながる$/, /CO2|CO₂|環境/];
    check("特長: 01 大量／02 時間どおり／03 全国のネットワーク／環境（CO2）", !!feat && feat.h3.length === 4 && wantFeat.every((re, i) => re.test(feat.h3[i])), feat ? feat.h3.join("／") : "節なし");
    check("特長: 鋼灰の全面の帯", !!feat && feat.bg === STEEL && Math.abs(feat.width - feat.vw) < 1, feat ? `${feat.bg} ${feat.width}/${feat.vw}` : "");
    const numbers = [...madeUpNumbers(svc ? svc.text : ""), ...madeUpNumbers(feat ? feat.text : "")];
    check("サービス・特長: 芝山貨物としての数字を作らない（札・番号を除き数字なし）", !!svc && !!feat && numbers.length === 0, numbers.join(","));
    check("対照: 数字の検査は「トラック 65 台分」を拾い、「[ここに台数]」「01」「CO2」は通す",
      madeUpNumbers("トラック 65 台分").join() === "65" && madeUpNumbers("01 トラック [ここに台数] 台分 CO2").length === 0);
    check("特長: JR貨物の文言（26両分・65台分・約140ヶ所・約400本・11分の1）を写さない", !/26両|65台|140ヶ所|400本|11分の1/.test(pageText));
    const company = await page.evaluate(() => Array.from(document.querySelectorAll("#company dl > div")).map((d) => ({
      dt: d.querySelector("dt")?.textContent.trim(), dd: d.querySelector("dd")?.textContent.trim(),
    })));
    const others = company.filter((r) => r.dt !== "社名" && r.dt !== "英名");
    check("会社情報: 社名・英名があり、それ以外はすべて札", company.some((r) => r.dt === "社名" && r.dd === "芝山貨物鐵道輸送") && company.some((r) => r.dt === "英名")
      && others.length >= 3 && others.every((r) => /^\[ここに.+\]$/.test(r.dd)), company.map((r) => `${r.dt}=${r.dd}`).join(" / "));
    for (const [id, word] of [["safety", "安全報告書"], ["recruit", "採用"]]) {
      const t = await page.locator(`#${id}`).innerText().catch(() => "");
      check(`${id}: ${word}は準備中と書く`, t.includes(word) && t.includes("準備中"), t.replace(/\s+/g, " ").slice(0, 60));
    }
    const contactText = await page.locator("#contact").innerText().catch(() => "");
    check("お問い合わせ: 電話番号は札", contactText.includes("[ここに電話番号]"), contactText.replace(/\s+/g, " ").slice(0, 60));
    await context.close();
  }

  // 7. フッター: 大きなサイトマップ（ナビと同じ項目＋お問い合わせ）、ロゴ、架空の会社である旨、著作権表示
  {
    const { context, page } = await open();
    const f = await page.evaluate(() => {
      const nav = document.querySelector('footer nav[aria-label="フッターナビゲーション"]');
      return {
        links: nav ? Array.from(nav.querySelectorAll("a")).map((a) => a.textContent.trim()) : [],
        logo: !!document.querySelector("footer [data-logo]"),
        text: document.querySelector("footer")?.innerText ?? "",
      };
    });
    const want = ["サービスのご案内", "貨物鉄道の特長", "安全への取り組み", "会社情報", "採用情報", "お問い合わせ"];
    check("フッター: サイトマップにナビの項目とお問い合わせがすべてある", want.every((w) => f.links.includes(w)), f.links.join("／"));
    check("フッター: サイトマップは下の階層の項目も持つ（10 件以上）", f.links.length >= 10, String(f.links.length));
    check("フッター: ロゴ・架空の会社である旨・著作権表示", f.logo && /架空/.test(f.text) && /©/.test(f.text));
    // 下の階層の項目は、親の項目が指す節の中を指す（親子の組み違いを拾う）
    const misplaced = (sel) => page.evaluate((sel) => Array.from(document.querySelectorAll(`${sel} li > ul a`)).flatMap((a) => {
      const parent = a.closest("ul").closest("li").querySelector(":scope > a");
      const outer = parent && document.querySelector(parent.getAttribute("href"));
      const inner = document.querySelector(a.getAttribute("href"));
      return outer && inner && outer.contains(inner) ? [] : [`${parent ? parent.textContent.trim() : "?"} > ${a.textContent.trim()}`];
    }), sel);
    const bad = await misplaced('footer nav[aria-label="フッターナビゲーション"]');
    check("フッター: 下の階層の項目は、親の項目が指す節の中を指す", bad.length === 0, bad.join(" | "));
    const control = await page.evaluate(() => {
      const ul = document.querySelector('footer nav li > ul');
      const li = document.createElement("li");
      li.innerHTML = '<a href="#recruit">組み違い</a>';
      ul.appendChild(li);
      return true;
    }) && await misplaced('footer nav[aria-label="フッターナビゲーション"]');
    check("対照: サービスのご案内の下に採用情報への項目を足すと、組み違いとして検出する", control.some((s) => s.endsWith("組み違い")), control.join(" | "));
    await context.close();
  }

  // 8. 幅ごと: 横スクロールなし・ロゴの幅が 210px 以上・エラーなし
  for (const width of WIDTHS) {
    const { context, page, errors } = await open({ viewport: { width, height: 900 } });
    const m = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      logos: Array.from(document.querySelectorAll("[data-logo]")).map((e) => e.getBoundingClientRect().width),
      wordmarks: Array.from(document.querySelectorAll("[data-logo]")).map((e) => e.complete && e.naturalWidth > 0),
    }));
    check(`${width}: 横スクロールが出ない（scrollWidth）`, m.scrollWidth <= m.innerWidth, `${m.scrollWidth} > ${m.innerWidth}`);
    // scrollWidth は overflow-x: clip が隠したはみ出しを数えない。全要素の矩形で見る
    const off = await offscreenElements(page);
    check(`${width}: 画面の外へ出ている要素が無い（全要素の矩形）`, off.length === 0, off.slice(0, 3).join(" | "));
    // 丸めずに比べる。ロゴの最小幅は 200px で、210px 以上の余裕を持たせる
    check(`${width}: ロゴがあり、どれも幅 210px 以上（丸めず）で読み込めている`,
      m.logos.length > 0 && m.logos.every((w) => w >= 210) && m.wordmarks.every(Boolean), m.logos.map((w) => w.toFixed(2)).join(","));
    if (width === 375) {
      // 対照: 幅 2000px の要素を足すと、この検査は FAIL する
      await page.evaluate(() => {
        const d = document.createElement("div");
        d.id = "e2e-control-wide";
        d.style.cssText = "width:2000px;height:10px";
        document.body.appendChild(d);
      });
      const offControl = await offscreenElements(page);
      check("対照: 幅 2000px の要素を足すと、全要素の矩形の検査が検出する", offControl.some((s) => s.includes("e2e-control-wide")));
    }
    check(`${width}: エラー無し`, errors.length === 0, errors.join(" | "));
    await context.close();
  }

  // 9. メニューの開閉（狭い画面）
  {
    const { context, page } = await open({ viewport: { width: 375, height: 812 } });
    const toggle = page.locator("[data-nav-toggle]");
    const nav = page.getByRole("navigation", { name: "グローバルナビゲーション" });
    check("375: メニューのボタンが見える", await toggle.isVisible().catch(() => false));
    check("375: 最初は閉じている（aria-expanded=false、リンクが見えない）",
      (await toggle.getAttribute("aria-expanded").catch(() => null)) === "false" && !(await nav.getByRole("link").first().isVisible().catch(() => true)));
    check("375: aria-controls がメニューの一覧を指す",
      (await page.evaluate(() => { const t = document.querySelector("[data-nav-toggle]"); const id = t && t.getAttribute("aria-controls"); return !!id && !!document.getElementById(id); })));
    check("375: 電話番号の札とお問い合わせはメニューを閉じていても見える",
      await page.locator("header").getByRole("link", { name: "お問い合わせ" }).isVisible().catch(() => false)
      && await page.locator("header").getByText("[ここに電話番号]").isVisible().catch(() => false));
    await toggle.click().catch(() => {});
    check("375: 押すと開く（aria-expanded=true、名前が「閉じる」）",
      (await toggle.getAttribute("aria-expanded").catch(() => null)) === "true" && ((await toggle.getAttribute("aria-label").catch(() => "")) ?? "").includes("閉じる"));
    check("375: 開くとリンクが見える", await nav.getByRole("link").first().isVisible().catch(() => false));
    {
      const off = await offscreenElements(page);
      check("375: メニューを開いても画面の外へ出る要素が無い", off.length === 0, off.slice(0, 3).join(" | "));
    }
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
    check("1280: メニューのボタンは出ない", !(await page.locator("[data-nav-toggle]").isVisible().catch(() => true)));
    check("1280: ナビのリンクが見える",
      await page.getByRole("navigation", { name: "グローバルナビゲーション" }).getByRole("link").first().isVisible().catch(() => false));
    await context.close();
  }

  // 10. JS なしでも全部読める
  {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    await page.goto(base + "/", { waitUntil: "networkidle" });
    const hidden = await page.evaluate(() => Array.from(document.querySelectorAll("main h2, main h3"))
      .filter((h) => !h.checkVisibility()).map((h) => h.textContent.trim()));
    check("JS なし: 節と項目の見出しがすべて見える", (await page.locator("main h2").count()) > 0 && hidden.length === 0, hidden.join(","));
    check("JS なし: ナビのリンクが見える",
      await page.getByRole("navigation", { name: "グローバルナビゲーション" }).getByRole("link").first().isVisible().catch(() => false));
    check("JS なし: メニューのボタンは出ない", !(await page.locator("[data-nav-toggle]").isVisible().catch(() => true)));
    await context.close();
  }

  // 11. スキップリンクと、動きを減らす設定
  {
    const { context, page } = await open({ reducedMotion: "reduce" });
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "本文へスキップ" });
    check("最初の Tab で「本文へスキップ」にフォーカスが来る", await skip.evaluate((el) => el === document.activeElement).catch(() => false));
    await page.keyboard.press("Enter");
    check("スキップすると main にフォーカスが移る", await page.evaluate(() => document.activeElement && document.activeElement.id === "main-content"));
    const sb = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
    check("reduce: スクロールは滑らかにしない（scroll-behavior: auto）", sb === "auto", sb);
    const tr = await page.evaluate(() => { const el = document.querySelector("[data-nav-toggle] span"); return el ? getComputedStyle(el).transitionDuration : "要素なし"; });
    check("reduce: 動きを止める（メニューの印の transition-duration 0s）", tr !== "要素なし" && tr.split(",").every((d) => parseFloat(d) === 0), tr);
    await context.close();
    // 対照: 設定が無いときは滑らかにスクロールし、動きがある
    const n = await open();
    const nsb = await n.page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
    const ntr = await n.page.evaluate(() => { const el = document.querySelector("[data-nav-toggle] span"); return el ? getComputedStyle(el).transitionDuration : "要素なし"; });
    check("対照: 設定なしでは smooth で、メニューの印に動きがある", nsb === "smooth" && ntr !== "要素なし" && parseFloat(ntr) > 0, `${nsb} ${ntr}`);
    await n.context.close();
  }

  // 12. 文字と地の色の比（WCAG 2.1 AA の本文 4.5:1）。全部の文字を見る。対照: 注記の色を薄くすると落ちること
  for (const width of [375, 1280]) {
    const { context, page } = await open({ viewport: { width, height: 900 } });
    if (width === 375) await page.locator("[data-nav-toggle]").click();
    const r = await contrastOf(page, "body *");
    check(`${width}: 画面に出ている文字がすべて地と 4.5:1 以上`, r.n > 20 && r.min >= 4.5, `${r.min.toFixed(2)}:1 ${r.detail} n=${r.n}`);
    if (width === 1280) {
      await page.addStyleTag({ content: ".section-note { color: #BBBBBB !important; }" });
      const control = await contrastOf(page, ".section-note");
      check("対照: 注記を #BBB にすると 4.5:1 を割る（ものさしが効いている）", control.n > 0 && control.min < 4.5, `${control.min.toFixed(2)}:1`);
    }
    await context.close();
  }

  // 13. 紋章とロゴの画像。SVG は書体に頼らない（<text> を持たない）
  {
    const context = await browser.newContext();
    const root = await context.newPage();
    await root.goto(base + "/", { waitUntil: "networkidle" });
    const { rust, steel } = await root.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      return { rust: s.getPropertyValue("--rust").trim(), steel: s.getPropertyValue("--steel").trim() };
    });
    await root.close();
    const crestWant = {
      "crest.svg": { fitting: steel, mark: rust },            // カラー（基本）
      "crest-steel.svg": { fitting: rust, mark: "#ffffff" },  // 鋼灰地（金具は赤錆）
      "crest-rust.svg": { fitting: steel, mark: "#ffffff" },  // 赤錆地・反転（金具は鋼灰）
      "crest-mono.svg": { fitting: "#111111", mark: "#111111" }, // 黒一色（白地）
    };
    const crestBodies = {};
    for (const file of Object.keys(crestWant)) {
      const r = await context.request.get(`${base}/${file}`);
      const body = r.status() === 200 ? await r.text() : "";
      crestBodies[file] = body;
      check(`${file} が SVG として 200 で読める`, r.status() === 200 && (r.headers()["content-type"] ?? "").includes("image/svg+xml"),
        `${r.status()} ${r.headers()["content-type"]}`);
      check(`${file} は <text> を持たず、菱形 2 つと金具 4 つがある`,
        !/<text/.test(body) && (body.match(/<rect /g) ?? []).length === 4 && (body.match(/<path /g) ?? []).length >= 3);
      const problems = crestColorProblems(body, crestWant[file]);
      check(`${file} の金具・菱形・文字の色がガイドラインの組み合わせに合う`, problems.length === 0, problems.join(" / ") || `金具 ${crestWant[file].fitting}、菱形・文字 ${crestWant[file].mark}`);
    }
    {
      // 対照: 赤錆と鋼灰を入れ替えた SVG の文字列は、検査関数に通すと FAIL する
      const swap = (s) => s.replaceAll(rust.toLowerCase(), "@@").replaceAll(steel.toLowerCase(), rust.toLowerCase()).replaceAll("@@", steel.toLowerCase());
      const swapped = crestColorProblems(swap(crestBodies["crest.svg"] ?? ""), crestWant["crest.svg"]);
      check("対照: crest.svg の赤錆と鋼灰を入れ替えると、色の検査が食い違いを返す", swapped.length > 0, swapped.join(" / "));
      const swappedSteel = crestColorProblems(swap(crestBodies["crest-steel.svg"] ?? ""), crestWant["crest-steel.svg"]);
      check("対照: crest-steel.svg の金具を鋼灰にすると、色の検査が食い違いを返す", swappedSteel.length > 0, swappedSteel.join(" / "));
    }
    for (const file of ["logo-color.png", "logo-steel.png", "logo-mono.png", "favicon-32.png", "apple-touch-icon.png"]) {
      const r = await context.request.get(`${base}/${file}`);
      check(`${file} が PNG として 200 で読める`, r.status() === 200 && (r.headers()["content-type"] ?? "").includes("image/png"),
        `${r.status()} ${r.headers()["content-type"]}`);
    }
    // ロゴは透過（地の色の上に置くため）。左上の画素が透明で、中に描かれた画素がある
    {
      const p = await context.newPage();
      await p.goto(base + "/", { waitUntil: "networkidle" });
      for (const file of ["logo-color.png", "logo-steel.png", "logo-mono.png"]) {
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
    // 本番の Worker と同じヘッダー。src/worker.js（compose でマウント）の headers.set(...) を読み、Caddy の応答と照らす
    const r = await context.request.get(`${base}/`);
    const h = r.headers();
    const workerSrc = readFileSync(process.env.WORKER_JS ?? "/worker/worker.js", "utf8");
    const want = workerHeaders(workerSrc);
    const mismatch = (got, w) => Object.entries(w).filter(([k, v]) => got[k] !== v).map(([k, v]) => `${k}: ${got[k]} ≠ ${v}`);
    check("worker.js から headers.set が 3 つ以上取り出せる", Object.keys(want).length >= 3, Object.keys(want).join(","));
    check("Caddy の応答のヘッダーが worker.js の headers.set と一致する", mismatch(h, want).length === 0, mismatch(h, want).join(" | ") || JSON.stringify(want));
    {
      const changed = workerHeaders(workerSrc.replace("SAMEORIGIN", "DENY"));
      check("対照: worker.js の X-Frame-Options を DENY に変えると不一致を検出する", mismatch(h, changed).length > 0, mismatch(h, changed).join(" | "));
    }
    await context.close();
  }

  // 14. 書体: ガイドライン 06。社名は佑字 粛、英名・数字・札・案内は禅角ゴシック アンチック。Libre Franklin は使わない
  {
    const { context, page } = await open();
    await page.evaluate(() => document.fonts.ready);
    const fam = await page.evaluate(() => {
      const first = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).fontFamily.split(",")[0].replace(/["']/g, "").trim() : "要素なし"; };
      return {
        h1: first("h1"), en: first('#company [lang="en"]'), copyright: first(".copyright"), num: first(".num"), label: first("[data-news-label]"),
        tabular: document.querySelector(".num") ? getComputedStyle(document.querySelector(".num")).fontVariantNumeric : "",
        loaded: Array.from(new Set(Array.from(document.fonts).filter((f) => f.status === "loaded").map((f) => f.family.replace(/["']/g, "")))),
        links: Array.from(document.querySelectorAll('link[href*="fonts.googleapis.com"]')).map((l) => l.href).join(" "),
      };
    });
    check("書体: h1（社名）は Yuji Syuku", fam.h1 === "Yuji Syuku", fam.h1);
    for (const [name, v] of [["英名", fam.en], [".copyright", fam.copyright], [".num", fam.num], ["種別ラベル", fam.label]]) {
      check(`書体: ${name} は Zen Kaku Gothic Antique`, v === "Zen Kaku Gothic Antique", v);
    }
    check("書体: .num は tabular-nums", /tabular-nums/.test(fam.tabular), fam.tabular);
    check("書体: Google Fonts の <link> に Libre Franklin が無い", !/Libre/i.test(fam.links), fam.links);
    check("書体: 読み込めた書体に Libre Franklin が無く、Zen Kaku Gothic Antique と Yuji Syuku がある",
      !fam.loaded.includes("Libre Franklin") && fam.loaded.includes("Zen Kaku Gothic Antique") && fam.loaded.includes("Yuji Syuku"), fam.loaded.join(","));
    await context.close();
  }

  // 15. 菱形の印は紋章と同じ（正方形を 45° に置いた）比。四隅の金具は紋章の外で飾りに使わない
  {
    const { context, page } = await open();
    const d = await page.evaluate(() => Array.from(document.querySelectorAll("body *")).flatMap((el) => ["::before", "::after"].map((p) => getComputedStyle(el, p)))
      .filter((s) => s.content !== "none" && /polygon\(50% 0/.test(s.clipPath)).map((s) => ({ w: parseFloat(s.width), h: parseFloat(s.height), clip: s.clipPath })));
    check("菱形の印は幅 = 高さ（紋章と同じ、正方形を 45° に置いた比）", d.length > 0 && d.every((x) => Math.abs(x.w - x.h) < 0.01), d.map((x) => `${x.w}x${x.h}`).filter((s, i, a) => a.indexOf(s) === i).join(",") || "菱形なし");
    check("菱形の印は 4 辺の中点を結ぶ clip-path", d.every((x) => /^polygon\(50% 0(%|px)?, 100% 50%, 50% 100%, 0(%|px)? 50%\)$/.test(x.clip)), d[0]?.clip);
    await context.close();
    const css = await (await (await browser.newContext()).request.get(`${base}/style.css`)).text();
    check("四隅の金具を紋章の外で飾りに使わない（style.css に --fitting・金具の背景が無い）", !/--fitting|金具/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")));
  }

  // 16. 印刷: 背景の色は紙に出ないので、文字はすべて白紙の上で 4.5:1 以上。ロゴは黒一色版
  {
    const { context, page } = await open();
    await page.emulateMedia({ media: "print" });
    const r = await contrastOf(page, "body *", true);
    check("印刷: 出ている文字がすべて白紙の上で 4.5:1 以上（白文字が残らない）", r.n > 20 && r.min >= 4.5, `${r.min.toFixed(2)}:1 ${r.detail} n=${r.n}`);
    const logos = await page.evaluate(() => Array.from(document.querySelectorAll("img")).filter((i) => i.checkVisibility()).map((i) => i.getAttribute("src")));
    check("印刷: 白抜きのロゴ（logo-steel.png）は出ず、フッターは黒一色版（logo-mono.png）", !logos.includes("logo-steel.png") && logos.includes("logo-mono.png"), logos.join(","));
    await page.addStyleTag({ content: "@media print { #features h2 { color: #FFFFFF !important; } }" });
    const control = await contrastOf(page, "body *", true);
    check("対照: 印刷で白文字を 1 つ足すと検出する", control.min < 4.5, `${control.min.toFixed(2)}:1`);
    await page.emulateMedia({ media: "screen" });
    const screenLogos = await page.evaluate(() => Array.from(document.querySelectorAll("img")).filter((i) => i.checkVisibility()).map((i) => i.getAttribute("src")));
    check("画面では黒一色版のロゴは出ない", !screenLogos.includes("logo-mono.png"), screenLogos.join(","));
    await context.close();
  }

  // 17. main.js は data-* で指す。使わない class と変数を残さない。<img> の寸法。shot.mjs の既定
  {
    const context = await browser.newContext();
    const js = await (await context.request.get(`${base}/main.js`)).text();
    check("main.js が querySelector で見た目の class（.foo）を使っていない", !jsUsesClassSelector(js), (js.match(/querySelector(All)?\([^)]*\)/g) ?? []).join(" "));
    check("対照: 検査関数は querySelector('.nav-toggle') を検出し、[data-x] は通す",
      jsUsesClassSelector("document.querySelector('.nav-toggle')") && !jsUsesClassSelector("document.querySelector('[data-nav-toggle]')"));
    const css = await (await context.request.get(`${base}/style.css`)).text();
    const p = await context.newPage();
    await p.goto(base + "/", { waitUntil: "networkidle" });
    const classes = await p.evaluate(() => Array.from(new Set(Array.from(document.querySelectorAll("[class]")).flatMap((e) => Array.from(e.classList)))));
    const noCss = classesWithoutCss(classes, css);
    check("HTML の class はすべて CSS に定義がある", noCss.length === 0, noCss.join(","));
    check("対照: 検査関数は CSS に無い class（fiction-note）を検出する", classesWithoutCss(["fiction-note", "wrap"], css).join() === "fiction-note");
    const unused = unusedCustomProps(css);
    check("CSS のカスタムプロパティはすべて var() で参照されている", unused.length === 0, unused.join(","));
    check("対照: 検査関数は参照の無いカスタムプロパティを検出する", unusedCustomProps(":root {\n  --a: 1;\n  --b: 2;\n}\np { color: var(--a); }").join() === "--b");
    const dims = await p.evaluate(async () => Promise.all(Array.from(document.querySelectorAll("img")).map(async (e) => {
      // 印刷だけで出す画像も、読み込んでから実寸を見る
      const probe = new Image();
      probe.src = e.currentSrc || e.src;
      await probe.decode().catch(() => {});
      return { src: e.getAttribute("src"), w: Number(e.getAttribute("width")), h: Number(e.getAttribute("height")), nw: probe.naturalWidth, nh: probe.naturalHeight };
    })));
    check("すべての <img> の width / height が画像の実寸と同じ", dims.length > 0 && dims.every((d) => d.w === d.nw && d.h === d.nh),
      dims.map((d) => `${d.src} 属性 ${d.w}x${d.h} 実寸 ${d.nw}x${d.nh}`).join(" | "));
    const parts = await p.evaluate(() => ({
      t: !!document.querySelector("[data-nav-toggle]"), n: !!document.querySelector("[data-nav]"), l: !!document.querySelector("[data-nav-label]"),
      f: !!document.querySelector("[data-news-tabs]") && !!document.querySelector("[data-news-panel]"), b: document.querySelectorAll("[data-news-tab]").length, i: document.querySelectorAll("[data-news-item]").length,
    }));
    check("JS の部品に data-nav-* / data-news-* がある", parts.t && parts.n && parts.l && parts.f && parts.b >= 4 && parts.i >= 3, JSON.stringify(parts));
    await context.close();
    const shot = readFileSync("shot.mjs", "utf8");
    check("shot.mjs の既定の BASE_URL は http://caddy", /BASE_URL \?\? "http:\/\/caddy"/.test(shot), (shot.match(/BASE_URL \?\? "[^"]*"/) ?? [""])[0]);
  }

  // 18. 紹介動画へのテキストリンク（会社情報・サービスのご案内・採用情報）。埋め込みは作らない
  {
    const VIDEO_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    const WANT = [["company", "会社紹介動画"], ["service", "事業紹介動画"], ["recruit", "採用紹介動画"]];
    const probe = (page) => page.evaluate(() => {
      const byHref = Array.from(document.querySelectorAll('a[href*="youtube.com"]'));
      return {
        links: byHref.map((a) => ({
          href: a.getAttribute("href"), target: a.getAttribute("target"), rel: a.getAttribute("rel") ?? "",
          text: a.textContent.trim(), section: a.closest("section")?.id ?? "",
          inDl: !!a.closest("dl"), visible: a.checkVisibility(),
        })),
        embeds: document.querySelectorAll("iframe, video, embed, object").length,
        thumbs: Array.from(document.querySelectorAll("img")).filter((i) => /youtube|ytimg/.test(i.src)).length,
      };
    });
    const hasEmbed = (html) => /<(iframe|video|embed|object)[\s>]/i.test(html);
    const { context, page } = await open();
    const v = await probe(page);
    check("紹介動画のリンクがちょうど 3 つある", v.links.length === 3, `${v.links.length}`);
    for (const [id, word] of WANT) {
      const l = v.links.find((x) => x.section === id);
      check(`${id}: 「${word}」のリンクが節の中にあり、href が指定の URL と完全一致`, !!l && l.href === VIDEO_URL && l.text.includes(word), l ? `${l.href} "${l.text}"` : "なし");
      check(`${id}: target=_blank と rel に noopener と noreferrer`, !!l && l.target === "_blank" && /\bnoopener\b/.test(l.rel) && /\bnoreferrer\b/.test(l.rel), l ? `${l.target} ${l.rel}` : "なし");
      check(`${id}: 外部サイトで新しいタブに開くことを文字で伝える`, !!l && /YouTube/.test(l.text) && /新しいタブ/.test(l.text), l ? l.text : "なし");
      check(`${id}: アクセシブルな名前に「動画」が入る`, await page.locator(`#${id} a[href="${VIDEO_URL}"]`).first().evaluate((a) => a.getAttribute("aria-label") ?? a.textContent).then((n) => n.includes("動画")).catch(() => false));
    }
    const dl = v.links.find((x) => x.section === "company");
    check("company: リンクは dl の外（dl の下）にある", !!dl && !dl.inDl);
    check("紹介動画は埋め込まない（iframe / video / embed / object / YouTube のサムネイル画像が無い）", v.embeds === 0 && v.thumbs === 0, `embeds=${v.embeds} thumbs=${v.thumbs}`);
    check("対照: 検査関数は iframe を検出し、リンクだけのページは通す", hasEmbed('<iframe src="x"></iframe>') && hasEmbed("<video></video>") && !hasEmbed(`<a href="${VIDEO_URL}">x</a>`));
    const c = await contrastOf(page, 'a[href*="youtube.com"]');
    check("紹介動画のリンクの文字が地に対して 4.5:1 以上", c.n === 3 && c.min >= 4.5, `${c.min.toFixed(2)}:1 n=${c.n}`);
    await context.close();
    for (const width of [375, 768, 1280]) {
      const { context: cx, page: pg } = await open({ viewport: { width, height: 900 } });
      const off = await offscreenElements(pg);
      const sw = await pg.evaluate(() => ({ s: document.documentElement.scrollWidth, w: window.innerWidth }));
      check(`${width}: 紹介動画のリンクを足しても横にはみ出さない`, off.length === 0 && sw.s <= sw.w, `${off.join(";")} scrollWidth=${sw.s}`);
      await cx.close();
    }
  }
} catch (e) {
  console.log(`FAIL 例外: ${e.message}`);
  failed += 1;
}

await browser.close();
console.log(failed === 0 ? "結果: すべて PASS" : `結果: FAIL ${failed} 件`);
process.exit(failed === 0 ? 0 : 1);
