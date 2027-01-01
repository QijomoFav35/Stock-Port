/** Thousands in groups of three: "1,000", "12.345.678". */
const grouped = (whole: string, mark: string) => {
  const [first, ...rest] = whole.split(mark);
  return /^[1-9]\d{0,2}$/.test(first) && rest.length > 0 && rest.every((g) => /^\d{3}$/.test(g));
};

/**
 * What someone typed or pasted into a number field, as a plain number text ("1,000" → "1000", "1,5" → "1.5",
 * "1.234,50" → "1234.50"). "" = a group of thousands is still being typed ("1,234,5", "1 2"), so there is no number yet.
 * Undefined = not a number ("1,2,3", "1,23.45"), so the field ignores that key or paste.
 * `decimalComma`: the reader's own numbers use a decimal comma (Germany, France, Brazil), so "1,000" is 1 and not 1000.
 */
export function readAmount(typed: string, decimalComma = false): string | undefined {
  // One dollar sign, in front or behind. Spaces only between thousands: "1 000,50" is 1000.50, "1 2" is no amount.
  const t = typed.trim().replace(/^\$\s*|\s*\$$/, "");
  if (/\s/.test(t)) {
    const [, whole, rest] = /^([\d\s]*\d)([.,]\d*)?$/.exec(t) ?? [];
    if (!whole) return undefined;
    const parts = whole.replace(/\s/g, " ");
    if (!grouped(parts, " ")) return /^[1-9]\d{0,2}( \d{3})* \d{1,2}$/.test(parts) && !rest ? "" : undefined;
    return parts.split(" ").join("") + (rest ?? "").replace(",", ".");
  }
  if (!/^[\d.,]*$/.test(t)) return undefined;
  const dots = t.split(".").length - 1;
  const commas = t.split(",").length - 1;
  if (!commas && dots <= 1) return t;
  if (dots && commas) {
    // The last mark is the decimal one, and it can only be there once.
    const point = t.lastIndexOf(".") > t.lastIndexOf(",") ? "." : ",";
    const mark = point === "." ? "," : ".";
    const [whole, cents, ...more] = t.split(point);
    return !more.length && grouped(whole, mark) ? `${whole.split(mark).join("")}.${cents}` : undefined;
  }
  const mark = commas ? "," : ".";
  // Without this, one more zero after "1,00" would turn 1 into 1000.
  if (decimalComma && commas === 1) return t.replace(",", ".");
  // One comma: thousands before exactly three digits, else a decimal comma. "0,125" can only be a decimal.
  if (grouped(t, mark)) return t.split(mark).join("");
  if (commas === 1) return t.replace(",", ".");
  const cut = t.lastIndexOf(mark);
  return grouped(t.slice(0, cut), mark) && /^\d{0,2}$/.test(t.slice(cut + 1)) ? "" : undefined;
}

/** True when this language writes 1.5 as "1,5". */
export function usesDecimalComma(language: string): boolean {
  try {
    return new Intl.NumberFormat(language).format(1.5).includes(",");
  } catch {
    return false;
  }
}
