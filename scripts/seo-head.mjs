/**
 * The <head> tags of one pre-rendered page: canonical, en / ur / x-default alternates, Open Graph and Twitter
 * cards, and structured data (JSON-LD) built from the site's own data. Only facts already on the site go into
 * the structured data: no placeholder fares, times or addresses (a terminal is listed only once its address is
 * marked confirmed in the admin panel).
 */
import { SITE, LANGS, urlFor } from "./seo-pages.mjs";

const OG_IMAGE = `${SITE}/og/newkhan-og.jpg`;
const ORG_ID = `${SITE}/#organization`;

export const escAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const json = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const strip = (title) => String(title).replace(/ \| New Khan$/, "");
/** "0311 1007555" / "+92 311…" → "+923111007555"; anything else → undefined. */
const intlPhone = (p) => {
  const d = String(p ?? "").replace(/\D/g, "");
  if (/^0\d{10}$/.test(d)) return `+92${d.slice(1)}`;
  if (/^92\d{10}$/.test(d)) return `+${d}`;
  return undefined;
};

function organization(site) {
  const c = site.company;
  const a = c.address ?? {};
  return {
    "@type": "Organization",
    "@id": ORG_ID,
    name: c.name,
    url: SITE,
    logo: `${SITE}/new-khan-logo-2026.png`,
    foundingDate: String(c.founded),
    email: c.email || undefined,
    telephone: c.helplineTel || undefined,
    address: a.street ? { "@type": "PostalAddress", streetAddress: a.street, addressLocality: a.city, addressRegion: a.region, addressCountry: a.country || "PK" } : undefined,
    contactPoint: c.helplineTel
      ? [{ "@type": "ContactPoint", telephone: c.helplineTel, contactType: "customer service", areaServed: "PK", availableLanguage: ["English", "Urdu"] }]
      : undefined,
    sameAs: Object.values(c.social ?? {}).filter((x) => typeof x === "string" && /^https?:\/\//.test(x)),
  };
}

function breadcrumbs(items) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })),
  };
}

/**
 * page: { lang, path, title, description, noindex }. titles: "<lang>/<path>" → title of pages drawn so far
 * (for breadcrumb names). site / routes: the loaded src/data/site.js and src/lib/routes.js.
 */
export function headTags({ lang, path, title, description, noindex }, { titles, site, routes }) {
  const tags = [];
  if (noindex) {
    tags.push('<meta name="robots" content="noindex">');
    return tags.join("\n    ");
  }
  // /routes is the same page as /fleet: point search engines at /fleet.
  const canonPath = path === "routes" ? "fleet" : path;
  const url = urlFor(lang, canonPath);
  tags.push(`<link rel="canonical" href="${escAttr(url)}">`);
  for (const l of LANGS) tags.push(`<link rel="alternate" hreflang="${l}" href="${escAttr(urlFor(l, canonPath))}">`);
  tags.push(`<link rel="alternate" hreflang="x-default" href="${escAttr(urlFor("en", canonPath))}">`);
  const og = {
    "og:type": "website",
    "og:site_name": "New Khan",
    "og:title": title,
    "og:description": description,
    "og:url": url,
    "og:locale": lang === "ur" ? "ur_PK" : "en_PK",
    "og:locale:alternate": lang === "ur" ? "en_PK" : "ur_PK",
    "og:image": OG_IMAGE,
    "og:image:width": "1200",
    "og:image:height": "630",
    "og:image:alt": "New Khan: intercity buses from Lahore since 1956",
  };
  for (const [k, v] of Object.entries(og)) tags.push(`<meta property="${k}" content="${escAttr(v)}">`);
  for (const [k, v] of Object.entries({ "twitter:card": "summary_large_image", "twitter:title": title, "twitter:description": description, "twitter:image": OG_IMAGE })) {
    tags.push(`<meta name="${k}" content="${escAttr(v)}">`);
  }

  // Structured data
  const graph = [];
  const home = urlFor(lang, "");
  const homeName = lang === "ur" ? "ہوم" : "Home";
  const fleetName = strip(titles[`${lang}/fleet`] ?? (lang === "ur" ? "بسیں اور روٹس" : "Fleet and routes"));
  if (path === "") {
    graph.push(organization(site), {
      "@type": "WebSite",
      "@id": `${SITE}/#website`,
      url: SITE,
      name: "New Khan",
      inLanguage: ["en", "ur"],
      publisher: { "@id": ORG_ID },
    });
  } else if (path.startsWith("routes/")) {
    graph.push(breadcrumbs([[homeName, home], [fleetName, urlFor(lang, "fleet")], [strip(title), url]]));
  } else {
    graph.push(breadcrumbs([[homeName, home], [strip(title), url]]));
  }
  if (path === "fleet") {
    graph.push({
      "@type": "ItemList",
      name: fleetName,
      itemListElement: routes.allRoutes.map((r, i) => ({ "@type": "ListItem", position: i + 1, name: routes.routeTitle(r, lang), url: urlFor(lang, `routes/${r.slug}`) })),
    });
  }
  if (path === "terminals") {
    for (const t of site.terminals.filter((x) => x.addressConfirmed)) {
      graph.push({
        "@type": "BusStation",
        name: t.name?.[lang] ?? t.name?.en,
        address: { "@type": "PostalAddress", streetAddress: t.address?.[lang] ?? t.address?.en, addressLocality: t.city?.[lang] ?? t.city?.en, addressCountry: "PK" },
        telephone: intlPhone(t.phone),
        url,
      });
    }
  }
  if (graph.length) tags.push(`<script type="application/ld+json">${json({ "@context": "https://schema.org", "@graph": graph })}</script>`);
  return tags.join("\n    ");
}
