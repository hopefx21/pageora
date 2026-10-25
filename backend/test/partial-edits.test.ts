import { describe, expect, it } from 'vitest';
import { authorFields, bookFields, categoryFields } from '../src/routes/admin/catalogue.js';
import { agreementFields } from '../src/routes/admin/operations.js';

// Regression: a partial edit must only contain the fields that were sent.
// Defaults in these schemas once reset a book's authors and source during an unrelated edit.
describe('partial admin edits never invent fields', () => {
  it('book: editing the price changes only the price', () => {
    expect(bookFields.partial().parse({ price_minor: 1000 })).toEqual({ price_minor: 1000 });
  });
  it('book: editing rights does not touch authors, source, format or featured', () => {
    const out = bookFields.partial().parse({ rights_cleared: true });
    expect(out).toEqual({ rights_cleared: true });
    expect(out).not.toHaveProperty('author_ids');
    expect(out).not.toHaveProperty('source');
  });
  it('agreement: "Mark signed" does not reset territory, exclusivity or basis', () => {
    expect(agreementFields.partial().parse({ status: 'signed', signed_at: '2026-10-25' })).toEqual({ status: 'signed', signed_at: '2026-10-25' });
  });
  it('author: editing the bio does not reset house or status', () => {
    expect(authorFields.partial().parse({ bio: 'New bio' })).toEqual({ bio: 'New bio' });
  });
  it('category: renaming does not reset sort order', () => {
    expect(categoryFields.partial().parse({ name: 'Fiction' })).toEqual({ name: 'Fiction' });
  });
});
