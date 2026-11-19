/**
 * Builds Pageora's digital editions from content/books/<slug>/{manuscript.md, book.json}.
 *
 * For each book it writes to content/books/<slug>/build/:
 *   cover.png          1600x2400 front cover (rendered with headless Chrome)
 *   <slug>.pdf         full edition (cover, title, copyright, contents, chapters, closing page)
 *   <slug>-preview.pdf free preview (front matter + first two chapters)
 *   <slug>.epub        reflowable EPUB 3 for phones and e-readers
 *   report.json        chapter list, word count, page counts, file sizes
 *
 * Usage:  node content/tools/build-books.mjs [slug ...]      (no slug = all books)
 * Needs:  Google Chrome (for PNG and PDF rendering). No other dependencies.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync, crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BOOKS = join(ROOT, 'content', 'books');
const FONTS = pathToFileURL(join(ROOT, 'frontend', 'node_modules', '@fontsource-variable')).href;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));
if (!CHROME) throw new Error('Google Chrome not found; it is needed to render covers and PDFs.');

const NUMBERS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];

// Per-book visual identity (shared house layout, distinct colour and motif).
const STYLE = {
  'a-life-between-crises': { bg: '#171714', fg: '#F5F0E6', muted: '#9C9488', accent: '#C8673F' },
  'the-second-yes': { bg: '#F5F0E6', fg: '#171714', muted: '#7A7266', accent: '#23304A' },
  'money-is-blood': { bg: '#E5DED1', fg: '#171714', muted: '#6E665B', accent: '#7A1F1A' },
};

// ---------------------------------------------------------------- manuscript parsing

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
const words = (s) => (s.match(/[A-Za-z0-9’'\-]+/g) || []).length;

function parseManuscript(md) {
  const text = md.replace(/\r/g, '');
  const title = (text.match(/^# (.+)$/m) || [])[1];
  const parts = text.split(/\n(?=## Chapter )/).slice(1);
  const chapters = parts.map((part, i) => {
    const lines = part.split('\n');
    const label = lines[0].replace(/^## /, '').trim();
    const name = (lines[1] || '').replace(/^### /, '').trim();
    if (label !== `Chapter ${NUMBERS[i]}`) throw new Error(`Chapter order problem: expected "Chapter ${NUMBERS[i]}", found "${label}"`);
    if (!lines[1]?.startsWith('### ')) throw new Error(`${label} has no title line`);
    const body = lines.slice(2).join('\n').trim();
    const blocks = [];
    let plain = '';
    for (const chunk of body.split(/\n{2,}/)) {
      const c = chunk.trim();
      if (!c) continue;
      if (c === '---') { blocks.push({ type: 'break' }); continue; }
      if (c.startsWith('<div class="poem">')) { blocks.push({ type: 'poem-open' }); continue; }
      if (c === '</div>') { blocks.push({ type: 'poem-close' }); continue; }
      blocks.push({ type: 'p', text: c });
      plain += c + '\n';
    }
    // Fold poem blocks: everything between poem-open and poem-close becomes one poem.
    const folded = [];
    for (let k = 0; k < blocks.length; k++) {
      if (blocks[k].type !== 'poem-open') { folded.push(blocks[k]); continue; }
      const lines = [];
      k++;
      while (k < blocks.length && blocks[k].type !== 'poem-close') { lines.push(...blocks[k].text.split('\n')); k++; }
      folded.push({ type: 'poem', lines });
    }
    return { number: NUMBERS[i], label, title: name, blocks: folded, words: words(plain) };
  });
  return { title, chapters, words: chapters.reduce((n, c) => n + c.words, 0) };
}

// Chapter body as HTML/XHTML (identical markup for PDF and EPUB).
function chapterBody(ch) {
  let first = true;
  return ch.blocks.map((b) => {
    if (b.type === 'break') { first = true; return '<p class="break">*&#160;&#160;*&#160;&#160;*</p>'; }
    if (b.type === 'poem') {
      const [head, by, ...rest] = b.lines;
      const t = head.replace(/^\*\*(.*)\*\*$/, '$1');
      const a = by.replace(/^\*(.*)\*$/, '$1');
      return `<div class="poem"><p class="poem-title">${esc(t)}</p><p class="poem-by">${esc(a)}</p><p class="poem-lines">${rest.map(esc).join('<br/>')}</p></div>`;
    }
    const cls = first ? ' class="first"' : '';
    first = false;
    return `<p${cls}>${inline(b.text.replace(/\n/g, ' '))}</p>`;
  }).join('\n');
}

// ---------------------------------------------------------------- shared page pieces

function fontFaces() {
  return `@font-face{font-family:Fraunces;src:url(${FONTS}/fraunces/files/fraunces-latin-full-normal.woff2) format('woff2');font-weight:100 900;font-style:normal}
@font-face{font-family:Fraunces;src:url(${FONTS}/fraunces/files/fraunces-latin-full-italic.woff2) format('woff2');font-weight:100 900;font-style:italic}
@font-face{font-family:Inst;src:url(${FONTS}/instrument-sans/files/instrument-sans-latin-wght-normal.woff2) format('woff2');font-weight:400 700}`;
}

function motif(slug, s, scale = 1) {
  if (slug === 'a-life-between-crises') {
    return `<svg width="${300 * scale}" height="${24 * scale}" viewBox="0 0 300 24"><line x1="0" y1="12" x2="136" y2="12" stroke="currentColor" stroke-width="1.2" opacity=".5"/><line x1="164" y1="12" x2="300" y2="12" stroke="currentColor" stroke-width="1.2" opacity=".5"/><circle cx="150" cy="12" r="5" fill="${s.accent}"/></svg>`;
  }
  if (slug === 'the-second-yes') {
    const bars = Array.from({ length: 30 }, (_, i) => {
      const gap = i > 12 && i < 17;
      const h = gap ? 2 : Math.round(Math.max(0.15, Math.abs(Math.sin(i * 0.6) * Math.sin(i * 0.2 + 1))) * 20) + 2;
      return `<rect x="${i * 10}" y="${12 - h / 2}" width="4" height="${h}" rx="2" fill="${i < 15 ? s.accent : '#B08A6A'}" opacity="${gap ? 0.35 : 0.9}"/>`;
    }).join('');
    return `<svg width="${300 * scale}" height="${24 * scale}" viewBox="0 0 300 24">${bars}</svg>`;
  }
  return `<svg width="${300 * scale}" height="${24 * scale}" viewBox="0 0 300 24"><line x1="0" y1="12" x2="300" y2="12" stroke="currentColor" stroke-width="1" opacity=".3"/><line x1="40" y1="0" x2="40" y2="24" stroke="${s.accent}" stroke-width="2.5"/></svg>`;
}

// ---------------------------------------------------------------- cover

function coverHtml(book, s) {
  const W = 800, H = 1200;
  const shell = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>${fontFaces()}
*{margin:0;padding:0;box-sizing:border-box}html,body{width:${W}px;height:${H}px;overflow:hidden;background:${s.bg};color:${s.fg}}
.c{position:relative;width:${W}px;height:${H}px;padding:72px 70px}
.house{font-family:Inst;font-size:17px;letter-spacing:.42em;text-transform:uppercase;font-weight:600}
.rule{height:1px;background:${s.fg};opacity:.35;margin-top:22px}
.kind{position:absolute;left:70px;bottom:132px;font-family:Inst;font-size:16px;letter-spacing:.32em;text-transform:uppercase;color:${s.muted}}
.author{position:absolute;left:70px;right:70px;bottom:72px;font-family:Fraunces;font-size:32px;font-variation-settings:'opsz' 36;letter-spacing:.02em}
</style></head><body><div class="c">${body}</div></body></html>`;

  if (book.slug === 'a-life-between-crises') return shell(`
    <div class="house">Pageora</div><div class="rule"></div>
    <div style="position:absolute;left:70px;right:70px;top:250px;font-family:Fraunces">
      <div style="font-size:62px;font-weight:400;font-variation-settings:'opsz' 72;opacity:.92">A Life</div>
      <div style="font-size:62px;font-style:italic;font-weight:300;font-variation-settings:'opsz' 72;color:#C8B79E;margin-top:4px">Between</div>
      <div style="font-size:150px;font-weight:600;font-variation-settings:'opsz' 144;letter-spacing:-.02em;line-height:.95;margin-top:10px">Crises</div>
    </div>
    <svg style="position:absolute;left:0;top:760px" width="800" height="60" viewBox="0 0 800 60">
      <line x1="70" y1="30" x2="372" y2="30" stroke="${s.fg}" stroke-width="2" opacity=".55"/>
      <line x1="428" y1="30" x2="730" y2="30" stroke="${s.fg}" stroke-width="2" opacity=".55"/>
      <circle cx="400" cy="30" r="9" fill="${s.accent}"/><circle cx="400" cy="30" r="22" fill="${s.accent}" opacity=".18"/>
    </svg>
    <div class="kind">${esc(book.kind)}</div><div class="author">${esc(book.author)}</div>`);

  if (book.slug === 'the-second-yes') return shell(`
    <div class="house">Pageora</div><div class="rule"></div>
    <div style="position:absolute;left:70px;right:70px;top:240px;font-family:Fraunces">
      <div style="font-size:70px;font-weight:400;font-variation-settings:'opsz' 72">The Second</div>
      <div style="font-size:210px;font-style:italic;font-weight:500;font-variation-settings:'opsz' 144;line-height:.9;color:${s.accent};letter-spacing:-.03em">Yes</div>
    </div>
    <svg style="position:absolute;left:70px;top:690px" width="660" height="180" viewBox="0 0 660 180">
      ${Array.from({ length: 66 }, (_, i) => {
        const gap = i > 29 && i < 37;
        const env = gap ? 0.03 : Math.max(0.08, Math.abs(Math.sin(i * 0.55) * Math.sin(i * 0.17 + 1)) * (i < 30 ? 1 : 0.75));
        const h = Math.round(env * 160) + 4;
        return `<rect x="${i * 10}" y="${90 - h / 2}" width="4" height="${h}" rx="2" fill="${i < 30 ? s.accent : '#B08A6A'}" opacity="${gap ? 0.35 : 0.9}"/>`;
      }).join('')}
    </svg>
    <div class="kind">${esc(book.kind)}</div><div class="author">${esc(book.author)}</div>`);

  return shell(`
    <svg style="position:absolute;inset:0" width="800" height="1200" viewBox="0 0 800 1200">
      ${Array.from({ length: 40 }, (_, i) => `<line x1="0" y1="${150 + i * 26}" x2="800" y2="${150 + i * 26}" stroke="#8B6548" stroke-width="1" opacity=".16"/>`).join('')}
      <line x1="150" y1="0" x2="150" y2="1200" stroke="${s.accent}" stroke-width="3"/>
      <line x1="156" y1="0" x2="156" y2="1200" stroke="${s.accent}" stroke-width="1" opacity=".6"/>
    </svg>
    <div style="position:relative;margin-left:120px" class="house">Pageora</div>
    <div style="position:absolute;left:190px;right:60px;top:260px;font-family:Fraunces">
      <div style="font-size:118px;font-weight:700;font-variation-settings:'opsz' 144;line-height:.95;letter-spacing:-.02em">Money</div>
      <div style="font-size:118px;font-weight:300;font-style:italic;font-variation-settings:'opsz' 144;line-height:.95">Is</div>
      <div style="font-size:118px;font-weight:700;font-variation-settings:'opsz' 144;line-height:.95;color:${s.accent};letter-spacing:-.02em">Blood</div>
      <div style="font-style:italic;font-size:30px;margin-top:28px;color:${s.muted}">Sika yɛ mogya</div>
    </div>
    <div class="kind" style="left:190px">${esc(book.kind)}</div><div class="author" style="left:190px">${esc(book.author)}</div>`);
}

// ---------------------------------------------------------------- front and back matter (shared text)

function frontMatter(book, ms) {
  const copyright = [
    `<p><em>${esc(book.title)}</em></p>`,
    `<p>Copyright &#169; ${book.year} ${esc(book.copyrightHolder)}. All rights reserved.</p>`,
    `<p>No part of this book may be reproduced, stored or shared in any form without written permission from the copyright holder, except for brief quotations in reviews.</p>`,
    ...book.copyrightNotes.map((n) => `<p>${esc(n)}</p>`),
    `<p>Published by Pageora. First digital edition, ${book.year}.</p>`,
    `<p>Cover and book design by Pageora.</p>`,
  ].join('\n');
  const contents = ms.chapters.map((c) => `<li><span class="toc-num">${esc(c.number)}</span><span class="toc-title">${esc(c.title)}</span></li>`).join('\n');
  return { copyright, contents };
}

// ---------------------------------------------------------------- PDF

function pdfHtml(book, ms, s, coverUrl, { preview = false } = {}) {
  const { copyright, contents } = frontMatter(book, ms);
  const chapters = preview ? ms.chapters.slice(0, 2) : ms.chapters;
  return `<!doctype html><html lang="${book.language}"><head><meta charset="utf-8"><title>${esc(book.title)}</title><style>
${fontFaces()}
@page { size: 140mm 216mm; margin: 19mm 17mm 21mm 17mm;
  @bottom-center { content: counter(page); font-family: Inst; font-size: 7.5pt; color: #8a8378; letter-spacing: .08em; } }
@page front { @bottom-center { content: none; } }
@page cover { margin: 0; @bottom-center { content: none; } }
* { box-sizing: border-box; }
html { font-family: Fraunces, Georgia, serif; font-size: 10.6pt; color: #1b1a17; font-variation-settings: 'opsz' 12; }
body { margin: 0; }
.cover { page: cover; width: 140mm; height: 216mm; break-after: page; }
.cover img { width: 140mm; height: 216mm; display: block; object-fit: cover; }
.front { page: front; break-after: page; }
.title-page { display: flex; flex-direction: column; justify-content: space-between; height: 160mm; text-align: center; }
.title-page .house, .closing .house { font-family: Inst; font-size: 7.5pt; letter-spacing: .4em; text-transform: uppercase; color: #6f685d; }
.title-page h1 { font-weight: 500; font-size: 30pt; line-height: 1.05; margin: 0; font-variation-settings: 'opsz' 144; letter-spacing: -.01em; }
.title-page .kind { font-family: Inst; font-size: 8pt; letter-spacing: .3em; text-transform: uppercase; color: #6f685d; margin-top: 6mm; }
.title-page .author { font-size: 14pt; font-style: italic; }
.motif { color: #1b1a17; margin: 8mm auto 0; }
.copyright { display: flex; flex-direction: column; justify-content: flex-end; height: 160mm; font-size: 7.8pt; line-height: 1.55; color: #3a3833; }
.copyright p { margin: 0 0 2.6mm; text-indent: 0; }
.contents h2 { font-family: Inst; font-size: 8pt; letter-spacing: .38em; text-transform: uppercase; font-weight: 600; margin: 10mm 0 9mm; color: #6f685d; }
.contents ol { list-style: none; padding: 0; margin: 0; }
.contents li { display: flex; gap: 5mm; padding: 2.6mm 0; border-bottom: .2mm solid #d9d2c4; font-size: 10.5pt; }
.toc-num { font-family: Inst; font-size: 7.5pt; letter-spacing: .14em; text-transform: uppercase; color: #8a8378; width: 20mm; flex: none; padding-top: .8mm; }
.chapter { break-before: page; }
.ch-label { font-family: Inst; font-size: 7.5pt; letter-spacing: .38em; text-transform: uppercase; color: #8a8378; margin: 22mm 0 4mm; }
.ch-title { font-size: 21pt; font-weight: 500; line-height: 1.12; margin: 0 0 6mm; font-variation-settings: 'opsz' 72; }
.ch-rule { width: 18mm; height: .5mm; background: ${s.accent}; margin: 0 0 11mm; }
p { margin: 0; line-height: 1.58; text-align: left; widows: 2; orphans: 2; }
p + p { text-indent: 1.3em; }
p.first { text-indent: 0; }
p.first::first-line { font-variant: small-caps; letter-spacing: .03em; }
p.break { text-align: center; text-indent: 0; margin: 5mm 0; color: #8a8378; letter-spacing: .2em; }
.poem { margin: 7mm 0 7mm 8mm; padding-left: 5mm; border-left: .5mm solid ${s.accent}; break-inside: avoid; }
.poem p { text-align: left; text-indent: 0; }
.poem-title { font-weight: 600; }
.poem-by { font-style: italic; color: #6f685d; margin-bottom: 3mm !important; }
.poem-lines { line-height: 1.7; }
.poem + p { text-indent: 0; }
.closing { break-before: page; page: front; display: flex; flex-direction: column; justify-content: center; align-items: center; height: 160mm; text-align: center; }
.closing .thanks { font-size: 15pt; font-style: italic; margin: 8mm 0 3mm; }
.closing .t { font-size: 10pt; color: #6f685d; }
.closing .note { font-family: Inst; font-size: 8pt; letter-spacing: .06em; color: #6f685d; margin-top: 10mm; max-width: 90mm; line-height: 1.6; }
</style></head><body>
<section class="cover"><img src="${coverUrl}" alt="Cover of ${esc(book.title)}"></section>
<section class="front title-page">
  <div class="house">Pageora</div>
  <div><h1>${esc(book.title)}</h1><div class="kind">${esc(book.kind)}</div><div class="motif">${motif(book.slug, s)}</div></div>
  <div class="author">${esc(book.author)}</div>
</section>
<section class="front copyright">${copyright}</section>
<section class="front contents"><h2>Contents</h2><ol>${contents}</ol></section>
${chapters.map((c, i) => `<section class="chapter" id="chapter-${i + 1}"><div class="ch-label">Chapter ${esc(c.number)}</div><h2 class="ch-title">${esc(c.title)}</h2><div class="ch-rule"></div>
${chapterBody(c)}</section>`).join('\n')}
<section class="closing">
  <div class="house">Pageora</div>
  <div class="motif">${motif(book.slug, s)}</div>
  ${preview
    ? `<p class="thanks">End of preview</p><p class="t">You have read the first two chapters of <em>${esc(book.title)}</em>.</p><p class="note">The full book continues with ${ms.chapters.length - 2} more chapters. It is available from Pageora.</p>`
    : `<p class="thanks">${esc(book.closingLine)}</p><p class="t"><em>${esc(book.title)}</em> &#183; ${esc(book.author)}</p>`}
</section>
</body></html>`;
}

function renderPdf(htmlPath, pdfPath) {
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--allow-file-access-from-files', '--virtual-time-budget=5000', `--print-to-pdf=${pdfPath}`, pathToFileURL(htmlPath).href], { stdio: 'ignore' });
  if (!existsSync(pdfPath)) throw new Error(`Chrome did not produce ${pdfPath}`);
}

const pdfPages = (file) => (readFileSync(file, 'latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;

// ---------------------------------------------------------------- EPUB

function xhtml(title, lang, body, extraNs = '') {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"${extraNs} xml:lang="${lang}" lang="${lang}">
<head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}
</body>
</html>`;
}

const EPUB_CSS = (s) => `body { margin: 0 5%; line-height: 1.55; }
h1, h2 { font-weight: normal; }
p { margin: 0; text-indent: 1.3em; text-align: left; }
p.first, p.break, .poem p, .center p { text-indent: 0; }
p.break { text-align: center; margin: 1em 0; letter-spacing: .2em; }
.ch-label { font-size: .75em; letter-spacing: .3em; text-transform: uppercase; margin: 3em 0 .6em; opacity: .7; }
.ch-title { font-size: 1.6em; line-height: 1.15; margin: 0 0 .5em; }
.ch-rule { width: 3em; border-top: 2px solid ${s.accent}; margin: 0 0 2em; }
.poem { margin: 1.4em 0 1.4em 1em; padding-left: .9em; border-left: 2px solid ${s.accent}; }
.poem p { text-align: left; }
.poem-title { font-weight: bold; }
.poem-by { font-style: italic; margin-bottom: .6em; }
.poem-lines { line-height: 1.7; }
.center { text-align: center; margin-top: 20%; }
.center h1 { font-size: 2em; line-height: 1.1; margin: .4em 0; }
.small { font-size: .8em; }
.copyright p { text-indent: 0; margin-bottom: .8em; font-size: .85em; text-align: left; }
.toc ol { list-style: none; padding: 0; }
.toc li { margin: .5em 0; }
.toc a { text-decoration: none; color: inherit; }
.cover-img { text-align: center; margin: 0; padding: 0; }
.cover-img img { max-width: 100%; max-height: 100%; }
`;

function zip(entries) {
  // entries: [{ name, data: Buffer, store?: boolean }] -> Buffer (ZIP, mimetype first and uncompressed)
  const locals = [], centrals = [];
  let offset = 0;
  const dosTime = 0, dosDate = (2026 - 1980) << 9 | 1 << 5 | 1; // fixed date for reproducible builds
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const raw = e.data;
    const data = e.store ? raw : deflateRawSync(raw, { level: 9 });
    const method = e.store ? 0 : 8;
    const crc = crc32(raw) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10); central.writeUInt16LE(dosTime, 12); central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

function buildEpub(book, ms, s, coverPng) {
  const lang = book.language;
  const uuid = createHash('sha1').update('pageora:' + book.slug).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');
  const { copyright, contents } = frontMatter(book, ms);
  const files = [];
  files.push({ id: 'cover-page', href: 'cover.xhtml', title: 'Cover', body: `<section epub:type="cover" class="cover-img"><img src="cover.png" alt="Cover of ${esc(book.title)}"/></section>` });
  files.push({ id: 'title-page', href: 'title.xhtml', title: book.title, body: `<section epub:type="titlepage" class="center"><p class="small">PAGEORA</p><h1>${esc(book.title)}</h1><p class="small">${esc(book.kind.toUpperCase())}</p><p>${esc(book.author)}</p></section>` });
  files.push({ id: 'copyright', href: 'copyright.xhtml', title: 'Copyright', body: `<section epub:type="copyright-page" class="copyright">${copyright}</section>` });
  ms.chapters.forEach((c, i) => files.push({
    id: `ch${i + 1}`, href: `chapter-${String(i + 1).padStart(2, '0')}.xhtml`, title: `Chapter ${c.number}: ${c.title}`, chapter: c,
    body: `<section epub:type="chapter"><p class="ch-label">Chapter ${esc(c.number)}</p><h2 class="ch-title">${esc(c.title)}</h2><div class="ch-rule"></div>\n${chapterBody(c)}</section>`,
  }));
  files.push({ id: 'closing', href: 'closing.xhtml', title: 'The End', body: `<section epub:type="backmatter" class="center"><p class="small">PAGEORA</p><p><em>${esc(book.closingLine)}</em></p><p class="small"><em>${esc(book.title)}</em> &#183; ${esc(book.author)}</p></section>` });

  const nav = `<nav epub:type="toc" id="toc" class="toc"><h2>Contents</h2><ol>
${files.filter((f) => f.chapter).map((f) => `<li><a href="${f.href}">Chapter ${esc(f.chapter.number)}: ${esc(f.chapter.title)}</a></li>`).join('\n')}
</ol></nav>
<nav epub:type="landmarks" hidden="hidden"><ol><li><a epub:type="cover" href="cover.xhtml">Cover</a></li><li><a epub:type="toc" href="nav.xhtml">Contents</a></li><li><a epub:type="bodymatter" href="chapter-01.xhtml">Start reading</a></li></ol></nav>`;

  const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:uuid:${uuid}"/></head>
<docTitle><text>${esc(book.title)}</text></docTitle><navMap>
${files.filter((f) => f.chapter).map((f, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>Chapter ${esc(f.chapter.number)}: ${esc(f.chapter.title)}</text></navLabel><content src="${f.href}"/></navPoint>`).join('\n')}
</navMap></ncx>`;

  const modified = `${book.year}-11-19T00:00:00Z`;
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">urn:uuid:${uuid}</dc:identifier>
<dc:title>${esc(book.title)}</dc:title>
<dc:creator>${esc(book.author)}</dc:creator>
<dc:publisher>Pageora</dc:publisher>
<dc:rights>Copyright ${book.year} ${esc(book.copyrightHolder)}. All rights reserved.</dc:rights>
<dc:language>${lang}</dc:language>
<dc:description>${esc(book.description.split('\n\n')[0])}</dc:description>
<meta property="dcterms:modified">${modified}</meta>
<meta name="cover" content="cover-image"/>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
<item id="cover-image" href="cover.png" media-type="image/png" properties="cover-image"/>
${files.map((f) => `<item id="${f.id}" href="${f.href}" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest>
<spine toc="ncx">
<itemref idref="cover-page" linear="yes"/>
<itemref idref="title-page"/>
<itemref idref="copyright"/>
<itemref idref="nav"/>
${files.filter((f) => f.chapter || f.id === 'closing').map((f) => `<itemref idref="${f.id}"/>`).join('\n')}
</spine>
</package>`;

  const entries = [
    { name: 'mimetype', data: Buffer.from('application/epub+zip'), store: true },
    { name: 'META-INF/container.xml', data: Buffer.from(`<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`) },
    { name: 'OEBPS/content.opf', data: Buffer.from(opf) },
    { name: 'OEBPS/toc.ncx', data: Buffer.from(ncx) },
    { name: 'OEBPS/nav.xhtml', data: Buffer.from(xhtml('Contents', lang, nav)) },
    { name: 'OEBPS/style.css', data: Buffer.from(EPUB_CSS(s)) },
    { name: 'OEBPS/cover.png', data: coverPng },
    ...files.map((f) => ({ name: `OEBPS/${f.href}`, data: Buffer.from(xhtml(f.title, lang, f.body)) })),
  ];
  return { buffer: zip(entries), xhtmlFiles: entries.filter((e) => e.name.endsWith('.xhtml') || e.name.endsWith('.opf') || e.name.endsWith('.ncx') || e.name.endsWith('container.xml')) };
}

// Strict tag-balance check for the XML/XHTML we generate (no external parser available).
function checkWellFormed(name, text) {
  const voids = new Set();
  const stack = [];
  const re = /<(\/?)([A-Za-z][\w:-]*)([^>]*?)(\/?)>|<\?[^>]*\?>|<!DOCTYPE[^>]*>|<!--[\s\S]*?-->/g;
  let m;
  while ((m = re.exec(text))) {
    if (!m[2]) continue;
    const [, closing, tag, , selfClose] = m;
    if (selfClose || voids.has(tag)) continue;
    if (closing) {
      const top = stack.pop();
      if (top !== tag) throw new Error(`${name}: </${tag}> closes <${top}>`);
    } else stack.push(tag);
  }
  if (stack.length) throw new Error(`${name}: unclosed <${stack.join('>, <')}>`);
  if (/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/.test(text)) throw new Error(`${name}: unescaped & or unknown entity`);
}

// ---------------------------------------------------------------- main

const wanted = process.argv.slice(2);
const slugs = readdirSync(BOOKS).filter((d) => existsSync(join(BOOKS, d, 'book.json')) && (!wanted.length || wanted.includes(d)));
for (const slug of slugs) {
  const dir = join(BOOKS, slug);
  const book = JSON.parse(readFileSync(join(dir, 'book.json'), 'utf8'));
  const s = STYLE[slug];
  if (!s) throw new Error(`No visual style defined for ${slug}`);
  const ms = parseManuscript(readFileSync(join(dir, 'manuscript.md'), 'utf8'));
  if (ms.title !== book.title) throw new Error(`${slug}: manuscript title "${ms.title}" does not match book.json "${book.title}"`);
  const out = join(dir, 'build');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const work = join(out, '.work');
  mkdirSync(work);

  // Cover: 800x1200 layout rendered at 2x = 1600x2400 PNG.
  const coverHtmlPath = join(work, 'cover.html');
  writeFileSync(coverHtmlPath, coverHtml(book, s));
  const coverPath = join(out, 'cover.png');
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--window-size=800,1200', '--force-device-scale-factor=2', '--virtual-time-budget=4000', `--screenshot=${coverPath}`, pathToFileURL(coverHtmlPath).href], { stdio: 'ignore' });
  const coverPng = readFileSync(coverPath);
  const pngW = coverPng.readUInt32BE(16), pngH = coverPng.readUInt32BE(20);

  // PDFs.
  for (const preview of [false, true]) {
    const htmlPath = join(work, preview ? 'preview.html' : 'book.html');
    writeFileSync(htmlPath, pdfHtml(book, ms, s, pathToFileURL(coverPath).href, { preview }));
    renderPdf(htmlPath, join(out, preview ? `${slug}-preview.pdf` : `${slug}.pdf`));
  }

  // EPUB.
  const epub = buildEpub(book, ms, s, coverPng);
  for (const f of epub.xhtmlFiles) checkWellFormed(f.name, f.data.toString('utf8'));
  writeFileSync(join(out, `${slug}.epub`), epub.buffer);

  if (!process.env.KEEP_WORK) rmSync(work, { recursive: true, force: true });
  const size = (f) => statSync(join(out, f)).size;
  const report = {
    slug, title: book.title, author: book.author, chapters: ms.chapters.map((c) => ({ number: c.number, title: c.title, words: c.words })),
    words: ms.words,
    cover: { width: pngW, height: pngH, bytes: size('cover.png') },
    pdf: { pages: pdfPages(join(out, `${slug}.pdf`)), bytes: size(`${slug}.pdf`) },
    preview: { pages: pdfPages(join(out, `${slug}-preview.pdf`)), bytes: size(`${slug}-preview.pdf`), chapters: 2 },
    epub: { bytes: size(`${slug}.epub`), files: epub.xhtmlFiles.length },
  };
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`${slug}: ${ms.chapters.length} chapters, ${ms.words} words | cover ${pngW}x${pngH} | PDF ${report.pdf.pages} pages (${Math.round(report.pdf.bytes / 1024)} KB) | preview ${report.preview.pages} pages | EPUB ${Math.round(report.epub.bytes / 1024)} KB, markup checked`);
}
