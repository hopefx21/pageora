/** 2900 -> "GH₵29.00" */
export function cedis(minor: number): string {
  return `GH₵${(minor / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function authorLine(authors: { name: string }[]): string {
  const names = authors.map((a) => a.name);
  if (names.length <= 1) return names[0] ?? 'Pageora';
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

/** "29.00" -> 2900. Returns null if not a valid price. */
export function parseCedis(input: string): number | null {
  const v = input.trim().replace(/^GH₵\s*/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  return Math.round(Number(v) * 100);
}
