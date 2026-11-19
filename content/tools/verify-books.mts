/**
 * Verifies the built editions in content/books/<slug>/build/ before they are uploaded.
 *  - Runs every file through Pageora's own upload checks (file type detection + deep inspection).
 *  - Checks EPUB packaging (mimetype first and uncompressed, required files present).
 *  - Proves no text was lost: every word of the manuscript appears, in order, in the EPUB chapters.
 *  - Checks the preview contains exactly the first two chapters.
 * Usage (from backend/):  npx tsx ../content/tools/verify-books.mts
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { detectFileType } from '../../backend/src/lib/files.ts';
import { inspectFile, readZipDirectory } from '../../backend/src/lib/inspect.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BOOKS = join(ROOT, 'content', 'books');
let failures = 0;
const check = (ok: boolean, label: string) => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures++; };

// Normalise prose to a comparable word stream (same rules for manuscript and EPUB).
const norm = (s: string) => s
  .replace(/&#160;/g, ' ').replace(/&#169;/g, '©').replace(/&#183;/g, '·')
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/[*]/g, ' ').split(/\s+/).filter(Boolean);

function zipFiles(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8), csize = buf.readUInt32LE(p + 18), nlen = buf.readUInt16LE(p + 26), xlen = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 30, p + 30 + nlen).toString('utf8');
    const data = buf.subarray(p + 30 + nlen + xlen, p + 30 + nlen + xlen + csize);
    out.set(name, method === 0 ? Buffer.from(data) : inflateRawSync(data));
    p += 30 + nlen + xlen + csize;
  }
  return out;
}

for (const slug of readdirSync(BOOKS).filter((d) => existsSync(join(BOOKS, d, 'build', 'report.json')))) {
  const dir = join(BOOKS, slug, 'build');
  console.log(`\n${slug}`);
  const files: [string, string[]][] = [['cover.png', ['png']], [`${slug}.pdf`, ['pdf']], [`${slug}-preview.pdf`, ['pdf']], [`${slug}.epub`, ['epub']]];
  for (const [f, allowed] of files) {
    const buf = readFileSync(join(dir, f));
    const type = detectFileType(buf);
    const res = type ? inspectFile(buf, type) : { ok: false as const, reason: 'type not recognised' };
    check(!!type && allowed.includes(type) && res.ok, `${f}: detected as ${type ?? 'unknown'}, Pageora upload inspection ${res.ok ? 'passed' : 'FAILED: ' + (res as any).reason}`);
  }
  const limits = { 'cover.png': 5, [`${slug}-preview.pdf`]: 15, [`${slug}.pdf`]: 50, [`${slug}.epub`]: 50 } as Record<string, number>;
  for (const [f, mb] of Object.entries(limits)) check(readFileSync(join(dir, f)).length <= mb * 1024 * 1024, `${f} is under the ${mb} MB upload limit`);

  // EPUB packaging.
  const epub = readFileSync(join(dir, `${slug}.epub`));
  const dirList = readZipDirectory(epub);
  check(Array.isArray(dirList), 'EPUB zip directory is readable by Pageora');
  check(epub.subarray(30, 38).toString() === 'mimetype' && epub.readUInt16LE(8) === 0 && epub.subarray(38, 58).toString() === 'application/epub+zip', 'EPUB starts with an uncompressed "mimetype" entry');
  const zf = zipFiles(epub);
  for (const need of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx', 'OEBPS/cover.png']) check(zf.has(need), `EPUB contains ${need}`);
  check(![...zf.keys()].some((k) => /\.js$|script/i.test(k)) && ![...zf.values()].some((v) => /<script/i.test(v.toString('latin1'))), 'EPUB contains no scripts');

  // No text lost: manuscript chapters vs EPUB chapter files, word for word.
  const md = readFileSync(join(BOOKS, slug, 'manuscript.md'), 'utf8').replace(/\r/g, '');
  const mdChapters = md.split(/\n(?=## Chapter )/).slice(1).map((c) => c.split('\n').slice(2).join('\n').replace(/<div class="poem">|<\/div>/g, '').replace(/^---$/gm, ''));
  const epChapters = [...zf.keys()].filter((k) => /chapter-\d+\.xhtml$/.test(k)).sort().map((k) => {
    const body = zf.get(k)!.toString('utf8').split('<div class="ch-rule"></div>')[1].split('</section>')[0];
    return body.replace(/<p class="break">[\s\S]*?<\/p>/g, '').replace(/<br\/>/g, ' ').replace(/<[^>]+>/g, ' ');
  });
  check(mdChapters.length === epChapters.length, `EPUB has all ${mdChapters.length} chapters`);
  let mdWords = 0, same = true;
  mdChapters.forEach((c, i) => {
    const a = norm(c), b = norm(epChapters[i] ?? '');
    mdWords += a.length;
    if (a.join(' ') !== b.join(' ')) {
      same = false;
      const at = a.findIndex((w, k) => w !== b[k]);
      console.log(`     chapter ${i + 1} differs at word ${at}: manuscript "${a.slice(at, at + 6).join(' ')}" vs EPUB "${b.slice(at, at + 6).join(' ')}"`);
    }
  });
  check(same, `every word of the manuscript is in the EPUB, in order (${mdWords} words compared)`);

  // Preview = first two chapters only (check the PDF's text markers via the report).
  const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
  check(report.preview.chapters === 2 && report.preview.pages < report.pdf.pages, `preview has 2 chapters (${report.preview.pages} pages) and is shorter than the full PDF (${report.pdf.pages} pages)`);
  check(report.cover.width === 1600 && report.cover.height === 2400, 'cover is 1600x2400 (2:3, as the site displays it)');
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
