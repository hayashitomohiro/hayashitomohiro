/*
 * build.js
 * ------------------------------------------------------------
 * サイト全体を「シンプルなURL」の静的サイトとして _site/ に書き出すスクリプト。
 * GitHub Actions が push のたびに自動で実行するので、普段は手で動かす必要はない。
 *
 *   hello.html                → /hello/
 *   en/hello.html             → /en/hello/
 *   event.html                → /event/
 *   作品の詳細ページ（自動生成）→ /event/freq-260530-deer-revenge/
 *                               /en/event/freq-260530-deer-revenge/
 *
 * 作品の追加・編集はこれまで通り assets/data/*.js を書き換えるだけでよい。
 * 手元で確認したいとき:  node build.js  →  python3 -m http.server -d _site
 * ------------------------------------------------------------
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const OUT = path.join(ROOT, "_site");
const CATS = ["exhibition", "event", "client-works", "music"];
const LIST = {
  "exhibition":   { prefix: "ex", third: "location", field: "listSub" },
  "event":        { prefix: "pf", third: "location", field: "listSub" },
  "client-works": { prefix: "cw", third: "client",   field: "listSub" },
  "music":        { prefix: "mu", third: "note",     field: "listNote" }
};
const BACK_LABEL = { "exhibition": "exhibition", "event": "event", "client-works": "client works", "music": "music" };

// ---- データ読み込み（ブラウザ用の window.WORKS_DATA をそのまま使う） ----
global.window = {};
CATS.forEach((c) => require(path.join(ROOT, "assets/data", c + ".js")));
const DATA = window.WORKS_DATA;

function worksOf(cat, lang) {
  const d = DATA[cat][lang];
  return cat === "music" ? d.sections.map((s) => s.works) : [d.works];
}
function langPrefix(lang) { return lang === "en" ? "/en" : ""; }
function workUrl(lang, cat, id) { return langPrefix(lang) + "/" + cat + "/" + id + "/"; }

// ---- 相対リンクを、サイトのルートから始まるシンプルなURLに書き換える ----
function cleanUrl(url, fromFile) {
  if (/^(https?:|mailto:|tel:|data:|#|\/)/.test(url) || url === "") return url;
  const m = url.match(/^([^?#]*)(.*)$/);
  let p = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), m[1]));
  if (p.startsWith("../")) p = p.replace(/^(\.\.\/)+/, "");
  if (/(^|\/)index\.html$/.test(p)) p = "/" + p.replace(/index\.html$/, "");
  else if (/\.html$/.test(p)) p = "/" + p.replace(/\.html$/, "") + "/";
  else p = "/" + p;
  return withVersion(p) + m[2];
}

// 画像やCSSのURLの後ろに「?v=中身から作った短い番号」を付ける。
// 同じファイル名のまま画像を差し替えても、中身が変われば番号が変わるので、
// ブラウザや GitHub に残った古い画像ではなく、新しい画像が表示される。
const versionCache = {};
function withVersion(p) {
  if (!/^\/(images\/|style\.css$)/.test(p)) return p;
  if (!(p in versionCache)) {
    const file = path.join(ROOT, decodeURIComponent(p));
    versionCache[p] = fs.existsSync(file)
      ? "?v=" + crypto.createHash("md5").update(fs.readFileSync(file)).digest("hex").slice(0, 8)
      : "";
  }
  return p + versionCache[p];
}
function rewriteLinks(html, fromFile) {
  return html
    .replace(/\b(href|src)="([^"]*)"/g, (_, a, u) => a + '="' + cleanUrl(u, fromFile) + '"')
    .replace(/url\('([^']*)'\)/g, (_, u) => "url('" + cleanUrl(u, fromFile) + "')");
}

// ---- 一覧の行 ----
function rowsHtml(lang, cat, works) {
  const cfg = LIST[cat];
  return works.map((w) =>
    '<li><a href="' + workUrl(lang, cat, w.id) + '" class="' + cfg.prefix + '-row">' +
    '<span class="' + cfg.prefix + '-date">' + w.listDate + "</span>" +
    '<span class="' + cfg.prefix + '-title">' + w.listTitle + "</span>" +
    '<span class="' + cfg.prefix + "-" + cfg.third + '">' + (w[cfg.field] || "") + "</span>" +
    "</a></li>").join("\n");
}

// ---- ホームの写真（images/0_home/ の中身をすべて使う。images/home/ という名前でも可） ----
const HOME_DIRS = ["0_home", "home"];
function injectHomePhotos(html) {
  const name = HOME_DIRS.find((d) => fs.existsSync(path.join(ROOT, "images", d)));
  const files = name
    ? fs.readdirSync(path.join(ROOT, "images", name)).filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f)).sort()
    : [];
  const urls = files.map((f) => withVersion("/images/" + name + "/" + encodeURIComponent(f)));
  if (!urls.length) return html;
  const json = JSON.stringify(urls).replace(/"/g, "&quot;");
  // 最初の写真はスクリプトがランダムに選んで読み込む（HTMLに固定の写真を書くと，一瞬それが見えてしまうため）。
  // スクリプトが動かない環境向けに，<noscript> で１枚だけ表示する。
  return html
    .replace('data-photos="[]"', 'data-photos="' + json + '"')
    .replace(/(<img id="home-photo-img"[^>]*>)/, '$1<noscript><img src="' + urls[0] + '" alt=""></noscript>');
}

// ---- 書き出し ----
// 今いるページのメニュー項目に印を付ける（cv は「こんにちは」の中のページとして扱う）
const NAV_SECTIONS = ["hello", "exhibition", "event", "music", "client-works", "contact"];
function markCurrentNav(rel, html) {
  const en = rel.startsWith("en/");
  let sec = (en ? rel.slice(3) : rel).split("/")[0].replace(/\.html$/, "");
  if (sec === "cv") sec = "hello";
  if (!NAV_SECTIONS.includes(sec)) return html;
  const href = (en ? "/en/" : "/") + sec + "/";
  const isTop = new RegExp("^(en/)?" + (rel.includes("cv") ? "cv" : sec) + "(\\.html|/index\\.html)$").test(rel) && !rel.includes("cv");
  return html.replace(/<nav class="main-nav">[\s\S]*?<\/nav>/, nav =>
    nav.replace(new RegExp('<a\\b([^>]*)href="' + href + '"([^>]*)>'), (m, a, b) => {
      let attrs = a + 'href="' + href + '"' + b;
      attrs = /class="/.test(attrs) ? attrs.replace(/class="([^"]*)"/, 'class="$1 is-current"') : attrs + ' class="is-current"';
      return "<a" + attrs + (isTop ? ' aria-current="page"' : "") + ">";
    }));
}

// ---- リンクを送ったときのサムネイル（OGP） ----
// 共通の画像は images/thumbnail.jpg（無ければプロフィール写真）。作品ページはその作品の１枚目の写真。
const SITE = "https://hayashitomohiro.com";
const SITE_THUMB = fs.existsSync(path.join(ROOT, "images", "thumbnail.jpg")) ? "/images/thumbnail.jpg" : "/images/profile.jpg";
function addOgp(rel, html) {
  if (!html.includes("</head>") || html.includes('http-equiv="refresh"') || html.includes('property="og:')) return html;
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "林朋紘｜HAYASHI Tomohiro";
  const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
  const lang = (html.match(/<html lang="([a-z]+)"/) || [])[1] || "ja";
  const url = SITE + "/" + rel.replace(/index\.html$/, "");
  const isWork = html.includes('class="cwd-main"');
  let img = withVersion(SITE_THUMB);
  if (isWork) {
    const m = html.slice(html.indexOf('class="cwd-main"')).match(/<img\b[^>]*\bsrc="([^"]+)"/);
    if (m && /^\/?images\//.test(m[1].replace(/^(\.\.\/)+/, ""))) img = "/" + m[1].replace(/^(\.\.\/)+/, "").replace(/^\//, "");
  }
  if (!/^https?:/.test(img)) img = SITE + img;
  const tags = [
    `<meta property="og:type" content="${isWork ? "article" : "website"}">`,
    `<meta property="og:site_name" content="林朋紘｜HAYASHI Tomohiro">`,
    `<meta property="og:title" content="${title}">`,
    desc && `<meta property="og:description" content="${desc}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image" content="${esc(img)}">`,
    `<meta property="og:locale" content="${lang === "en" ? "en_US" : "ja_JP"}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ].filter(Boolean).join("\n");
  return html.replace("</head>", tags + "\n</head>");
}

function write(rel, html) {
  if (html.includes('<nav class="main-nav">')) html = markCurrentNav(rel, html);
  html = addOgp(rel, html);
  // iPhone などが「2021–2027」のような数字を電話番号と判断してリンクにしないようにする
  if (html.includes("</head>") && !html.includes('name="format-detection"')) {
    const fd = '<meta name="format-detection" content="telephone=no">';
    html = /<meta charset="[^"]*">/i.test(html)
      ? html.replace(/(<meta charset="[^"]*">)/i, "$1\n" + fd)
      : html.replace("<head>", "<head>\n" + fd);
  }
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}
function outPathFor(srcRel) {
  if (/(^|\/)index\.html$/.test(srcRel)) return srcRel;
  return srcRel.replace(/\.html$/, "/index.html");
}

fs.rmSync(OUT, { recursive: true, force: true });

// 1) 手書きのページ（index / hello / contact / cv / 各一覧）
const pages = [];
for (const dir of ["", "en"]) {
  for (const f of fs.readdirSync(path.join(ROOT, dir))) {
    if (f.endsWith(".html") && f !== "work.html") pages.push(dir ? dir + "/" + f : f);
  }
}
for (const rel of pages) {
  const lang = rel.startsWith("en/") ? "en" : "ja";
  let html = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const cat = path.basename(rel, ".html");
  if (LIST[cat]) {
    const groups = worksOf(cat, lang);
    const ids = cat === "music" ? groups.map((_, i) => "mu-list-" + i) : [LIST[cat].prefix + "-list"];
    ids.forEach((id, i) => {
      html = html.replace(new RegExp('(<ul[^>]*id="' + id + '"[^>]*>)\\s*(</ul>)'), "$1\n" + rowsHtml(lang, cat, groups[i]) + "\n$2");
    });
    // 一覧を描画していたスクリプトはもう不要
    html = html.replace(/<script src="[^"]*assets\/[^"]*"><\/script>/g, "").replace(/<script>\s*render[^<]*<\/script>/g, "");
  }
  if (/^(en\/)?index\.html$/.test(rel)) html = injectHomePhotos(html);
  write(outPathFor(rel), rewriteLinks(html, rel));
}

// 2) 作品の詳細ページ（データから自動生成）
const NAV_GREETING = { ja: "こんにちは", en: "hello" };
function detailPage(lang, cat, works, index) {
  const w = works[index];
  const older = works[index + 1];   // 配列の後ろほど古い
  const newer = works[index - 1];
  const P = langPrefix(lang);
  const other = lang === "en" ? "ja" : "en";
  const otherHas = worksOf(cat, other).some((g) => g.some((x) => x.id === w.id));
  const otherHref = otherHas ? workUrl(other, cat, w.id) : langPrefix(other) + "/" + cat + "/";
  const langSwitch = lang === "en"
    ? '<a href="' + otherHref + '">JP</a><span class="lang-sep">/</span><span class="lang-current">EN</span>'
    : '<span class="lang-current">JP</span><span class="lang-sep">/</span><a href="' + otherHref + '">EN</a>';
  const desc = lang === "en" ? "This is HAYASHI Tomohiro's website." : "林朋紘のウェブサイトです。";

  let main = '<p class="cwd-date">' + w.date + "</p>" + '<h1 class="cwd-title">' + w.title + "</h1>";
  if (w.sub) main += '<p class="cwd-client">' + w.sub + "</p>";
  main += rewriteLinks(w.bodyHtml, "work.html"); // データ内のパスはサイトのルート基準
  if (older || newer) {
    main += '<div class="cwd-siblings">' +
      '<div class="cwd-prev">' + (older ? '<a href="' + workUrl(lang, cat, older.id) + '">← previous</a>' : "") + "</div>" +
      '<div class="cwd-next">' + (newer ? '<a href="' + workUrl(lang, cat, newer.id) + '">next →</a>' : "") + "</div>" +
      "</div>";
  }
  main += '<div class="cwd-back"><a href="' + P + "/" + cat + '/">' + BACK_LABEL[cat] + "</a></div>";

  const title = String(w.pageTitle).replace(/<[^>]+>/g, "");
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}｜HAYASHI Tomohiro</title>
<meta name="description" content="${desc}">
<link rel="icon" type="image/jpeg" href="${withVersion("/images/profile.jpg")}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${withVersion("/style.css")}">
</head>
<body>
<div class="lang-switch">${langSwitch}</div>
<div class="page-layout page-layout--artwork">
<div class="sidebar">
<header class="site-header"><a href="${P}/" class="site-name">林朋紘｜HAYASHI Tomohiro</a></header>
<nav class="main-nav">
<a href="${P}/hello/" class="greeting">${NAV_GREETING[lang]}</a>
<ul class="nav-list">
<li><a href="${P}/exhibition/">exhibition</a></li>
<li><a href="${P}/event/">event</a></li>
<li><a href="${P}/music/">music</a></li>
<li><a href="${P}/client-works/">client works</a></li>
<li><a href="${P}/contact/">contact</a></li>
</ul>
</nav>
</div>
<main class="cwd-main">
<div class="cwd-content">
${main}
</div>
</main>
</div>
<div class="copyright">© 2021–2027 HAYASHI Tomohiro.</div>
</body>
</html>
`;
}

let count = 0;
for (const cat of CATS) {
  for (const lang of ["ja", "en"]) {
    const seen = new Set();
    for (const works of worksOf(cat, lang)) {
      works.forEach((w, i) => {
        if (!/^[A-Za-z0-9_-]+$/.test(w.id)) throw new Error(`id に使えない文字があります: ${cat}/${w.id}（英数字・-・_ のみ）`);
        if (seen.has(w.id)) throw new Error(`id が重複しています: ${cat}/${w.id}`);
        seen.add(w.id);
        write(workUrl(lang, cat, w.id).slice(1) + "index.html", detailPage(lang, cat, works, i));
        count++;
      });
    }
  }
}

// 3) 古いURL（hello.html など）から新しいURLへの転送ページ
//    昔のリンクやブックマーク、ブラウザに残った古いページからでも迷子にならないように
for (const rel of pages) {
  if (/(^|\/)index\.html$/.test(rel)) continue;
  const to = cleanUrl(path.basename(rel), rel);
  write(rel, `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${to}"><title>Redirecting…</title></head><body><a href="${to}">${to}</a></body></html>\n`);
}

// 4) performance → event に名前を変えたので、古い /performance/ のURLから自動で移動させる
const RENAMED = { "performance": "event" };
for (const [from, to] of Object.entries(RENAMED)) {
  for (const lang of ["ja", "en"]) {
    const targets = [[langPrefix(lang) + "/" + from + "/", langPrefix(lang) + "/" + to + "/"]];
    worksOf(to, lang).forEach((g) => g.forEach((w) => targets.push([workUrl(lang, from, w.id), workUrl(lang, to, w.id)])));
    targets.push([langPrefix(lang) + "/" + from + ".html", langPrefix(lang) + "/" + to + "/"]);
    for (const [oldUrl, newUrl] of targets) {
      const file = oldUrl.endsWith("/") ? oldUrl.slice(1) + "index.html" : oldUrl.slice(1);
      write(file, `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="refresh" content="0; url=${newUrl}"><link rel="canonical" href="${newUrl}"><title>Redirecting…</title></head><body><a href="${newUrl}">${newUrl}</a></body></html>\n`);
    }
  }
}

// 5) 作品の id（URLの最後の部分）を変えたときは、ここに「カテゴリ/古いid": "新しいid" を足す
//    古いURLから新しいURLへ自動で移動する
const RENAMED_IDS = {
  "music/kafune": "cafune",
  "event/nothing-happens-0": "freq-261221",
  "client-works/manazashi": "music/manazashi"   // 別のカテゴリに移したときは「カテゴリ/id」で書く
};
for (const [key, to] of Object.entries(RENAMED_IDS)) {
  const [cat, from] = key.split("/");
  const [toCat, toId] = to.includes("/") ? to.split("/") : [cat, to];
  for (const lang of ["ja", "en"]) {
    const newUrl = workUrl(lang, toCat, toId);
    write(workUrl(lang, cat, from).slice(1) + "index.html", `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="refresh" content="0; url=${newUrl}"><link rel="canonical" href="${newUrl}"><title>Redirecting…</title></head><body><a href="${newUrl}">${newUrl}</a></body></html>\n`);
  }
}

// 6) CSS・画像をコピー
fs.copyFileSync(path.join(ROOT, "style.css"), path.join(OUT, "style.css"));
fs.cpSync(path.join(ROOT, "images"), path.join(OUT, "images"), { recursive: true, filter: (s) => !s.endsWith(".DS_Store") });

console.log(`built ${pages.length} pages + ${count} work pages → _site/`);
