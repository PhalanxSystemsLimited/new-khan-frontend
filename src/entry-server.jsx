/**
 * Build time only (scripts/postbuild.mjs): draws one public page to HTML, so search engines and link previews
 * (WhatsApp, Facebook) get the real text without running JavaScript. In the browser, main.jsx then draws the
 * live app in its place. Returns the page's HTML and the title / description the page set.
 */
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { AppRoutes } from "./App";
import { PageMetaContext } from "./components/parts";

export function render(url) {
  const meta = {};
  const html = renderToString(
    <PageMetaContext.Provider value={meta}>
      <StaticRouter location={url}>
        <AppRoutes />
      </StaticRouter>
    </PageMetaContext.Provider>,
  );
  return { html, meta };
}
