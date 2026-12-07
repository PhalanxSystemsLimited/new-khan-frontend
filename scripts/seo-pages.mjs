/**
 * The public website pages search engines may show, built from the same data the site uses (src/data/site.js
 * with the content saved in the admin panel applied, and src/lib/routes.js). Used by postbuild.mjs for the
 * sitemap (and the pre-rendered pages).
 *
 * Private pages are never listed: booking steps (/book/...), account, sign-in callbacks, /admin, /r and /t.
 */
import { createServer } from "vite";

export const SITE = "https://www.newkhan.pk";
export const LANGS = ["en", "ur"];

/** Paths after /en or /ur ("" = home). /routes is the same page as /fleet, so only /fleet is listed. /book (the search
 * form, no text of its own) stays an app page like the other booking steps. */
const STATIC_PATHS = ["", "about", "fleet", "terminals", "cargo", "charter", "policies", "privacy", "terms"];

/**
 * Loads the site's data the way the browser does: the admin panel's saved content first (live builds), then the
 * route list, which is worked out from it when it is first imported. Returns { paths, vite } (close vite after).
 */
export async function loadSite({ root, env, log = console.log }) {
  const vite = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false } });
  const site = await vite.ssrLoadModule("/src/data/site.js");
  let content = null;
  if (env.VITE_API_MODE === "live" && env.VITE_API_URL) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 10000);
      // ?build= skips any cached copy: a rebuild asked for right after a save must see the new text.
      const res = await fetch(`${env.VITE_API_URL.replace(/\/$/, "")}/content?build=${Date.now()}`, { signal: ctl.signal, cache: "no-store" });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      content = (await res.json()).data ?? {};
      site.applySiteContent(content);
      log("seo: using the content saved in the admin panel");
    } catch (e) {
      log(`seo: could not load the saved content (${e.message}); using the text built into the site`);
    }
  }
  const routes = await vite.ssrLoadModule("/src/lib/routes.js");
  const paths = [
    ...STATIC_PATHS,
    ...routes.allRoutes.map((r) => `routes/${r.slug}`),
    ...routes.destinationIds.map((id) => `routes/to/${id}`),
  ];
  return { paths: [...new Set(paths)], vite, content };
}

/** https://www.newkhan.pk/en/fleet (no trailing slash; home is /en). */
export const urlFor = (lang, path) => `${SITE}/${lang}${path ? `/${path}` : ""}`;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * sitemap.xml: every page in English and Urdu, each with its en / ur / x-default alternates. lastmod is the build
 * date: the site is rebuilt whenever content is saved in the admin panel or new code is deployed.
 */
export function sitemapXml(paths, lastmod = new Date().toISOString().slice(0, 10)) {
  const urls = paths.flatMap((p) =>
    LANGS.map((lang) => {
      const alts = [...LANGS.map((l) => [l, urlFor(l, p)]), ["x-default", urlFor("en", p)]]
        .map(([hl, href]) => `    <xhtml:link rel="alternate" hreflang="${hl}" href="${esc(href)}"/>`)
        .join("\n");
      return `  <url>\n    <loc>${esc(urlFor(lang, p))}</loc>\n    <lastmod>${lastmod}</lastmod>\n${alts}\n  </url>`;
    }),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join("\n")}
</urlset>
`;
}
