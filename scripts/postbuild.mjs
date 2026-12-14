/**
 * Runs after `vite build` (npm run build):
 *  1. Pre-renders every public page in English and Urdu to its own HTML file (dist/en.html, dist/en/fleet.html,
 *     dist/ur/routes/lahore-to-mianwali.html ...), with the page's real text, title, description, canonical,
 *     en / ur alternates, Open Graph tags and structured data. Search engines and WhatsApp / Facebook previews
 *     read these without running JavaScript; in the browser the live app is drawn in their place (src/main.jsx).
 *  2. Writes dist/404.html (status 404, noindex) and dist/sitemap.xml.
 * Private pages (booking steps, account, /admin, /r, /t) are not pre-rendered: they stay on the app shell
 * (dist/index.html, also saved as dist/app-shell.html: vercel.json sends those addresses there, because with
 * "cleanUrls" a rewrite to /index.html is turned into a redirect and Vercel answered them with the 404 page). A failure stops the build, so a broken page is caught before it is deployed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { LANGS, loadSite, sitemapXml } from "./seo-pages.mjs";
import { escAttr, headTags } from "./seo-head.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const env = { ...loadEnv("production", root, "VITE_"), ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("VITE_"))) };
// Preload the two Latin fonts every page shows first (text and headlines), on the app shell and every page made
// from it. Their file names carry a hash, so they are looked up in the build output.
const assets = fs.readdirSync(path.join(dist, "assets"));
const preloads = [/^dm-sans-latin-wght-normal-.*\.woff2$/, /^bricolage-grotesque-latin-wght-normal-.*\.woff2$/].map((re) => {
  const f = assets.find((a) => re.test(a));
  if (!f) throw new Error(`postbuild: no font file matching ${re} in dist/assets`);
  return `<link rel="preload" href="/assets/${f}" as="font" type="font/woff2" crossorigin>`;
});
// src/main.jsx loads the saved site content first, then the app (src/App.jsx). Preloading the app's code lets the
// browser download it while the content request is still out, instead of after it (it still runs after).
const manifest = JSON.parse(fs.readFileSync(path.join(dist, ".vite", "manifest.json"), "utf8"));
// The app is the chunk named "App" that the entry (index.html) imports on demand; its manifest key varies.
const appKey = (manifest["index.html"]?.dynamicImports ?? []).find((k) => manifest[k]?.name === "App");
if (!appKey) throw new Error("postbuild: the App chunk is not in the build manifest; update scripts/postbuild.mjs");
const appFiles = new Set();
(function walk(key) {
  const c = manifest[key];
  if (!c || c.isEntry || appFiles.has(c.file)) return;
  appFiles.add(c.file);
  for (const k of c.imports ?? []) walk(k);
})(appKey);
for (const f of appFiles) preloads.push(`<link rel="modulepreload" crossorigin href="/${f}">`);
fs.rmSync(path.join(dist, ".vite"), { recursive: true, force: true }); // only needed here: not deployed
// The API is on another address: open the connection to it while the page loads.
const apiOrigin = env.VITE_API_MODE === "live" && /^https?:\/\//.test(env.VITE_API_URL ?? "") ? new URL(env.VITE_API_URL).origin : null;
if (apiOrigin) preloads.unshift(`<link rel="preconnect" href="${apiOrigin}" crossorigin>`);
const shell = fs.readFileSync(path.join(dist, "index.html"), "utf8");
const template = shell.includes('rel="preload"') ? shell : shell.replace("</head>", () => `  ${preloads.join("\n    ")}\n  </head>`);
fs.writeFileSync(path.join(dist, "index.html"), template);
fs.writeFileSync(path.join(dist, "app-shell.html"), template);
for (const mark of [/<html lang="en" dir="ltr">/, /<title>[\s\S]*?<\/title>/, /<meta\s+name="description"\s+content="[^"]*"\s*\/>/, /<div id="root"><\/div>/]) {
  if (!mark.test(template)) throw new Error(`postbuild: dist/index.html no longer matches ${mark}; update scripts/postbuild.mjs`);
}

// React warns that layout effects do not run at build time; harmless here (the browser draws the page again).
const consoleError = console.error;
console.error = (...a) => (typeof a[0] === "string" && a[0].includes("useLayoutEffect does nothing on the server") ? undefined : consoleError(...a));

const { paths, vite } = await loadSite({ root, env });
try {
  const site = await vite.ssrLoadModule("/src/data/site.js");
  const routes = await vite.ssrLoadModule("/src/lib/routes.js");
  const { render } = await vite.ssrLoadModule("/src/entry-server.jsx");
  const titles = {};

  /** One page's HTML: the app shell with the page drawn into #root and its own <html lang>, title and head tags. */
  function page(lang, p, { noindex = false } = {}) {
    const url = `/${lang}${p ? `/${p}` : ""}`;
    const { html, meta } = render(url);
    if (!noindex && (!html || html.length < 1000)) throw new Error(`postbuild: ${url} rendered almost nothing`);
    const title = meta.title;
    const description = meta.description;
    titles[`${lang}/${p}`] = title;
    const head = headTags({ lang, path: p, title, description, noindex }, { titles, site, routes });
    return template
      .replace('<html lang="en" dir="ltr">', `<html lang="${lang}" dir="${lang === "ur" ? "rtl" : "ltr"}">`)
      .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escAttr(title)}</title>`)
      .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/>/, () => `<meta name="description" content="${escAttr(description)}" />\n    ${head}`)
      .replace('<div id="root"></div>', () => `<div id="root">${html}</div>`);
  }
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };

  // /fleet first: the route pages' breadcrumbs use its title. /routes is the same page as /fleet (not in the sitemap).
  const order = ["fleet", ...paths.filter((p) => p !== "fleet"), "routes"];
  let n = 0;
  for (const lang of LANGS) {
    for (const p of order) {
      write(path.join(dist, p ? `${lang}/${p}.html` : `${lang}.html`), page(lang, p));
      n += 1;
    }
  }
  write(path.join(dist, "404.html"), page("en", "this-page-does-not-exist", { noindex: true }));
  fs.writeFileSync(path.join(dist, "sitemap.xml"), sitemapXml(paths));
  console.log(`seo: ${n} pages pre-rendered, 404.html and sitemap.xml (${paths.length} pages x 2 languages) written`);
} finally {
  console.error = consoleError;
  await vite.close();
}
