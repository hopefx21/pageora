import { inflateRawSync, inflateSync } from 'node:zlib';
import type { DetectedType } from './files.js';

/*
 * Content inspection for uploaded files. This is not antivirus: it rejects the risky features
 * that malicious documents commonly rely on (macros, scripts, embedded programs, remote
 * templates, auto-run actions) and files built to exhaust resources (zip bombs, huge images).
 */

export type Inspection = { ok: true } | { ok: false; reason: string };
const fail = (reason: string): Inspection => ({ ok: false, reason });
const OK: Inspection = { ok: true };

// ------------------------------------------------------------------ ZIP (DOCX, EPUB)

export const ZIP_LIMITS = { maxEntries: 3000, maxTotalUncompressed: 150 * 1024 * 1024, maxEntryUncompressed: 60 * 1024 * 1024, maxRatio: 200 };

interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

/** Reads a ZIP's central directory (file list) without extracting anything. */
export function readZipDirectory(buf: Buffer): ZipEntry[] | string {
  const min = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return 'The file is not a complete ZIP-based document.';
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) return 'Very large (ZIP64) documents are not supported.';
  if (count > ZIP_LIMITS.maxEntries) return 'The document contains too many internal files.';
  if (cdOffset + cdSize > buf.length) return 'The document is damaged.';

  const entries: ZipEntry[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return 'The document is damaged.';
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    entries.push({ name, method, flags, compressedSize, size, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function checkZipEntries(entries: ZipEntry[]): Inspection {
  let total = 0;
  for (const e of entries) {
    if (e.flags & 0x1) return fail('Password-protected documents are not accepted.');
    if (e.name.includes('..') || e.name.startsWith('/') || e.name.includes('\\')) return fail('The document contains unsafe internal file names.');
    total += e.size;
    if (e.size > ZIP_LIMITS.maxEntryUncompressed) return fail('The document expands to an unsafe size.');
    if (e.compressedSize > 0 && e.size / e.compressedSize > ZIP_LIMITS.maxRatio && e.size > 5 * 1024 * 1024) return fail('The document expands to an unsafe size.');
  }
  if (total > ZIP_LIMITS.maxTotalUncompressed) return fail('The document expands to an unsafe size.');
  return OK;
}

/** Extracts one (small) entry, with a hard cap on the output size. */
function readZipEntry(buf: Buffer, e: ZipEntry, cap = 5 * 1024 * 1024): Buffer | null {
  const p = e.localOffset;
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== 0x04034b50) return null;
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const raw = buf.subarray(start, start + e.compressedSize);
  try {
    if (e.method === 0) return raw.subarray(0, cap);
    if (e.method === 8) return inflateRawSync(raw, { maxOutputLength: cap });
  } catch {
    return null;
  }
  return null;
}

const DANGEROUS_EXT = /\.(exe|dll|com|scr|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|hta|msi|jar|sh|app|lnk|bin)$/i;

export function inspectDocx(buf: Buffer): Inspection {
  const entries = readZipDirectory(buf);
  if (typeof entries === 'string') return fail(entries);
  const basic = checkZipEntries(entries);
  if (!basic.ok) return basic;
  const names = new Set(entries.map((e) => e.name));
  if (!names.has('[Content_Types].xml') || !names.has('word/document.xml')) return fail('This is not a valid Word (.docx) document.');
  for (const e of entries) {
    const n = e.name.toLowerCase();
    if (n.endsWith('vbaproject.bin') || n.includes('vbadata')) return fail('Documents with macros are not accepted. Please save as a plain .docx or PDF.');
    if (n.startsWith('word/activex/') || n.startsWith('word/embeddings/')) return fail('Documents with embedded programs or objects are not accepted. Please remove them or save as PDF.');
    if (DANGEROUS_EXT.test(n)) return fail('The document contains a file type that is not allowed.');
  }
  const ct = entries.find((e) => e.name === '[Content_Types].xml');
  const ctXml = ct ? readZipEntry(buf, ct)?.toString('utf8') ?? '' : '';
  if (/macroEnabled/i.test(ctXml)) return fail('Documents with macros are not accepted. Please save as a plain .docx or PDF.');
  // Remote template / frame / object injection: relationships that fetch content from outside.
  for (const e of entries.filter((x) => x.name.endsWith('.rels'))) {
    const xml = readZipEntry(buf, e)?.toString('utf8');
    if (xml === undefined || xml === null) return fail('The document is damaged.');
    const rels = xml.match(/<Relationship\b[^>]*>/g) ?? [];
    for (const r of rels) {
      if (/TargetMode\s*=\s*"External"/i.test(r) && /Type\s*=\s*"[^"]*(attachedTemplate|oleObject|frame|subDocument|package)"/i.test(r)) {
        return fail('The document loads content from the internet when opened, which is not allowed. Please save a clean copy or a PDF.');
      }
    }
  }
  return OK;
}

export function inspectEpub(buf: Buffer): Inspection {
  const entries = readZipDirectory(buf);
  if (typeof entries === 'string') return fail(entries);
  const basic = checkZipEntries(entries);
  if (!basic.ok) return basic;
  if (entries[0]?.name !== 'mimetype' || !entries.some((e) => e.name === 'META-INF/container.xml')) return fail('This is not a valid EPUB file.');
  for (const e of entries) {
    if (DANGEROUS_EXT.test(e.name)) return fail('EPUB files with scripts or programs are not accepted.');
    if (/\.(x?html?|svg)$/i.test(e.name)) {
      const text = readZipEntry(buf, e)?.toString('utf8') ?? '';
      if (/<script\b/i.test(text) || /\son[a-z]+\s*=/i.test(text)) return fail('EPUB files with scripts are not accepted.');
    }
  }
  return OK;
}

// ------------------------------------------------------------------ PDF

const PDF_ACTIVE = [
  { re: /\/JavaScript\b|\/JS[\s/(<[]/, why: 'PDFs containing JavaScript are not accepted.' },
  { re: /\/Launch\b/, why: 'PDFs that launch other programs are not accepted.' },
  { re: /\/EmbeddedFiles?\b/, why: 'PDFs with embedded files are not accepted.' },
  { re: /\/RichMedia\b/, why: 'PDFs with embedded media are not accepted.' },
  { re: /\/XFA\b/, why: 'Interactive (XFA) PDF forms are not accepted.' },
];

export function inspectPdf(buf: Buffer, opts: { maxInflated?: number } = {}): Inspection {
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') return fail('This is not a valid PDF.');
  if (!buf.subarray(Math.max(0, buf.length - 2048)).toString('latin1').includes('%%EOF')) return fail('The PDF appears incomplete or damaged.');
  const text = buf.toString('latin1');
  if (/\/Encrypt\b/.test(text)) return fail('Password-protected or encrypted PDFs are not accepted.');
  const scan = (s: string): Inspection => {
    for (const a of PDF_ACTIVE) if (a.re.test(s)) return fail(a.why);
    return OK;
  };
  const direct = scan(text);
  if (!direct.ok) return direct;
  // Names can hide inside compressed object streams: inflate them (with a total cap) and scan too.
  const cap = opts.maxInflated ?? 120 * 1024 * 1024;
  let inflatedTotal = 0;
  const streamRe = /\/FlateDecode[\s\S]{0,400}?stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(text))) {
    const start = m.index + m[0].length;
    const end = text.indexOf('endstream', start);
    if (end < 0) break;
    try {
      const out = inflateSync(buf.subarray(start, end), { maxOutputLength: 30 * 1024 * 1024 });
      inflatedTotal += out.length;
      if (inflatedTotal > cap) return fail('The PDF expands to an unsafe size.');
      const r = scan(out.toString('latin1'));
      if (!r.ok) return r;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') return fail('The PDF expands to an unsafe size.');
      // Some streams use other encodings or are slightly malformed; ignore those.
    }
    streamRe.lastIndex = end;
  }
  return OK;
}

// ------------------------------------------------------------------ images

export const IMAGE_LIMITS = { maxSide: 10000, maxPixels: 50_000_000 };

export function imageSize(buf: Buffer, type: DetectedType): { width: number; height: number } | null {
  try {
    if (type === 'png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (type === 'webp') {
      const kind = buf.subarray(12, 16).toString('latin1');
      if (kind === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (kind === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (kind === 'VP8L') {
        const b = buf.readUInt32LE(21);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
      return null;
    }
    if (type === 'jpg') {
      let p = 2;
      while (p + 9 < buf.length) {
        if (buf[p] !== 0xff) return null;
        const marker = buf[p + 1];
        const len = buf.readUInt16BE(p + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buf.readUInt16BE(p + 5), width: buf.readUInt16BE(p + 7) };
        }
        p += 2 + len;
      }
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

export function inspectImage(buf: Buffer, type: DetectedType): Inspection {
  const size = imageSize(buf, type);
  if (!size || size.width < 1 || size.height < 1) return fail('The image could not be read. Please upload a standard JPG, PNG or WebP image.');
  if (size.width > IMAGE_LIMITS.maxSide || size.height > IMAGE_LIMITS.maxSide || size.width * size.height > IMAGE_LIMITS.maxPixels) {
    return fail(`The image is too large (${size.width}×${size.height}). Please keep it under ${IMAGE_LIMITS.maxSide} pixels on each side.`);
  }
  return OK;
}

/** Runs the right inspection for a detected file type. */
export function inspectFile(buf: Buffer, type: DetectedType): Inspection {
  switch (type) {
    case 'pdf': return inspectPdf(buf);
    case 'docx': return inspectDocx(buf);
    case 'epub': return inspectEpub(buf);
    case 'jpg': case 'png': case 'webp': return inspectImage(buf, type);
    default: return fail('This file type is not allowed.');
  }
}
