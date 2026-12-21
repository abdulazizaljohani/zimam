// Decimal boundary shared by the labs. Reject mixed text and extra precision.
export function digits(value) {
  return String(value ?? '').replace(/[٠-٩۰-۹০-৯]/gu, c => {
    const n = c.codePointAt(0);
    return n >= 0x9E6 ? n - 0x9E6 : n & 15;
  }).replace(/[\u061c\u200e\u200f]/g, '').trim();
}
export function scaled(value, places = 2, max = 99999999999n) {
  const s = digits(value).replace(/٫/g, '.').replace(/٬/g, ',');
  if (!s || s.length > 26 || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s)) return null;
  const [head, tail = ''] = s.replaceAll(',', '').split('.');
  if (/[1-9]/.test(tail.slice(places))) return null;
  const val = BigInt(head + tail.slice(0, places).padEnd(places, '0'));
  return val <= max ? val : null;
}
export const format = (n, places=2) => {
  if (n == null) return '—';
  const part = String(n < 0n ? -n : n).padStart(places+1,'0');
  const high = places ? part.slice(0,-places) : part;
  return (n < 0n ? '−' : '') + high.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (places ? '.' + part.slice(-places) : '');
};
export const money = n => n == null ? 'غير محسوب' : format(n) + ' ر.س';
export const divide = (n, d) => (n + d / 2n) / d; // non-negative, nearest, half up
