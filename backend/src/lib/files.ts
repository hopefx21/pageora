/** Detects a file's real type from its first bytes, so a renamed file can't sneak through. */
export type DetectedType = 'pdf' | 'epub' | 'docx' | 'jpg' | 'png' | 'webp';

export function detectFileType(buf: Buffer): DetectedType | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  // EPUB is a ZIP whose first entry is the uncompressed "mimetype" file.
  if (
    buf.length >= 58 &&
    buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04 &&
    buf.subarray(30, 58).toString('latin1') === 'mimetypeapplication/epub+zip'
  ) return 'epub';
  // A Word document is a ZIP that contains word/document.xml (listed in the ZIP's directory).
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04 && buf.includes(Buffer.from('word/document.xml'))) return 'docx';
  return null;
}

export const MIME: Record<DetectedType, string> = {
  pdf: 'application/pdf',
  epub: 'application/epub+zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};
