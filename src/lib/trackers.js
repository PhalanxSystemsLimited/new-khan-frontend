/**
 * Third-party scripts that need the visitor's consent (analytics, advertising, chat widgets...). NONE today.
 *
 * To add one, put it in TRACKERS with its category. From then on:
 *  - the cookie banner appears for visitors who have not chosen yet (it stays hidden while this list is empty);
 *  - the script is added to the page only after its category is allowed, never before;
 *  - turning the category off later deletes the cookies listed here and reloads the page.
 * Google tags (google: true) also get Google Consent Mode v2: everything "denied" until the visitor allows it.
 * Never add a tracker straight to index.html: it would run before anyone is asked.
 *
 * Example (Google Analytics 4):
 *   { id: "ga4", category: "analytics", google: true, src: "https://www.googletagmanager.com/gtag/js?id=G-XXXXXXX",
 *     cookies: ["_ga", "_gid", "_gat"], init: (gtag) => { gtag("js", new Date()); gtag("config", "G-XXXXXXX"); } }
 *
 * @typedef {{ id: string, category: "functional" | "analytics" | "marketing", src: string, cookies?: string[],
 *   google?: boolean, init?: (gtag: (...a: unknown[]) => void) => void }} Tracker
 * @type {Tracker[]}
 */
export const TRACKERS = [];

/** Categories some tracker uses: the banner is needed only when there is at least one. */
export const usedCategories = () => new Set(TRACKERS.map((t) => t.category));
export const needsConsent = () => TRACKERS.length > 0;

const gtagOf = () => {
  window.dataLayer = window.dataLayer || [];
  // Google's own snippet: gtag pushes its `arguments` object.
  window.gtag = window.gtag || function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  };
  return window.gtag;
};

/** Google Consent Mode v2 values for the visitor's choice. */
const googleConsent = (c) => {
  const v = (on) => (on ? "granted" : "denied");
  return {
    analytics_storage: v(c.analytics),
    ad_storage: v(c.marketing),
    ad_user_data: v(c.marketing),
    ad_personalization: v(c.marketing),
    functionality_storage: v(c.functional),
    personalization_storage: v(c.functional),
  };
};

let defaultsSet = false;
/**
 * Adds the scripts of the allowed categories (once each). Called by ConsentScripts whenever consent changes.
 * @param {{ functional: boolean, analytics: boolean, marketing: boolean }} consent
 */
export function applyTrackers(consent) {
  if (typeof document === "undefined" || !TRACKERS.length) return;
  if (TRACKERS.some((t) => t.google)) {
    const gtag = gtagOf();
    if (!defaultsSet) {
      gtag("consent", "default", { ...googleConsent({}), security_storage: "granted", wait_for_update: 500 });
      defaultsSet = true;
    }
    gtag("consent", "update", googleConsent(consent));
  }
  for (const t of TRACKERS) {
    if (!consent[t.category] || document.querySelector(`script[data-nk-tracker="${t.id}"]`)) continue;
    const s = document.createElement("script");
    s.async = true;
    s.src = t.src;
    s.dataset.nkTracker = t.id;
    document.head.appendChild(s);
    if (t.init) t.init(t.google ? gtagOf() : () => {});
  }
}

/** Takes away the scripts and cookies of categories the visitor has turned off (the page reloads after). */
export function removeTrackers(categories) {
  if (typeof document === "undefined") return;
  const host = window.location.hostname;
  const domains = ["", host, `.${host}`, `.${host.split(".").slice(-2).join(".")}`];
  for (const t of TRACKERS.filter((x) => categories.includes(x.category))) {
    document.querySelectorAll(`script[data-nk-tracker="${t.id}"]`).forEach((s) => s.remove());
    const names = document.cookie.split(";").map((c) => c.split("=")[0].trim()).filter((n) => (t.cookies ?? []).some((p) => n === p || n.startsWith(`${p}_`) || n.startsWith(p)));
    for (const n of names) for (const d of domains) document.cookie = `${n}=; Max-Age=0; path=/${d ? `; domain=${d}` : ""}`;
  }
}
