/**
 * Search-as-you-type for dropdowns (city boxes, terminal lists, every long admin dropdown).
 *
 * Typing "di" finds, best first:
 *   1. names that START with it ("D-I-Khan"),
 *   2. names where a WORD starts with it ("New Khan DI Khan Terminal"),
 *   3. names that CONTAIN it anywhere ("Rawalpindi").
 * Capitals, spaces, dots and hyphens do not matter ("dikhan" finds "D-I-KHAN"). Within each group the list keeps
 * its own order. An empty search returns everything, in order.
 */

/** Lower case, accents and marks removed (Urdu vowel marks too), and only letters and digits kept. */
const compact = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\p{M}]/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** Where each word starts, counted in compact characters ("New Khan DI" -> [0, 3, 7]). */
function wordStarts(s) {
  const words = String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\p{M}]/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const starts = [];
  let at = 0;
  for (const w of words) {
    starts.push(at);
    at += w.length;
  }
  return starts;
}

/** 0 = starts with, 1 = a word starts with, 2 = contains, -1 = no match. */
export function matchRank(text, query) {
  const q = compact(query);
  if (!q) return 0;
  const t = compact(text);
  if (!t) return -1;
  if (t.startsWith(q)) return 0;
  if (wordStarts(text).some((i) => t.startsWith(q, i))) return 1;
  return t.includes(q) ? 2 : -1;
}

/**
 * The items that match `query`, best first. `textsOf(item)` gives every name an item may be found by (for
 * example its English and Urdu names): the best of them counts.
 */
export function filterItems(items, query, textsOf) {
  if (!compact(query)) return items;
  const ranked = [];
  items.forEach((item, order) => {
    const ranks = textsOf(item).map((t) => matchRank(t, query)).filter((r) => r >= 0);
    if (ranks.length) ranked.push({ item, rank: Math.min(...ranks), order });
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.order - b.order).map((x) => x.item);
}

/**
 * The part of `text` to show in bold for `query`: [before, match, after], or null when the typed letters are not
 * found as they are (e.g. "dikhan" inside "D-I-KHAN": still a match, just not highlighted).
 */
export function highlightParts(text, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return null;
  const s = String(text ?? "");
  const i = s.toLowerCase().indexOf(q);
  return i < 0 ? null : [s.slice(0, i), s.slice(i, i + q.length), s.slice(i + q.length)];
}
