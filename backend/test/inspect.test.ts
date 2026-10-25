import { describe, expect, it } from 'vitest';
import { crc32, deflateRawSync, deflateSync } from 'node:zlib';
import { inspectDocx, inspectEpub, inspectFile, inspectImage, inspectPdf, imageSize } from '../src/lib/inspect.js';
import { detectFileType } from '../src/lib/files.js';

// ---- helpers: build real ZIP / PDF / image bytes ------------------------------------------

interface Entry { name: string; data: Buffer | string; deflate?: boolean; encrypted?: boolean; fakeSize?: number }

function zip(entries: Entry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const body = e.deflate ? deflateRawSync(raw) : raw;
    const name = Buffer.from(e.name);
    const flags = e.encrypted ? 1 : 0;
    const method = e.deflate ? 8 : 0;
    const size = e.fakeSize ?? raw.length;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(size, 22); lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(size, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const CT = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const cleanDocx = (extra: Entry[] = [], ct = CT) => zip([
  { name: '[Content_Types].xml', data: ct, deflate: true },
  { name: '_rels/.rels', data: '<Relationships><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>', deflate: true },
  { name: 'word/document.xml', data: '<w:document><w:body><w:p><w:r><w:t>Chapter One</w:t></w:r></w:p></w:body></w:document>', deflate: true },
  { name: 'word/_rels/document.xml.rels', data: '<Relationships><Relationship Id="h1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://pageora.example" TargetMode="External"/></Relationships>', deflate: true },
  ...extra,
]);

const pdf = (body: string) => Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n${body}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`, 'latin1');
const pdfWithStream = (content: string) => {
  const comp = deflateSync(Buffer.from(content, 'latin1'));
  return Buffer.concat([
    Buffer.from(`%PDF-1.7\n2 0 obj\n<< /Type /ObjStm /Filter /FlateDecode /Length ${comp.length} >>\nstream\n`, 'latin1'),
    comp,
    Buffer.from('\nendstream\nendobj\ntrailer\n<< >>\n%%EOF\n', 'latin1'),
  ]);
};

const png = (w: number, h: number) => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
};
const jpeg = (w: number, h: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

// ---- DOCX ---------------------------------------------------------------------------------

describe('Word documents', () => {
  it('accepts a clean .docx (external hyperlinks are fine)', () => {
    const d = cleanDocx();
    expect(detectFileType(d)).toBe('docx');
    expect(inspectDocx(d)).toEqual({ ok: true });
  });
  it('refuses macros (vbaProject.bin)', () => {
    expect(inspectDocx(cleanDocx([{ name: 'word/vbaProject.bin', data: 'macro' }]))).toMatchObject({ ok: false, reason: expect.stringMatching(/macros/) });
  });
  it('refuses macro-enabled content types', () => {
    expect(inspectDocx(cleanDocx([], CT.replace('document.main+xml', 'document.macroEnabled.main+xml')))).toMatchObject({ ok: false });
  });
  it('refuses embedded objects and ActiveX', () => {
    expect(inspectDocx(cleanDocx([{ name: 'word/embeddings/oleObject1.bin', data: 'x' }]))).toMatchObject({ ok: false });
    expect(inspectDocx(cleanDocx([{ name: 'word/activeX/activeX1.xml', data: 'x' }]))).toMatchObject({ ok: false });
  });
  it('refuses a remote template (loads content from the internet when opened)', () => {
    const rels = { name: 'word/_rels/settings.xml.rels', data: '<Relationships><Relationship Id="rT" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="http://evil.example/t.dotm" TargetMode="External"/></Relationships>', deflate: true };
    expect(inspectDocx(cleanDocx([rels]))).toMatchObject({ ok: false, reason: expect.stringMatching(/internet/) });
  });
  it('refuses executables hidden inside', () => {
    expect(inspectDocx(cleanDocx([{ name: 'word/media/run.exe', data: 'MZ' }]))).toMatchObject({ ok: false });
  });
  it('refuses password-protected archives, path tricks and zip bombs', () => {
    expect(inspectDocx(cleanDocx([{ name: 'word/x.xml', data: 'x', encrypted: true }]))).toMatchObject({ ok: false, reason: expect.stringMatching(/Password/) });
    expect(inspectDocx(cleanDocx([{ name: '../evil.xml', data: 'x' }]))).toMatchObject({ ok: false });
    // Claims to expand to 500 MB
    expect(inspectDocx(cleanDocx([{ name: 'word/media/bomb.xml', data: 'x'.repeat(1000), deflate: true, fakeSize: 500 * 1024 * 1024 }]))).toMatchObject({ ok: false, reason: expect.stringMatching(/unsafe size/) });
  });
  it('refuses a zip that is not a Word document', () => {
    expect(inspectDocx(zip([{ name: 'word/document.xml', data: 'x' }]))).toMatchObject({ ok: false });
  });
});

// ---- EPUB ---------------------------------------------------------------------------------

describe('EPUB files', () => {
  const epub = (extra: Entry[] = []) => zip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: '<container/>', deflate: true },
    { name: 'OEBPS/ch1.xhtml', data: '<html><body><p>Hello</p></body></html>', deflate: true },
    ...extra,
  ]);
  it('accepts a clean EPUB', () => {
    expect(detectFileType(epub())).toBe('epub');
    expect(inspectEpub(epub())).toEqual({ ok: true });
  });
  it('refuses scripts in pages, event handlers and .js files', () => {
    expect(inspectEpub(epub([{ name: 'OEBPS/ch2.xhtml', data: '<html><script>alert(1)</script></html>', deflate: true }]))).toMatchObject({ ok: false });
    expect(inspectEpub(epub([{ name: 'OEBPS/ch3.xhtml', data: '<img src="a.png" onerror="x()"/>', deflate: true }]))).toMatchObject({ ok: false });
    expect(inspectEpub(epub([{ name: 'OEBPS/app.js', data: 'x' }]))).toMatchObject({ ok: false });
  });
});

// ---- PDF ----------------------------------------------------------------------------------

describe('PDFs', () => {
  it('accepts a plain PDF', () => {
    expect(inspectPdf(pdf('3 0 obj << /Type /Page >> endobj'))).toEqual({ ok: true });
  });
  it('refuses JavaScript, launch actions, embedded files, rich media and XFA', () => {
    expect(inspectPdf(pdf('<< /S /JavaScript /JS (app.alert(1)) >>'))).toMatchObject({ ok: false, reason: expect.stringMatching(/JavaScript/) });
    expect(inspectPdf(pdf('<< /S /Launch /F (cmd.exe) >>'))).toMatchObject({ ok: false });
    expect(inspectPdf(pdf('<< /EmbeddedFiles 4 0 R >>'))).toMatchObject({ ok: false });
    expect(inspectPdf(pdf('<< /RichMedia 5 0 R >>'))).toMatchObject({ ok: false });
    expect(inspectPdf(pdf('<< /AcroForm << /XFA 6 0 R >> >>'))).toMatchObject({ ok: false });
  });
  it('finds JavaScript hidden inside a compressed object stream', () => {
    expect(inspectPdf(pdfWithStream('<< /OpenAction << /S /JavaScript /JS (evil) >> >>'))).toMatchObject({ ok: false, reason: expect.stringMatching(/JavaScript/) });
    expect(inspectPdf(pdfWithStream('<< /Type /Page >>'))).toEqual({ ok: true });
  });
  it('refuses encrypted and incomplete PDFs', () => {
    expect(inspectPdf(pdf('trailer << /Encrypt 9 0 R >>'))).toMatchObject({ ok: false, reason: expect.stringMatching(/encrypted/) });
    expect(inspectPdf(Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n'))).toMatchObject({ ok: false, reason: expect.stringMatching(/incomplete/) });
  });
});

// ---- images -------------------------------------------------------------------------------

describe('images', () => {
  it('reads real dimensions from PNG and JPEG', () => {
    expect(imageSize(png(600, 900), 'png')).toEqual({ width: 600, height: 900 });
    expect(imageSize(jpeg(1200, 1800), 'jpg')).toEqual({ width: 1200, height: 1800 });
  });
  it('accepts normal covers and refuses oversized ones', () => {
    expect(inspectImage(png(1600, 2400), 'png')).toEqual({ ok: true });
    expect(inspectImage(png(20000, 30000), 'png')).toMatchObject({ ok: false, reason: expect.stringMatching(/too large/) });
    expect(inspectImage(jpeg(9000, 9000), 'jpg')).toMatchObject({ ok: false });
  });
  it('dispatches by detected type', () => {
    expect(inspectFile(png(10, 10), 'png')).toEqual({ ok: true });
  });
});
