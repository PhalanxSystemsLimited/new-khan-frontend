import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router-dom";
import { BookingSearchWithQuery } from "./booking/BookingSearch";
import { BookShell } from "./booking/Shell";
import { DevNotice, DevPopup, Footer, Header, LangDialog, StickyBar, TopBar, WhatsappFloat } from "./components/Chrome";
import { ConsentScripts, CookieConsent } from "./components/CookieConsent";
import { dirOf, isLang, u } from "./lib/i18n";
import { useLang } from "./lib/useLang";
import { usePageMeta } from "./components/parts";
import { loadPart, PartBoundary } from "./lib/lazyPage";
import { Toaster } from "./components/Toast";
import About from "./pages/About";
import { Cargo, Charter } from "./pages/Enquiries";
import Fleet from "./pages/Fleet";
import Home from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import Policies, { Privacy, Terms } from "./pages/Policies";
import { BusToPage, RoutePage } from "./pages/RoutePages";
import Terminals from "./pages/Terminals";

/** Admin panel: a separate bundle, downloaded only when /admin is opened. */
const AdminApp = lazy(() => loadPart(() => import("./admin/AdminApp")));
/** Round Trip Report opened by a voucher QR code (/r/<token>): its own bundle and print styles. */
const ScanPage = lazy(() => loadPart(() => import("./report/ScanPage")));
const TicketCheck = lazy(() => loadPart(() => import("./booking/TicketCheck")));

/** The booking steps after the search box and the account pages: one bundle (booking/steps.js), on demand. */
const step = (name) => lazy(() => loadPart(() => import("./booking/steps")).then((m) => ({ default: m[name] })));
const ResultsClient = step("ResultsClient");
const SeatsClient = step("SeatsClient");
const BookingByParam = step("BookingByParam");
const PayClient = step("PayClient");
const GatewayClient = step("GatewayClient");
const ManageClient = step("ManageClient");
const MyBookings = step("MyBookings");
const Account = step("Account");
const AuthCallback = step("AuthCallback");

/** Downloads the booking steps quietly once the page has loaded and the browser is idle, so "Search" and the next
 *  steps open at once. A failure here is ignored: the step is loaded again when opened. */
function usePrefetchBookingSteps() {
  useEffect(() => {
    let idle;
    const run = () => import("./booking/steps").catch(() => {});
    const start = () => {
      idle = window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 4000 }) : window.setTimeout(run, 2000);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      window.removeEventListener("load", start);
      if (window.cancelIdleCallback && idle) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, []);
}

/** Shown for the moment a booking step or account page is still downloading. */
function StepLoading() {
  return <div className="min-h-[50vh]" aria-busy="true" />;
}

/** Sets <html lang/dir>, scrolls to the top (or the #hash) on navigation, and draws the site chrome. */
function Layout() {
  const { lang: param } = useParams();
  const { pathname, hash } = useLocation();
  const lang = useLang();
  usePrefetchBookingSteps();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dirOf(lang);
  }, [lang]);

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash]);

  if (!isLang(param)) return <Navigate to={`/en${pathname}`} replace />;

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-gold focus:p-3 focus:text-black">{u("skip", lang)}</a>
      <DevNotice lang={lang} />
      <TopBar lang={lang} />
      <Header lang={lang} />
      <main id="main" className="pk-main">
        <PartBoundary resetKey={pathname} lang={lang}>
          <Suspense fallback={<StepLoading />}>
            <Outlet />
          </Suspense>
        </PartBoundary>
      </main>
      <Footer lang={lang} />
      <StickyBar lang={lang} />
      <WhatsappFloat lang={lang} />
      <LangDialog lang={lang} />
      <DevPopup lang={lang} />
      {/* Cookie banner (only once a tracker is registered in lib/trackers.js) and the scripts the visitor allowed */}
      <CookieConsent lang={lang} />
      <ConsentScripts />
      <Toaster lang={lang} />
    </>
  );
}

/** /auth/callback -> /en/auth/callback, keeping "?..." and "#..." (the email link's result). */
function ToLang() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={`/en${pathname}${search}${hash}`} replace />;
}

/** One booking screen inside the common booking frame. */
function Book({ title, Screen }) {
  const lang = useLang();
  usePageMeta();
  return (
    <BookShell lang={lang} title={title}>
      {Screen === BookingSearchWithQuery ? (
        <div className="mt-6">
          <Screen lang={lang} />
        </div>
      ) : (
        <PartBoundary lang={lang}>
          <Suspense fallback={<StepLoading />}>
            <Screen lang={lang} />
          </Suspense>
        </PartBoundary>
      )}
    </BookShell>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

/** Every page of the site. Also drawn at build time (src/entry-server.jsx) to pre-render the public pages. */
export function AppRoutes() {
  return (
      <Routes>
        <Route path="/" element={<Navigate to="/en" replace />} />
        {/* Email links (confirm account, reset password) land here; keep what Supabase put after # and ?. */}
        <Route path="/auth/callback" element={<ToLang />} />
        <Route
          path="/admin/*"
          element={
            <PartBoundary>
              <Suspense fallback={<p className="p-6 text-mute">Loading admin…</p>}>
                <AdminApp />
              </Suspense>
            </PartBoundary>
          }
        />
        <Route
          path="/r/:token"
          element={
            <PartBoundary>
              <Suspense fallback={<p className="p-6 text-mute">Opening the report…</p>}>
                <ScanPage />
              </Suspense>
            </PartBoundary>
          }
        />
        {/* A ticket's QR code (see booking/TicketCheck.jsx). */}
        <Route
          path="/t/:token"
          element={
            <PartBoundary>
              <Suspense fallback={<p className="p-6 text-mute">Checking the ticket…</p>}>
                <TicketCheck />
              </Suspense>
            </PartBoundary>
          }
        />
        <Route path="/:lang" element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="about" element={<About />} />
          <Route path="fleet" element={<Fleet />} />
          <Route path="routes" element={<Fleet />} />
          <Route path="routes/to/:city" element={<BusToPage />} />
          <Route path="routes/:slug" element={<RoutePage />} />
          <Route path="terminals" element={<Terminals />} />
          <Route path="auth/callback" element={<AuthCallback />} />
          <Route path="account" element={<Account />} />
          <Route path="policies" element={<Policies />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="terms" element={<Terms />} />
          <Route path="cargo" element={<Cargo />} />
          <Route path="charter" element={<Charter />} />
          <Route path="book" element={<Book title="bookTitle" Screen={BookingSearchWithQuery} />} />
          <Route path="book/results" element={<Book title="resultsTitle" Screen={ResultsClient} />} />
          <Route path="book/seats" element={<Book title="seatsTitle" Screen={SeatsClient} />} />
          <Route path="book/reserved" element={<Book title="statusHELD" Screen={BookingByParam} />} />
          <Route path="book/pay" element={<Book title="payTitle" Screen={PayClient} />} />
          <Route path="book/gateway" element={<Book title="payTitle" Screen={GatewayClient} />} />
          <Route path="book/confirmed" element={<Book title="statusCONFIRMED" Screen={BookingByParam} />} />
          <Route path="book/booking" element={<Book title="bookingDetailsTitle" Screen={BookingByParam} />} />
          <Route path="book/manage" element={<Book title="manageTitle" Screen={ManageClient} />} />
          <Route path="book/my-bookings" element={<Book title="myBookingsTitle" Screen={MyBookings} />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
  );
}
