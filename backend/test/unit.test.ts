import { describe, expect, it, beforeEach } from 'vitest';
import { safeEqual, hmacSha256Hex, randomCode } from '../src/lib/crypto.js';
import { detectFileType } from '../src/lib/files.js';
import { formatCedis, toMinor } from '../src/lib/money.js';
import { sanitizeSearch } from '../src/services/catalogue.js';
import { env, resetEnvCache } from '../src/config/env.js';

describe('money', () => {
  it('formats pesewas as cedis', () => {
    expect(formatCedis(2900)).toBe('GH₵29.00');
    expect(formatCedis(5)).toBe('GH₵0.05');
  });
  it('converts provider decimals without float drift', () => {
    expect(toMinor(29)).toBe(2900);
    expect(toMinor('39.99')).toBe(3999);
    expect(toMinor(0.1 + 0.2)).toBe(30);
    expect(Number.isNaN(toMinor('abc'))).toBe(true);
  });
});

describe('crypto helpers', () => {
  it('compares secrets safely', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual(undefined, 'abc')).toBe(false);
  });
  it('produces stable HMACs', () => {
    expect(hmacSha256Hex('k', 'body')).toBe(hmacSha256Hex('k', Buffer.from('body')));
  });
  it('generates unambiguous codes', () => {
    const c = randomCode(12);
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
  });
});

describe('file type detection', () => {
  it('detects real PDFs and rejects renamed files', () => {
    expect(detectFileType(Buffer.from('%PDF-1.7\n...'))).toBe('pdf');
    expect(detectFileType(Buffer.from('<html>not a pdf'))).toBeNull();
  });
  it('detects images', () => {
    expect(detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('jpg');
    expect(detectFileType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('png');
    expect(detectFileType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
  });
  it('detects EPUB containers', () => {
    const header = Buffer.alloc(30);
    header.write('PK\x03\x04', 0, 'latin1');
    const epub = Buffer.concat([header, Buffer.from('mimetypeapplication/epub+zip', 'latin1')]);
    expect(detectFileType(epub)).toBe('epub');
  });
});

describe('search sanitising', () => {
  it('strips PostgREST filter syntax', () => {
    expect(sanitizeSearch('money),id.eq.(1')).toBe('money id eq 1');
    expect(sanitizeSearch('  The   First  ')).toBe('The First');
    expect(sanitizeSearch('a'.repeat(200)).length).toBe(80);
  });
});

describe('environment rules', () => {
  const base = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
  };
  let saved: NodeJS.ProcessEnv;
  beforeEach(() => {
    saved = { ...process.env };
    resetEnvCache();
  });
  const withEnv = (vars: Record<string, string>) => {
    process.env = { ...saved, ...base, ...vars };
    resetEnvCache();
    try {
      return env();
    } finally {
      process.env = saved;
      resetEnvCache();
    }
  };

  it('refuses the mock payment provider in production', () => {
    expect(() => withEnv({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'mock', MOCK_WEBHOOK_SECRET: 's' })).toThrow(/development only/);
  });
  it('switches payments off when PAYMENT_PROVIDER is not set, even in production', () => {
    const before = process.env.PAYMENT_PROVIDER;
    delete saved.PAYMENT_PROVIDER;
    try {
      const e = withEnv({ NODE_ENV: 'production' });
      expect(e.PAYMENT_PROVIDER).toBe('none');
    } finally {
      if (before !== undefined) saved.PAYMENT_PROVIDER = before;
    }
  });
  it('accepts PAYMENT_PROVIDER=disabled as "payments off"', () => {
    expect(withEnv({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'disabled' }).PAYMENT_PROVIDER).toBe('none');
    expect(withEnv({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'Disabled ' }).PAYMENT_PROVIDER).toBe('none');
    expect(withEnv({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'none' }).PAYMENT_PROVIDER).toBe('none');
  });
  it('rejects an unknown payment provider instead of guessing', () => {
    expect(() => withEnv({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'off' })).toThrow(/PAYMENT_PROVIDER/);
  });
  it('requires Flutterwave secrets when Flutterwave is selected', () => {
    expect(() => withEnv({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'flutterwave' })).toThrow(/FLUTTERWAVE_SECRET_KEY/);
  });
  it('accepts a complete production configuration', () => {
    const e = withEnv({
      NODE_ENV: 'production',
      PAYMENT_PROVIDER: 'flutterwave',
      FLUTTERWAVE_SECRET_KEY: 'FLWSECK_TEST-xxx',
      FLUTTERWAVE_WEBHOOK_HASH: 'a-long-random-secret-hash',
    });
    expect(e.ALLOW_DEMO_PURCHASES).toBe(false);
  });
});

describe('blank optional settings', () => {
  it('treats empty values as not set', () => {
    const saved = { ...process.env };
    process.env = { ...saved, SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40), PAYMENT_PROVIDER: 'mock', MOCK_WEBHOOK_SECRET: 's', SUPPORT_EMAIL: '', RESEND_API_KEY: '' };
    resetEnvCache();
    try {
      expect(env().SUPPORT_EMAIL).toBeUndefined();
    } finally {
      process.env = saved;
      resetEnvCache();
    }
  });
});

describe('Word document detection', () => {
  it('recognises a .docx container and not a plain zip', () => {
    const header = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
    expect(detectFileType(Buffer.concat([header, Buffer.alloc(40), Buffer.from('[Content_Types].xml word/document.xml')]))).toBe('docx');
    expect(detectFileType(Buffer.concat([header, Buffer.alloc(40), Buffer.from('some/other.txt')]))).toBeNull();
  });
});
