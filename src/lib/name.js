/**
 * Person names, as the server accepts them (backend utils/schemas.js `personName`): at least 2 characters, and only
 * letters (any language), spaces, dots, apostrophes and hyphens. Shared by checkout, sign-up, My account, Book a
 * parcel and the conductor's road passenger, so every form says exactly what is wrong.
 */
const NAME_CHAR = /[\p{L}\p{M} .'-]/u;

/** null when fine, else { key: "missing" | "short" | "digits" | "symbols", chars } (chars: what to remove). */
export function nameProblem(v, { required = true } = {}) {
  const t = String(v ?? "").trim();
  if (!t) return required ? { key: "missing" } : null;
  const bad = [...new Set([...t].filter((c) => !NAME_CHAR.test(c)))];
  // The characters are isolated left-to-right, so they read correctly inside an Urdu sentence too.
  if (bad.length) return { key: bad.every((c) => /\p{Nd}/u.test(c)) ? "digits" : "symbols", chars: `⁦${bad.join(" ")}⁩` };
  if (t.length < 2) return { key: "short" };
  return null;
}

export const NAME_MESSAGES = {
  missing: { en: "Enter the full name.", ur: "پورا نام لکھیں۔" },
  short: { en: "The name is too short: enter at least 2 letters.", ur: "نام بہت مختصر ہے: کم از کم 2 حروف لکھیں۔" },
  digits: { en: "Names can't contain numbers. Remove: {chars}", ur: "نام میں ہندسے نہیں ہو سکتے۔ یہ ہٹائیں: {chars}" },
  symbols: { en: "Names can only have letters, spaces and . ' - Remove: {chars}", ur: "نام میں صرف حروف، خالی جگہ اور . ' - ہو سکتے ہیں۔ یہ ہٹائیں: {chars}" },
};

/** The message for a name, "" when it is fine. `missing` replaces the empty-name wording (e.g. "Enter the sender's name."). */
export function nameMessage(v, { required = true, lang = "en", missing } = {}) {
  const p = nameProblem(v, { required });
  if (!p) return "";
  if (p.key === "missing" && missing) return missing;
  return NAME_MESSAGES[p.key][lang === "ur" ? "ur" : "en"].replace("{chars}", p.chars ?? "");
}
