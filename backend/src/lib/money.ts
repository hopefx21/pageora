/** Prices are stored as integer pesewas. 2900 -> "GH₵29.00". */
export function formatCedis(minor: number): string {
  return `GH₵${(minor / 100).toFixed(2)}`;
}

/** Converts a provider decimal amount (e.g. 29 or "29.00") into pesewas without float drift. */
export function toMinor(amount: number | string): number {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

export function toMajor(minor: number): number {
  return Math.round(minor) / 100;
}
