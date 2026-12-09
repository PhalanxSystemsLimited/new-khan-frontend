/**
 * Home screens for each role:
 *   CounterScreen  /admin/counter        counter officer: buses leaving their terminal from now on (quick sale,
 *                                        voucher, extra departure); folded: already left, and arriving here (Arrived)
 *   CargoScreen    /admin/cargo-desk     cargo staff: the same buses, each with Load cargo; Book a parcel; parcels
 *                                        arriving here (Arrivals & collection)
 *   TicketPrint    /admin/ticket/:id     printed ticket (80 / 58 mm) after a counter sale
 *   MyTrips        /admin/my-trips       driver / conductor: their own trips
 *   Board          /admin/board          manager: the whole day at a glance, refreshing every minute
 */
import { CnicInput, PhoneInput, phoneMessage } from "../../components/PatternFields";
import { CNIC_MESSAGES, cnicProblem, formatCnic } from "../../lib/cnic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { adminApi } from "../api";
import { act, Badge, Btn, ErrorNote, Filters, Input, Label, Modal, Page, pkDate, Section, Select, SkeletonBar, SkeletonCards, StatusBadge, Table, useConfirm, useLoad } from "../ui";
import { CargoLoadWindow } from "./CargoLists";
import ExtraDepartureForm from "./ExtraDepartureForm";
import { aisleIndex } from "../../booking/seatRules";
import { SteeringIcon } from "../../booking/SeatMap";
import { AddLoadWindow } from "./LoadSlips";
import { isAndroid, printMode, printTicketRawbt, setPrintMode } from "../escpos";

/**
 * Prints a sold ticket on the phone's Bluetooth printer (RawBT): the booking's full details (seats, payments, QR
 * link) are read, then handed to RawBT. A failure never touches the sale; the clerk presses Reprint.
 */
async function printOnBluetooth(bookingId) {
  try {
    printTicketRawbt(await adminApi.booking(bookingId));
    return true;
  } catch {
    await act(() => Promise.reject(new Error("The ticket could not be sent to the printer. Check the printer is on, then press Reprint.")));
    return false;
  }
}

const TZ = "Asia/Karachi";
const time = (v) => (v ? new Date(v).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase() : "–");
const dayName = (v) => new Date(v).toLocaleDateString("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const dayKey = (v) => new Date(v).toLocaleDateString("en-CA", { timeZone: TZ });
const money = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

/**
 * Reloads every `ms` while the page is open and its tab is showing. A hidden tab (another tab in front, the window
 * minimised) does not reload, so tabs left open at a terminal do not use up the server's request allowance; it
 * reloads at once when it is shown again.
 */
function useEvery(fn, ms) {
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) fn();
    }, ms);
    const onShow = () => {
      if (!document.hidden) fn();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [fn, ms]);
}

/* ------------------------------------------------------------------ destination pills */

/** A value kept for this browser tab (sessionStorage), so a refresh or a trip to the ticket page keeps it. */
function useTabState(key, initial) {
  const [v, setV] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback((x) => {
    setV(x);
    try {
      if (x) sessionStorage.setItem(key, x);
      else sessionStorage.removeItem(key);
    } catch {
      /* private window: kept for this page only */
    }
  }, [key]);
  return [v, set];
}

/** The day shown on the Counter / Cargo screen, kept for this tab (so printing a ticket for tomorrow comes back to
 *  tomorrow). On opening, a kept day that has gone by is replaced by today; an earlier day can still be chosen. */
function useScreenDate(key) {
  const [v, setV] = useState(() => {
    let s = null;
    try {
      s = sessionStorage.getItem(key);
    } catch {
      /* nothing kept */
    }
    return s && s >= pkDate() ? s : pkDate();
  });
  const set = useCallback((x) => {
    setV(x);
    try {
      sessionStorage.setItem(key, x);
    } catch {
      /* kept for this page only */
    }
  }, [key]);
  return [v, set];
}

/**
 * "All · Islamabad · DI Khan · Multan": shows only the buses going to one city. `citiesOf(bus)` lists the cities a
 * bus can take someone to from here, so a bus via Sargodha shows under Sargodha too. The chosen city stays chosen
 * even on a day with no bus to it (then the list says so).
 */
function DestinationPills({ buses, citiesOf, value, onChange, idPrefix }) {
  const counts = useMemo(() => {
    const m = new Map();
    for (const b of buses) for (const c of new Set(citiesOf(b))) m.set(c, (m.get(c) ?? 0) + 1);
    if (value && !m.has(value)) m.set(value, 0);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [buses, citiesOf, value]);
  if (!counts.length) return null;
  // Phone: smaller pills with a thin grey line; the chosen one near-black (max-sm: classes only).
  const pill = (key, label, n, on) => (
    <button key={key} type="button" data-pill aria-pressed={on} onClick={() => onChange(key === "" ? "" : key)}
      className={`shrink-0 rounded-full border-2 px-4 py-2 text-sm font-bold whitespace-nowrap max-sm:border max-sm:px-3.5 max-sm:text-xs max-sm:font-semibold ${on ? "border-black bg-black text-white max-sm:border-gray-900 max-sm:bg-gray-900" : "border-black bg-white text-black hover:bg-neutral-100 max-sm:border-gray-300 max-sm:text-gray-800 max-sm:active:bg-gray-100"}`}>
      {label} <span className={`${on ? "text-white/80 max-sm:text-gray-300" : "text-neutral-500"} max-sm:font-normal`}>({n})</span>
    </button>
  );
  return (
    <div role="group" aria-label="Going to" id={`${idPrefix}-pills`} data-ui="pills" className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 max-sm:mb-4 max-sm:py-0.5">
      {pill("", "All", buses.length, !value)}
      {counts.map(([c, n]) => pill(c, c, n, value === c))}
    </div>
  );
}

/* ------------------------------------------------------------------ counter officer */

/** The sale just made at this counter (this tab), for the "sold" bar: Reprint, and Undo for 15 seconds. */
const LAST_SALE_KEY = "nk-last-sale";
const UNDO_MS = 15_000;
function readLastSale() {
  try {
    const s = JSON.parse(sessionStorage.getItem(LAST_SALE_KEY) ?? "null");
    return s && Date.now() - s.soldAt < 10 * 60_000 ? s : null;
  } catch {
    return null;
  }
}
function saveLastSale(s) {
  try {
    if (s) sessionStorage.setItem(LAST_SALE_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(LAST_SALE_KEY);
  } catch {
    /* nothing kept: the bar is simply not shown */
  }
}

/** Green bar after a sale: what was sold, Reprint, and Undo while it is still allowed (15 seconds). */
function SoldBar({ onUndone }) {
  const [sale, setSale] = useState(readLastSale);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [ask, confirmNode] = useConfirm();
  useEffect(() => {
    if (!sale) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sale]);
  if (!sale) return null;
  const bluetooth = printMode() === "rawbt";
  const left = Math.max(0, Math.ceil((sale.soldAt + UNDO_MS - now) / 1000));
  const close = () => { saveLastSale(null); setSale(null); };
  const undo = async () => {
    if (!(await ask(`Undo the sale of ${sale.pnr}?`, `The ticket is cancelled and the seats are free again. Hand back Rs ${money(sale.total)} cash to the customer.`, { confirm: "Yes, undo the sale" }))) return;
    setBusy(true);
    const ok = await act(() => adminApi.undoSale(sale.id), "Sale undone", `Hand back Rs ${money(sale.total)} cash.`);
    setBusy(false);
    if (ok) { close(); onUndone(); }
  };
  return (
    <div role="status" className="mb-3 flex flex-col gap-2 rounded-2xl border-2 border-green-700 bg-green-50 p-3 text-green-950 sm:flex-row sm:items-center sm:justify-between max-sm:mb-4 max-sm:border max-sm:border-green-300 max-sm:p-4 max-sm:shadow-sm">
      <p className="text-base">
        <b>Ticket {sale.pnr} sold</b> · {sale.seats} seat{sale.seats === 1 ? "" : "s"} · <b>Rs {money(sale.total)}</b> cash
      </p>
      {bluetooth && <p className="text-xs text-green-900 sm:hidden">Nothing printed? Check the printer is on, then press Reprint.</p>}
      <div className="grid grid-cols-2 gap-2 sm:flex">
        {bluetooth ? (
          <Btn className="!min-h-11" onClick={() => printOnBluetooth(sale.id)}>Reprint</Btn>
        ) : (
          <Link className="btn btn-ghost !min-h-11 !px-4 !py-1 text-sm" to={`/admin/ticket/${sale.id}?print=1`}>Reprint</Link>
        )}
        {left > 0 ? (
          <Btn className="!min-h-11 border-red-700 text-red-800" disabled={busy} onClick={undo}>Undo ({left}s)</Btn>
        ) : (
          <Btn className="!min-h-11" onClick={close}>Close</Btn>
        )}
      </div>
      {confirmNode}
    </div>
  );
}

export function CounterScreen({ me }) {
  const navigate = useNavigate();
  const [destCity, setDestCity] = useTabState("nk-counter-dest", "");
  const [date, setDate] = useScreenDate("nk-counter-date");
  const locs = useLoad(() => (me.role === "agent" ? Promise.resolve(null) : adminApi.locations()), [me.role]);
  const [terminalId, setTerminalId] = useState(me.terminalId ?? "");
  const deps = useLoad(
    () => (me.role === "agent" || terminalId ? adminApi.counterDepartures(date, me.role === "agent" ? undefined : terminalId) : Promise.resolve(null)),
    [date, terminalId],
  );
  useEvery(deps.reload, 60_000);
  const [selling, setSelling] = useState(null);
  const [ask, confirmNode] = useConfirm();
  const [addingExtra, setAddingExtra] = useState(false);
  const [addingLoad, setAddingLoad] = useState(false); // extra luggage on a ticket (LD slip)
  const d = deps.data;

  const arrived = async (t) => {
    // It cannot be undone: the trip is closed, its bookings become completed and its round trip report may be made.
    if (!(await ask(`Mark the ${t.routeName} bus as arrived?`, `Bus ${t.busNo ?? ""} has reached ${d?.terminal?.city ?? "this terminal"}. This closes the trip and cannot be undone.`, { danger: false, confirm: "Yes, it has arrived" }))) return;
    let res;
    const ok = await act(async () => { res = await adminApi.tripStatus(t.tripId, { status: "arrived" }); }, "Bus arrived");
    if (ok && res?.autoReport?.roundTripId) act(async () => {}, `Round trip report ${res.autoReport.roundTripId} created`, "An admin completes it.");
    if (ok) deps.reload();
  };

  // The server sorts each bus into a section by its own clock. Main list: only buses still to come ("upcoming").
  // Folded below: "late" (its time here has passed, no voucher here yet: Generate voucher only, no selling),
  // "left" and "arriving". "passing" (drop-off only) is not shown. A day gone by shows everything, for reference.
  const past = d ? d.date < d.today : false;
  const all = d?.departures ?? [];
  const mainAll = all.filter((t) => t.section === "upcoming" || (past && (t.section === "late" || t.section === "left")));
  const lateAll = past ? [] : all.filter((t) => t.section === "late");
  const leftAll = past ? [] : all.filter((t) => t.section === "left");
  // Destination pills: the cities a ticket can be sold to on that bus from here (counted on the buses still to come).
  const citiesOf = useCallback((t) => (t.destinations ?? []).map((x) => x.city), []);
  const going = (t) => !destCity || citiesOf(t).includes(destCity);
  const main = mainAll.filter(going);
  const late = lateAll.filter(going);
  const left = leftAll.filter(going);
  const arriving = all.filter((t) => t.section === "arriving");
  const card = (t) => (
    <DepartureCard key={`${t.tripId}-${t.stopId}`} t={t} date={d.date} onSell={setSelling} onArrived={arrived} canSetFares={["admin", "super_admin"].includes(me.role)} />
  );
  const [soldKey, setSoldKey] = useState(0); // re-reads the "sold" bar after an Undo

  return (
    // nk-m: the phone look (index.css); wider screens are unchanged.
    <div className="nk-m">
    <Page
      title={d ? `Counter · ${d.terminal.city}` : "Counter"}
      intro="Buses leaving your terminal. Choose a city to see only its buses. Sell tickets until the voucher is generated, then print the voucher for the conductor."
      actions={
        // Phone: the two buttons side by side, each half the width.
        <div className="flex flex-wrap items-center gap-2 max-sm:grid max-sm:w-[calc(100vw-2rem)] max-sm:grid-cols-2 max-sm:gap-3">
          <Btn onClick={() => setAddingLoad(true)}>+ Add load</Btn>
          {(me.role === "agent" || terminalId) && <Btn onClick={() => setAddingExtra(true)}>+ Extra departure</Btn>}
        </div>
      }
    >
      <SoldBar key={soldKey} onUndone={() => { setSoldKey((k) => k + 1); deps.reload(); }} />
      <Filters className="max-sm:gap-2">
        {me.role !== "agent" && (
          <div className="max-sm:w-full">
            <Label htmlFor="ct-t">Terminal</Label>
            <Select id="ct-t" value={terminalId} onChange={(e) => setTerminalId(e.target.value)}
              options={[{ value: "", label: "— choose —" }, ...(locs.data?.terminals ?? []).filter((t) => t.isActive && !t.isStopOnly).map((t) => ({ value: t.id, label: `${t.cityName} · ${t.name}` }))]} />
          </div>
        )}
        <div className="max-sm:min-w-[7.5rem] max-sm:flex-1">
          <Label htmlFor="ct-d">Date</Label>
          <Input id="ct-d" type="date" value={date} onChange={(e) => setDate(e.target.value || pkDate())} />
        </div>
        <Btn className="max-sm:shrink-0 max-sm:px-2.5 max-sm:text-xs" onClick={() => setDate(pkDate())}>Today</Btn>
        <Btn className="max-sm:shrink-0 max-sm:px-2.5 max-sm:text-xs" onClick={() => setDate(pkDate(1))}>Tomorrow</Btn>
        <Btn className="max-sm:shrink-0 max-sm:px-2.5 max-sm:text-xs" onClick={deps.reload}>Refresh</Btn>
      </Filters>
      <ErrorNote err={deps.err} onRetry={deps.reload} />
      {me.role !== "agent" && !terminalId && <p className="text-sm text-mute">Choose a terminal.</p>}
      {past && (
        <p className="mb-3 rounded-xl border-2 border-neutral-400 bg-neutral-100 p-3 text-sm text-neutral-800 max-sm:border max-sm:border-gray-200">
          This day has passed: shown for reference. Tickets can no longer be sold on these buses.
        </p>
      )}
      {d && <DestinationPills buses={mainAll} citiesOf={citiesOf} value={destCity} onChange={setDestCity} idPrefix="ct" />}
      {d && main.length === 0 && (
        <p className="rounded-xl border border-dashed border-neutral-400 p-4 text-sm text-mute max-sm:rounded-2xl max-sm:border-gray-300 max-sm:bg-white">
          {destCity && mainAll.length > 0 ? (
            <>No bus to {destCity} {d.date === d.today ? "for the rest of today" : "on this day"}.{" "}<button type="button" className="font-bold underline" onClick={() => setDestCity("")}>Show all buses</button></>
          ) : d.date === d.today
            ? <>No more departures from {d.terminal.city} today.{" "}<button type="button" className="font-bold underline" onClick={() => setDate(pkDate(1))}>See tomorrow</button></>
            : `No departures from ${d.terminal.city} on this day.`}
        </p>
      )}
      {!d && deps.loading && (me.role === "agent" || terminalId) && <SkeletonCards count={3} className="grid gap-3" />}
      <div className="grid gap-3 max-sm:gap-3.5">{main.map(card)}</div>
      {late.length > 0 && (
        <details data-ui="late" className="mt-4 rounded-2xl border-2 border-neutral-300 bg-white p-3 max-sm:mt-5 max-sm:border max-sm:border-gray-200 max-sm:p-4 max-sm:shadow-sm">
          <summary className="cursor-pointer font-bold">Late · voucher not generated yet ({late.length})</summary>
          <p className="mt-1 text-sm text-mute">
            Their departure time from {d.terminal.city} has passed, so they are no longer on sale. Generate the voucher for each one that has left. If a bus is late and still here, report the delay on Trips & boarding: it comes back on sale until its new time.
          </p>
          <div className="mt-3 grid gap-3">{late.map(card)}</div>
        </details>
      )}
      {left.length > 0 && (
        <details className="mt-4 rounded-2xl border-2 border-neutral-300 bg-white p-3 max-sm:mt-5 max-sm:border max-sm:border-gray-200 max-sm:p-4 max-sm:shadow-sm">
          <summary className="cursor-pointer font-bold">Already left today ({left.length})</summary>
          <p className="mt-1 text-sm text-mute">Voucher generated and the time has passed. Open one to reprint the voucher or the passenger list.</p>
          <div className="mt-3 grid gap-3">{left.map(card)}</div>
        </details>
      )}
      {arriving.length > 0 && (
        <details className="mt-4 rounded-2xl border-2 border-neutral-300 bg-white p-3 max-sm:mt-5 max-sm:border max-sm:border-gray-200 max-sm:p-4 max-sm:shadow-sm" open={arriving.some((t) => t.status === "departed" && new Date(t.hereAt) <= new Date(d.now))}>
          <summary className="cursor-pointer font-bold">
            Arriving here ({arriving.length}){arriving.some((t) => t.status === "departed") ? ` · ${arriving.filter((t) => t.status === "departed").length} on the way` : ""}
          </summary>
          <p className="mt-1 text-sm text-mute">Buses that end at {d.terminal.city}. Press Arrived when one comes in: that also makes its round trip report.</p>
          <div className="mt-3 grid gap-3">{arriving.map(card)}</div>
        </details>
      )}
      {selling && (
        <QuickSale
          trip={selling}
          startCity={destCity}
          onClose={() => setSelling(null)}
          // Sold: the seat map stays open with the ticket preview on top (Print, Undo). The counter list and its
          // "sold" bar (Reprint, Undo) are brought up to date behind it.
          onSold={() => {
            setSoldKey((k) => k + 1);
            deps.reload();
          }}
        />
      )}
      {addingLoad && <AddLoadWindow onClose={() => setAddingLoad(false)} />}
      {addingExtra && <ExtraDepartureForm terminalId={me.role === "agent" ? undefined : terminalId} onClose={() => setAddingExtra(false)} onCreated={deps.reload} />}
      {confirmNode}
    </Page>
    </div>
  );
}

/** One bus on the counter screen. */
function DepartureCard({ t, date, onSell, onArrived, canSetFares }) {
  const late = t.section === "late";
  // Stops this bus cannot be sold to from here: no fare of its class. Said on the card, so a missing fare is not
  // just a missing Sell button. Only while it could still be on sale here.
  const noFare = !t.voucher && !late && !t.endsHere && ["scheduled", "delayed", "boarding", "departed"].includes(t.status) ? t.noFareTo ?? [] : [];
  return (
    <div data-ui="card" className={`rounded-2xl border-2 bg-white p-4 max-sm:border max-sm:shadow-sm ${late && t.canSell ? "border-red-600 max-sm:border-red-300" : t.canSell ? "border-black max-sm:border-gray-200" : "border-neutral-300 max-sm:border-gray-200"}`}>
      {/* Phone: time and seats on one row, then the bus, its labels and full-width buttons. Wider screens: buttons
          and seats on the right. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl font-extrabold max-sm:text-xl max-sm:font-bold max-sm:tracking-tight">
              {time(t.hereAt)} {t.delayMinutes > 0 && <Badge tone="amber">+{t.delayMinutes} min</Badge>}
              {dayKey(t.hereAt) !== date && <span className="ms-1 text-sm font-semibold text-mute">{dayName(t.hereAt)}</span>}
            </p>
            {t.boardsHere && (
              <p className="shrink-0 text-sm text-gray-600 sm:hidden">
                <span className="text-lg font-bold text-gray-900">{t.seatsLeft}</span> / {t.seats} seats left
              </p>
            )}
          </div>
          <p className="font-bold max-sm:mt-1 max-sm:text-sm max-sm:font-semibold">{t.routeName}</p>
          <p className="text-sm text-mute max-sm:mt-0.5 max-sm:text-xs max-sm:leading-relaxed max-sm:text-gray-600">
            {t.busConfirmed === false ? (
              <><b className="text-amber-800">Bus to confirm</b> (planned {t.busNo})</>
            ) : (
              <>Bus {t.busNo}{t.fleetNo ? ` (${t.fleetNo})` : ""}</>
            )}
            {" "}· driver {t.driverName ?? "–"} · conductor {t.conductorName ?? <span className="font-bold text-red-700 max-sm:font-semibold max-sm:text-red-600">not assigned</span>}
          </p>
          <div className="mt-2 flex flex-wrap gap-1 max-sm:mt-3 max-sm:gap-1.5">
            <StatusBadge s={t.status} />
            {/* A late bus is in the folded "Late" section: a quiet label, no red, not on sale. */}
            {late && <Badge tone="grey">time passed · not on sale</Badge>}
            {t.lastLeft && <Badge tone="blue">on route · left {t.lastLeft} {time(t.lastLeftAt)}</Badge>}
            {t.voucher ? <Badge tone="green">voucher {t.voucher.voucherNo} · booking closed</Badge> : t.canSell ? <Badge tone="amber">booking open here</Badge> : null}
            {t.endsHere && <Badge>ends here</Badge>}
          </div>
          {noFare.length > 0 && (
            <p role="status" className="mt-2 max-w-xl rounded-lg border border-amber-500 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
              ⚠ {t.boardsHere
                ? <>No {t.busClass} fare to {noFare.join(", ")}: {noFare.length === 1 ? "that stop" : "those stops"} can't be sold on this bus.</>
                : <>Can't sell: this bus is {t.busClass} and there is no {t.busClass} fare from here on this route.</>}
              {" "}
              {canSetFares ? <Link to="/admin/fares" className="underline">Set it on Fares</Link> : "Ask an admin to set it on the Fares page."}
            </p>
          )}
        </div>
        <div className="sm:text-end">
          {t.boardsHere && <p className="text-3xl font-extrabold max-sm:hidden">{t.seatsLeft}<span className="text-base font-semibold text-mute"> / {t.seats} seats left</span></p>}
          <div className="mt-2 grid gap-2 sm:flex sm:flex-wrap sm:justify-end max-sm:mt-0">
            {t.canSell && <Btn kind="primary" className="max-sm:min-h-12 max-sm:text-base" disabled={t.seatsLeft === 0} onClick={() => onSell(t)}>Sell ticket</Btn>}
            {t.busConfirmed === false && t.startsHere && ["scheduled", "delayed", "boarding"].includes(t.status) && (
              <Link className="btn btn-ghost !min-h-11 !px-4 !py-1 text-sm" to={`/admin/trips?date=${dayKey(t.hereAt)}`}>Confirm bus & crew</Link>
            )}
            {t.boardsHere && <Link className="btn btn-ghost !min-h-11 !px-4 !py-1 text-sm" to={`/admin/trip-vouchers/${t.tripId}`}>{t.voucher ? "Voucher & passengers" : "Generate voucher"}</Link>}
            {t.endsHere && t.status === "departed" && <Btn kind="ok" className="max-sm:min-h-12" onClick={() => onArrived(t)}>Arrived</Btn>}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ cargo staff */

/**
 * The cargo staff's screen: the buses leaving their terminal (the same list as the counter), each with Load cargo
 * until that terminal's voucher is generated (then the list is closed: View cargo list). Book a parcel, and the
 * parcels coming here / waiting for collection (Arrivals & collection). Managers and admins choose the terminal.
 */
export function CargoScreen({ me }) {
  const own = me.role === "cargo";
  const [date, setDate] = useScreenDate("nk-cargo-date");
  const locs = useLoad(() => (own ? Promise.resolve(null) : adminApi.locations()), [own]);
  const [terminalId, setTerminalId] = useState(me.terminalId ?? "");
  const deps = useLoad(
    () => (own || terminalId ? adminApi.counterDepartures(date, own ? undefined : terminalId) : Promise.resolve(null)),
    [date, terminalId],
  );
  useEvery(deps.reload, 60_000);
  const [loading, setLoading] = useState(null); // the bus whose cargo is open
  const d = deps.data;
  const past = d ? d.date < d.today : false;
  // Only buses that can take cargo from here (a boarding point that is not the bus's last stop).
  const all = (d?.departures ?? []).filter((t) => t.cargo);
  // As on the counter: main list = buses still to come; late ones (time passed, no voucher here yet: loading is
  // closed, the list can be viewed) are folded below. A day gone by shows everything, for reference.
  const mainAll = all.filter((t) => t.section === "upcoming" || (past && (t.section === "late" || t.section === "left")));
  const lateAll = past ? [] : all.filter((t) => t.section === "late");
  const leftAll = past ? [] : all.filter((t) => t.section === "left");
  // Destination pills: every city the bus drops at after here (parcels need no fare).
  const [destCity, setDestCity] = useTabState("nk-cargo-dest", "");
  const citiesOf = useCallback((t) => t.goesTo ?? (t.destinations ?? []).map((x) => x.city), []);
  const going = (t) => !destCity || citiesOf(t).includes(destCity);
  const main = mainAll.filter(going);
  const late = lateAll.filter(going);
  const left = leftAll.filter(going);
  const card = (t) => <CargoCard key={`${t.tripId}-${t.stopId}`} t={t} date={d.date} onOpen={setLoading} />;

  return (
    // nk-m: the phone look (index.css); wider screens are unchanged.
    <div className="nk-m">
    <Page
      title={d ? `Cargo · ${d.terminal.city}` : "Cargo"}
      intro="Buses leaving your terminal, from now on. Load parcels onto a bus until its voucher is generated here; then its cargo list is closed and printed for the conductor."
      actions={
        // Phone: the two buttons side by side, each half the width.
        <div className="flex flex-wrap items-center gap-2 max-sm:grid max-sm:w-[calc(100vw-2rem)] max-sm:grid-cols-2 max-sm:gap-3">
          <Link to="/admin/cargo-arrivals" className="btn btn-ghost !min-h-10 !px-4 !py-1 text-sm">Arrivals & collection</Link>
          <Link to="/admin/book-parcel" className="btn btn-gold !min-h-10 !px-4 !py-1 text-sm">Book a parcel</Link>
        </div>
      }
    >
      <Filters className="max-sm:gap-2">
        {!own && (
          <div className="max-sm:w-full">
            <Label htmlFor="cg-t">Terminal</Label>
            <Select id="cg-t" value={terminalId} onChange={(e) => setTerminalId(e.target.value)}
              options={[{ value: "", label: "— choose —" }, ...(locs.data?.terminals ?? []).filter((t) => t.isActive && !t.isStopOnly).map((t) => ({ value: t.id, label: `${t.cityName} · ${t.name}` }))]} />
          </div>
        )}
        <div className="max-sm:min-w-[7.5rem] max-sm:flex-1">
          <Label htmlFor="cg-d">Date</Label>
          <Input id="cg-d" type="date" value={date} onChange={(e) => setDate(e.target.value || pkDate())} />
        </div>
        <Btn className="max-sm:shrink-0 max-sm:px-2.5 max-sm:text-xs" onClick={() => setDate(pkDate())}>Today</Btn>
        <Btn className="max-sm:shrink-0 max-sm:px-2.5 max-sm:text-xs" onClick={() => setDate(pkDate(1))}>Tomorrow</Btn>
        <Btn className="max-sm:shrink-0 max-sm:px-2.5 max-sm:text-xs" onClick={deps.reload}>Refresh</Btn>
      </Filters>
      <ErrorNote err={deps.err} onRetry={deps.reload} />
      {!own && !terminalId && <p className="text-sm text-mute">Choose a terminal.</p>}
      {(d?.cargoArrivals?.waiting > 0 || d?.cargoArrivals?.onTheWay > 0) && (
        <p className="mb-3 rounded-xl border-2 border-sky-600 bg-sky-50 p-3 text-sm text-sky-900 max-sm:mb-4 max-sm:rounded-2xl max-sm:border max-sm:border-sky-200 max-sm:p-4">
          Cargo for {d.terminal.city}: <b>{d.cargoArrivals.onTheWay}</b> on the way, <b>{d.cargoArrivals.waiting}</b> waiting for collection
          {d.cargoArrivals.overdue > 0 ? <> (<b className="text-red-700">{d.cargoArrivals.overdue} overdue</b>)</> : null}.{" "}
          <Link to="/admin/cargo-arrivals" className="font-bold underline">Arrivals & collection</Link>
        </p>
      )}
      {d?.cargoWaiting > 0 && (
        <p className="mb-3 rounded-xl border-2 border-amber-500 bg-amber-50 p-3 text-sm text-amber-900 max-sm:mb-4 max-sm:rounded-2xl max-sm:border max-sm:border-amber-200 max-sm:p-4">
          <b>{d.cargoWaiting} parcel{d.cargoWaiting === 1 ? "" : "s"}</b> booked at {d.terminal.city} {d.cargoWaiting === 1 ? "is" : "are"} waiting for a bus. Use <b>Load cargo</b> on the bus going there.
        </p>
      )}
      {past && (
        <p className="mb-3 rounded-xl border-2 border-neutral-400 bg-neutral-100 p-3 text-sm text-neutral-800 max-sm:border max-sm:border-gray-200">
          This day has passed: shown for reference. Cargo can no longer be loaded on these buses.
        </p>
      )}
      {d && <DestinationPills buses={mainAll} citiesOf={citiesOf} value={destCity} onChange={setDestCity} idPrefix="cg" />}
      {d && main.length === 0 && (
        <p className="rounded-xl border border-dashed border-neutral-400 p-4 text-sm text-mute max-sm:rounded-2xl max-sm:border-gray-300 max-sm:bg-white">
          {destCity && mainAll.length > 0
            ? <>No bus taking cargo to {destCity} {d.date === d.today ? "for the rest of today" : "on this day"}.{" "}<button type="button" className="font-bold underline" onClick={() => setDestCity("")}>Show all buses</button></>
            : d.date === d.today
            ? <>No more buses taking cargo from {d.terminal.city} today.{" "}<button type="button" className="font-bold underline" onClick={() => setDate(pkDate(1))}>See tomorrow</button></>
            : `No buses taking cargo from ${d.terminal.city} on this day.`}
        </p>
      )}
      {!d && deps.loading && (own || terminalId) && <SkeletonCards count={3} className="grid gap-3" />}
      <div className="grid gap-3 max-sm:gap-3.5">{main.map(card)}</div>
      {late.length > 0 && (
        <details data-ui="late" className="mt-4 rounded-2xl border-2 border-neutral-300 bg-white p-3 max-sm:mt-5 max-sm:border max-sm:border-gray-200 max-sm:p-4 max-sm:shadow-sm">
          <summary className="cursor-pointer font-bold">Late · voucher not generated yet ({late.length})</summary>
          <p className="mt-1 text-sm text-mute">
            Their departure time from {d.terminal.city} has passed, so loading is closed. The counter generates the voucher. If a bus is late and still here, the delay is reported on Trips & boarding: loading opens again until its new time.
          </p>
          <div className="mt-3 grid gap-3">{late.map(card)}</div>
        </details>
      )}
      {left.length > 0 && (
        <details className="mt-4 rounded-2xl border-2 border-neutral-300 bg-white p-3 max-sm:mt-5 max-sm:border max-sm:border-gray-200 max-sm:p-4 max-sm:shadow-sm">
          <summary className="cursor-pointer font-bold">Already left today ({left.length})</summary>
          <p className="mt-1 text-sm text-mute">Voucher generated and the time has passed: their cargo lists are closed. Open one to see or print it.</p>
          <div className="mt-3 grid gap-3">{left.map(card)}</div>
        </details>
      )}
      {loading && <CargoLoadWindow tripId={loading.tripId} stopId={loading.stopId} onClose={() => { setLoading(null); deps.reload(); }} />}
    </Page>
    </div>
  );
}

/** One bus on the cargo screen. */
function CargoCard({ t, date, onOpen }) {
  const late = t.section === "late";
  const closed = t.cargo.status === "closed";
  const n = t.cargo.parcelCount;
  return (
    <div data-ui="card" className={`rounded-2xl border-2 bg-white p-4 max-sm:border max-sm:shadow-sm ${closed || late ? "border-neutral-300 max-sm:border-gray-200" : "border-black max-sm:border-gray-200"}`}>
      {/* Phone: time and parcel count on one row, then the bus, its labels and full-width buttons. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl font-extrabold max-sm:text-xl max-sm:font-bold max-sm:tracking-tight">
              {time(t.hereAt)} {t.delayMinutes > 0 && <Badge tone="amber">+{t.delayMinutes} min</Badge>}
              {dayKey(t.hereAt) !== date && <span className="ms-1 text-sm font-semibold text-mute">{dayName(t.hereAt)}</span>}
            </p>
            <p className="shrink-0 text-sm text-gray-600 sm:hidden">
              <span className="text-lg font-bold text-gray-900">{n}</span> parcel{n === 1 ? "" : "s"} on the bus
            </p>
          </div>
          <p className="font-bold max-sm:mt-1 max-sm:text-sm max-sm:font-semibold">{t.routeName}</p>
          <p className="text-sm text-mute max-sm:mt-0.5 max-sm:text-xs max-sm:leading-relaxed max-sm:text-gray-600">
            {t.busConfirmed === false ? <><b className="text-amber-800">Bus to confirm</b> (planned {t.busNo})</> : <>Bus {t.busNo}{t.fleetNo ? ` (${t.fleetNo})` : ""}</>}
            {" "}· conductor {t.conductorName ?? "–"}
          </p>
          <div className="mt-2 flex flex-wrap gap-1 max-sm:mt-3 max-sm:gap-1.5">
            <StatusBadge s={t.status} />
            {closed ? (
              <Badge tone="green">voucher generated · cargo list closed</Badge>
            ) : late ? (
              <Badge tone="grey">time passed · loading closed</Badge>
            ) : (
              <Badge tone="amber">loading open</Badge>
            )}
          </div>
        </div>
        <div className="sm:text-end">
          <p className="text-3xl font-extrabold max-sm:hidden">{n}<span className="text-base font-semibold text-mute"> parcel{n === 1 ? "" : "s"} on the bus</span></p>
          <div className="mt-2 grid gap-2 sm:flex sm:flex-wrap sm:justify-end max-sm:mt-0">
            {closed ? (
              <>
                <Btn onClick={() => onOpen(t)}>View cargo list{t.cargo.listNo ? ` ${t.cargo.listNo}` : ""}</Btn>
                {t.cargo.listId && <a className="btn btn-gold !min-h-10 !px-4 !py-1 text-sm" href={`/admin/cargo-list/${t.cargo.listId}`} target="_blank" rel="noreferrer">Print list</a>}
              </>
            ) : late ? (
              // Loading is closed at the departure time: the list (if any) can still be looked at.
              <Btn onClick={() => onOpen(t)}>View cargo list{n > 0 ? ` (${n})` : ""}</Btn>
            ) : (
              <Btn kind="primary" onClick={() => onOpen(t)}>{n > 0 ? `Load cargo (${n})` : "Load cargo"}</Btn>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Quick counter sale: choose seats and destination, type the passengers, take the cash, print. */
function QuickSale({ trip, startCity, onClose, onSold }) {
  const seats = useLoad(() => adminApi.tripSeats(trip.tripId), [trip.tripId], { fresh: true }); // seats for sale: never older data
  const [picked, setPicked] = useState([]); // seat ids in click order
  // The city chosen with the pills on the counter, else the bus's last stop.
  const [dest, setDest] = useState((trip.destinations.find((x) => x.city === startCity) ?? trip.destinations.at(-1))?.stopId ?? "");
  const [contact, setContact] = useState({ name: "", phone: "", cnic: "" });
  const [triedSale, setTriedSale] = useState(false); // Sell pressed: show the mobile number's message
  const [pax, setPax] = useState({}); // seatId -> { name, gender, phone }
  // Unticked: every seat carries the customer's name and number. Ticked: a seat may have its own (blank = the customer's).
  const [each, setEach] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null); // the sale just made: { id, pnr, total, soldAt }, shown in TicketPreview
  const fare = trip.destinations.find((x) => String(x.stopId) === String(dest))?.fare ?? 0;
  const [gone, setGone] = useState(""); // "Seat 12 was just sold…" after a refresh unpicked it

  // Keeps the seats current while the window is open: every 30 seconds and when staff come back to the tab, quietly
  // (a failed refresh keeps the map as it is). Not while a sale is being saved.
  const busyRef = useRef(false);
  busyRef.current = busy;
  const lastRefresh = useRef(Date.now());
  const refreshSeats = useCallback(async () => {
    if (busyRef.current || document.visibilityState === "hidden") return;
    if (Date.now() - lastRefresh.current < 5_000) return; // "tab visible" and "window focus" often come together
    lastRefresh.current = Date.now();
    let d;
    try {
      d = await adminApi.tripSeats(trip.tripId);
    } catch {
      return;
    }
    if (!busyRef.current) seats.setData(d);
  }, [trip.tripId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) refreshSeats(); // a hidden tab waits; it refreshes when shown (onBack)
    }, 30_000);
    const onBack = () => {
      if (document.visibilityState === "visible") refreshSeats();
    };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    };
  }, [refreshSeats]);
  // A picked seat that is no longer free (sold by someone else meanwhile) is unpicked, with a note.
  useEffect(() => {
    const list = seats.data;
    if (!list || !picked.length) return;
    const lost = picked.filter((id) => list.find((s) => s.seatId === id)?.status !== "available");
    if (!lost.length) return;
    setPicked((p) => p.filter((id) => !lost.includes(id)));
    const names = lost.map((id) => list.find((s) => s.seatId === id)?.seatNumber ?? id).join(", ");
    setGone(`Seat${lost.length === 1 ? "" : "s"} ${names} ${lost.length === 1 ? "was" : "were"} just sold by someone else. Please choose another seat.`);
  }, [seats.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const grid = useMemo(() => {
    const list = seats.data ?? [];
    const rows = [...new Set(list.map((s) => s.rowNo))].sort((a, b) => a - b);
    const maxCol = Math.max(0, ...list.map((s) => s.colNo));
    // The same aisle rule as the website seat map (an empty column on the fleet layouts: nothing extra to draw).
    const a = aisleIndex(list.map((s) => ({ row: s.rowNo, col: s.colNo - 1, deck: s.deck })));
    return { list, rows, maxCol, aisle: a >= 0 ? a + 1 : 0 };
  }, [seats.data]);

  const toggle = (s) => {
    if (s.status !== "available") return;
    setGone("");
    setPicked((p) => (p.includes(s.seatId) ? p.filter((x) => x !== s.seatId) : [...p, s.seatId]));
    setPax((p) => ({ ...p, [s.seatId]: p[s.seatId] ?? { name: "", gender: "male" } }));
  };

  const seatOf = (id) => grid.list.find((s) => s.seatId === id);

  /** Ready for the next customer: seats, names, numbers and CNIC cleared; the destination stays. */
  const clearForm = () => {
    setPicked([]);
    setPax({});
    setContact({ name: "", phone: "", cnic: "" });
    setEach(false);
    setTriedSale(false);
    setGone("");
  };

  async function sell(e) {
    e.preventDefault();
    if (!picked.length) return act(() => Promise.reject(new Error("Choose at least one seat.")));
    // One CNIC per sale (the customer's; a family needs one). Checked again by the server.
    setTriedSale(true);
    const phoneIssue = phoneMessage(contact.phone, { required: true });
    if (phoneIssue) return act(() => Promise.reject(new Error(`Mobile number: ${phoneIssue}`)));
    const cnicIssue = cnicProblem(contact.cnic);
    if (cnicIssue) return act(() => Promise.reject(new Error(`Customer's CNIC: ${CNIC_MESSAGES[cnicIssue].en}`)));
    if (each)
      for (const id of picked) {
        const issue = phoneMessage(pax[id]?.phone ?? "");
        if (issue) return act(() => Promise.reject(new Error(`Seat ${seatOf(id)?.seatNumber}, mobile number: ${issue}`)));
      }
    const own = (id, f) => (each ? (pax[id]?.[f] ?? "").trim() : "");
    setBusy(true);
    let booking;
    const ok = await act(async () => {
      booking = await adminApi.createCounterBooking({
        tripId: trip.tripId,
        boardingStopId: trip.stopId,
        droppingStopId: Number(dest),
        contact: { name: contact.name.trim(), phone: contact.phone.trim() },
        holderCnic: formatCnic(contact.cnic),
        channel: "counter",
        passengers: picked.map((id) => ({ seatId: id, name: own(id, "name") || contact.name.trim(), gender: pax[id]?.gender ?? "male", phone: own(id, "phone") || contact.phone.trim() })),
      });
      try {
        await adminApi.cashPayment(booking.id, booking.totalAmount);
      } catch (err) {
        // The cash was not recorded: cancel the hold so the seats free up again.
        await adminApi.cancelBooking(booking.id, "Counter sale not completed").catch(() => {});
        throw err;
      }
    }, "Ticket sold");
    setBusy(false);
    busyRef.current = false; // the refreshes below must run now, not wait for the next render
    if (ok) {
      // Sold. The ticket preview opens over the seat map (Print, Undo, Close); the form is cleared for the next
      // customer (the destination stays) and the map shows the seats just sold as taken. The counter also gets
      // the "sold" bar (Reprint, Undo for 15 seconds).
      const sale = { id: booking.id, pnr: booking.pnr, seats: picked.length, total: Number(booking.totalAmount), soldAt: Date.now() };
      saveLastSale(sale);
      setPreview(sale);
      clearForm();
      onSold(booking);
      lastRefresh.current = 0;
      refreshSeats();
    } else {
      // Not sold (often: a seat was just taken): show the seats as they are now.
      lastRefresh.current = 0;
      refreshSeats();
    }
  }

  const goingTo = (id) => (
    <div>
      <Label htmlFor={id}>Going to *</Label>
      <Select id={id} required value={dest} onChange={(e) => setDest(e.target.value)} options={trip.destinations.map((x) => ({ value: x.stopId, label: `${x.city} · Rs ${money(x.fare)} per seat` }))} />
    </div>
  );
  const fieldCls = "w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm text-black";
  const heading = (t) => <h3 className="text-xs font-bold uppercase tracking-widest text-neutral-500">{t}</h3>;
  const chip = (cls, label) => (
    <span className="inline-flex items-center gap-1.5"><span aria-hidden className={`inline-block h-3.5 w-3.5 rounded border-2 ${cls}`} />{label}</span>
  );
  return (
    <Modal title={`Sell ticket · ${time(trip.hereAt)} ${trip.routeName}`} onClose={onClose} size="xl" fullOnPhone>
      <form onSubmit={sell} className="grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
        {/* Phone and tablet: where to first, then the seats. (Wide screens: next to the customer, below.) */}
        <div className="lg:hidden">{goingTo("qs-to-top")}</div>
        {/* Seat map: only as wide as the seats. */}
        <div className="lg:border-e lg:border-neutral-200 lg:pe-6">
          <div className="flex items-baseline justify-between gap-3">
            {heading("Choose seats")}
            {picked.length > 0 && <span className="text-xs font-semibold text-neutral-600">{picked.length} selected</span>}
          </div>
          <ErrorNote err={seats.err} onRetry={seats.reload} />
          {gone && <p role="alert" className="mx-auto mt-2 max-w-xs rounded-xl border-2 border-amber-500 bg-amber-50 p-2 text-sm text-amber-900">{gone}</p>}
          <div data-ui="seatmap" className="mx-auto mt-3 w-fit rounded-2xl border border-neutral-200 bg-neutral-50 p-3">
            <p className="mb-2 text-center text-[10px] font-bold tracking-widest text-neutral-500">▲ FRONT</p>
            <div className="grid gap-1.5">
              {grid.rows.map((r) => (
                <div key={r} className="flex gap-1.5">
                  {Array.from({ length: grid.maxCol }, (_, i) => i + 1).map((c) => {
                    const s = grid.list.find((x) => x.rowNo === r && x.colNo === c);
                    const gap = grid.aisle && c === grid.aisle + 1 ? <span key={`g${c}`} className="w-3" aria-hidden /> : null;
                    if (!s) return [gap, <span key={c} className="h-11 w-11" aria-hidden />];
                    if (s.kind === "driver")
                      return [gap, <span key={c} role="img" aria-label="Driver" title="Driver" className="flex h-11 w-11 items-center justify-center rounded-lg border-2 border-dashed border-neutral-400 text-neutral-500"><SteeringIcon /></span>];
                    const on = picked.includes(s.seatId);
                    const cls = on
                      ? "border-black bg-black text-white"
                      : s.status === "available"
                        ? "border-black bg-white hover:bg-neutral-100"
                        : s.occupantGender === "female" ? "border-pink-300 bg-pink-100 text-pink-800" : s.occupantGender === "male" ? "border-sky-300 bg-sky-100 text-sky-800" : "border-neutral-300 bg-neutral-200 text-neutral-400";
                    return [
                      gap,
                      <button key={c} type="button" disabled={s.status !== "available"} onClick={() => toggle(s)} aria-pressed={on}
                        aria-label={`Seat ${s.seatNumber}${s.status !== "available" ? " (taken)" : ""}`}
                        className={`h-11 w-11 rounded-lg border-2 text-xs font-bold ${cls}`}>{s.seatNumber}</button>,
                    ];
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="mx-auto mt-3 grid w-fit grid-cols-2 gap-x-5 gap-y-1.5 text-xs text-neutral-700">
            {chip("border-black bg-white", "Available")}
            {chip("border-black bg-black", "Selected")}
            {chip("border-pink-300 bg-pink-100", "Taken · woman")}
            {chip("border-sky-300 bg-sky-100", "Taken · man")}
          </div>
          <p className="mx-auto mt-2 max-w-xs text-center text-xs text-mute">A man and a woman from different bookings cannot sit side by side.</p>
        </div>

        {/* The sale. */}
        <div className="grid content-start gap-5">
          <div className="max-lg:hidden">{goingTo("qs-to")}</div>

          <section className="grid gap-3">
            {heading("Customer")}
            <div>
              <Label htmlFor="qs-n">Customer name *</Label>
              <Input id="qs-n" required minLength={2} autoComplete="off" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="qs-p">Mobile number *</Label>
                <PhoneInput id="qs-p" required className={fieldCls} value={contact.phone} onChange={(x) => setContact({ ...contact, phone: x })} showErrors={triedSale} />
              </div>
              <div>
                <Label htmlFor="qs-c">CNIC *</Label>
                <CnicInput id="qs-c" required className={fieldCls} value={contact.cnic} onChange={(x) => setContact({ ...contact, cnic: x })} showErrors={triedSale} />
              </div>
            </div>
          </section>

          <section className="grid gap-2">
            {heading(`Passengers${picked.length ? ` (${picked.length})` : ""}`)}
            {picked.length === 0 ? (
              <p className="rounded-xl border border-dashed border-neutral-400 p-3 text-sm text-mute">Choose seats on the map. Each seat adds a passenger here.</p>
            ) : (
              picked.map((id) => (
                <div key={id} className="flex flex-wrap items-center gap-2">
                  <span className="flex h-10 min-w-12 shrink-0 items-center justify-center rounded-lg bg-black px-2 text-sm font-bold text-white">{seatOf(id)?.seatNumber}</span>
                  {each ? (
                    <>
                      <Input aria-label={`Seat ${seatOf(id)?.seatNumber} passenger name`} className="min-w-0 flex-1" minLength={2} placeholder={contact.name || "Same as customer"}
                        value={pax[id]?.name ?? ""} onChange={(e) => setPax({ ...pax, [id]: { ...pax[id], name: e.target.value } })} />
                      <PhoneInput aria-label={`Seat ${seatOf(id)?.seatNumber} mobile number`} className={`${fieldCls} !w-36 shrink-0`} placeholder={contact.phone || "Same number"}
                        value={pax[id]?.phone ?? ""} onChange={(x) => setPax({ ...pax, [id]: { ...pax[id], phone: x } })} messages={false} aria-invalid={triedSale && Boolean(phoneMessage(pax[id]?.phone ?? "")) ? true : undefined} />
                    </>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-sm text-neutral-700">{contact.name.trim() || "Customer"}</span>
                  )}
                  <Select aria-label={`Seat ${seatOf(id)?.seatNumber} gender`} className="!w-28 shrink-0" value={pax[id]?.gender ?? "male"} onChange={(e) => setPax({ ...pax, [id]: { ...pax[id], gender: e.target.value } })}
                    options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]} />
                </div>
              ))
            )}
            {picked.length > 1 && (
              <label htmlFor="qs-each" className="mt-1 flex cursor-pointer items-center gap-2 text-sm text-neutral-800">
                <input id="qs-each" type="checkbox" className="h-4 w-4 accent-black" checked={each} onChange={(e) => setEach(e.target.checked)} />
                Separate name and number for each seat
              </label>
            )}
            {each && picked.length > 1 && <p className="text-xs text-mute">A seat left blank takes the customer's name and number.</p>}
          </section>

          {/* Stays in view at the bottom of the window when the passenger list is long. */}
          <div className="sticky bottom-0 grid gap-3 rounded-2xl border-2 border-black bg-white p-4 shadow-[0_-8px_16px_-12px_rgba(0,0,0,0.25)] max-sm:-mx-3 max-sm:-mb-3 max-sm:gap-2 max-sm:rounded-none max-sm:border-x-0 max-sm:border-b-0 max-sm:p-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <p className="text-sm text-neutral-700">
                {picked.length} × Rs {money(fare)} <span className="text-mute">({picked.length === 1 ? "1 seat" : `${picked.length} seats`})</span>
              </p>
              <p className="text-2xl font-extrabold">Rs {money(picked.length * fare)} <span className="text-sm font-semibold text-mute">cash</span></p>
            </div>
            <div className="flex gap-2">
              <Btn kind="primary" type="submit" className="min-h-12 flex-1 text-base" disabled={busy || !picked.length}>{busy ? "Selling…" : "Cash received · sell"}</Btn>
              <Btn className="min-h-12" onClick={onClose}>Cancel</Btn>
            </div>
          </div>
        </div>
      </form>
      {preview && (
        <TicketPreview
          sale={preview}
          onClose={() => setPreview(null)}
          onUndone={() => {
            setPreview(null);
            onSold();
            lastRefresh.current = 0;
            refreshSeats();
          }}
        />
      )}
    </Modal>
  );
}

/**
 * The ticket just sold, over the seat map: what will print, a big Print button, Undo for the first 15 seconds and
 * Close (back to the same seat map). Print goes to the Bluetooth printer (RawBT) or this device's print window, where
 * only the ticket is printed: while this window is open, the page prints the ticket and nothing else.
 */
function TicketPreview({ sale, onClose, onUndone }) {
  const b = useLoad(() => adminApi.booking(sale.id), [sale.id]);
  const [mode, setModeState] = useState(printMode);
  const setMode = (m) => { setPrintMode(m); setModeState(m); };
  const bluetooth = mode === "rawbt";
  const [width, setWidthState] = useState(savedPaper);
  const setWidth = (w) => {
    setWidthState(w);
    try {
      localStorage.setItem(PAPER_KEY, String(w));
    } catch {
      /* not remembered */
    }
  };
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [ask, confirmNode] = useConfirm();
  const left = Math.max(0, Math.ceil((sale.soldAt + UNDO_MS - now) / 1000));
  useEffect(() => {
    if (left <= 0) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [left > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // While this window is open, printing the page prints only the ticket (on the chosen paper), not the seat map.
  useEffect(() => {
    const st = document.createElement("style");
    st.textContent = `@media print { @page { size: ${width}mm auto; margin: 3mm ${PAPER[width].side}mm; } body > *:not(#nk-print-ticket) { display: none !important; } dialog { display: none !important; } body { background: #fff !important; } }`;
    document.head.appendChild(st);
    return () => st.remove();
  }, [width]);

  const print = async () => {
    if (!b.data) return;
    if (bluetooth) {
      try {
        printTicketRawbt(b.data);
      } catch {
        await act(() => Promise.reject(new Error("The ticket could not be sent to the printer. Check the printer is on, then press Print again.")));
      }
    } else window.print();
  };
  const undo = async () => {
    if (!(await ask(`Undo the sale of ${sale.pnr}?`, `The ticket is cancelled and the seats are free again. Hand back Rs ${money(sale.total)} cash to the customer.`, { confirm: "Yes, undo the sale" }))) return;
    setBusy(true);
    const ok = await act(() => adminApi.undoSale(sale.id), "Sale undone", `Hand back Rs ${money(sale.total)} cash.`);
    setBusy(false);
    if (ok) {
      saveLastSale(null);
      onUndone();
    }
  };

  return (
    <Modal title={`Ticket ${sale.pnr} sold`} onClose={onClose} small>
      <div className="grid gap-4" data-testid="ticket-preview">
        <p className="rounded-xl border-2 border-green-700 bg-green-50 p-3 text-green-950">
          <b>Sold</b> · {sale.seats} seat{sale.seats === 1 ? "" : "s"} · <b>Rs {money(sale.total)}</b> cash
        </p>
        <ErrorNote err={b.err} onRetry={b.reload} />
        <div className="flex justify-center overflow-x-auto rounded-xl bg-neutral-200 p-3">
          {b.data ? (
            <div className="shadow" style={{ zoom: width === 58 ? 1.35 : 1.05 }}>
              <TicketSlip x={b.data} width={width} />
            </div>
          ) : (
            !b.err && <p className="p-6 text-sm">Preparing the ticket…</p>
          )}
        </div>
        {(isAndroid() || bluetooth) && (
          <Select aria-label="Print with" value={mode} onChange={(e) => setMode(e.target.value)}
            options={[{ value: "screen", label: "Print with: this phone's print screen" }, { value: "rawbt", label: "Print with: Bluetooth printer (RawBT app)" }]} />
        )}
        {!bluetooth && (
          <Select aria-label="Paper width" value={width} onChange={(e) => setWidth(Number(e.target.value))} options={[{ value: 58, label: "57/58 mm paper" }, { value: 80, label: "80 mm paper" }]} />
        )}
        {/* Always in view at the bottom of the window, however long the ticket: no scrolling to find Print. */}
        <div className="sticky bottom-0 -mx-5 -mb-5 grid gap-2 border-t border-neutral-200 bg-white px-5 py-4 shadow-[0_-8px_16px_-12px_rgba(0,0,0,0.25)]">
          <Btn kind="primary" className="min-h-14 w-full text-lg" disabled={!b.data} onClick={print}>Print ticket</Btn>
          {bluetooth && <p className="text-center text-xs text-mute">Nothing printed? Check the printer is on, then press Print ticket again.</p>}
          <div className="grid grid-cols-2 gap-2">
            {left > 0 ? (
              <Btn className="min-h-11 border-red-700 text-red-800" disabled={busy} onClick={undo}>Undo sale ({left}s)</Btn>
            ) : (
              <span />
            )}
            <Btn className="min-h-11" onClick={onClose}>Close · next customer</Btn>
          </div>
        </div>
      </div>
      {/* The copy that prints: outside the windows, shown only on paper. */}
      {b.data && createPortal(
        <div id="nk-print-ticket" className="hidden print:block">
          <TicketSlip x={b.data} width={width} />
        </div>,
        document.body,
      )}
      {confirmNode}
    </Modal>
  );
}

/** The printed ticket itself (the ticket page and the preview after a counter sale). `width`: 58 or 80 (mm paper). */
function TicketSlip({ x, width }) {
  const row = (l, v, bold) => <div className="flex justify-between gap-2"><span>{l}</span><span className={bold ? "font-bold" : ""}>{v}</span></div>;
  const dash = <div className="my-1 border-t border-dashed border-black" />;
  const paid = (x.payments ?? []).filter((p) => p.status === "succeeded").reduce((s, p) => s + Number(p.amount), 0);
  return (
    <div className="mx-auto bg-white p-2 font-mono text-black print:p-0" style={{ width: `${PAPER[width].body}mm`, fontSize: width === 58 ? "8pt" : "10pt", lineHeight: 1.35 }}>
      <div className="text-center">
        <div className="font-bold">NEW KHAN ROAD RUNNERS</div>
        <div className="font-bold">Bus ticket</div>
        <div className="my-1 text-[1.4em] font-bold tracking-wider">{x.pnr}</div>
      </div>
      {dash}
      <div>{x.routeName}</div>
      {row("From", x.boardingTerminal)}
      {row("Departs", `${new Date(x.boardingAt).toLocaleDateString("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" })} ${time(x.boardingAt)}`, true)}
      {row("To", x.droppingTerminal)}
      {row("Arrives", time(x.droppingAt))}
      {dash}
      {(x.tickets ?? []).map((t) => (
        <div key={t.id}>{row(`Seat ${t.seatNumber}`, `${t.passengerName} (${t.passengerGender === "female" ? "F" : "M"})`)}</div>
      ))}
      {dash}
      {row("Total", `Rs ${money(x.totalAmount)}`, true)}
      {row("Paid", `Rs ${money(paid)} cash`)}
      {row("Status", x.status)}
      {dash}
      {x.ticketQr?.svg && (
        <div className="my-1 text-center">
          {/* SVG made by the server's QR library from the ticket's check link (/t/<code>). */}
          <div className="mx-auto [&>svg]:block [&>svg]:h-full [&>svg]:w-full" style={{ width: width === 58 ? "26mm" : "30mm", height: width === 58 ? "26mm" : "30mm" }} dangerouslySetInnerHTML={{ __html: x.ticketQr.svg }} />
          <div className="mt-0.5 text-[0.85em]">Scan to check this ticket</div>
        </div>
      )}
      <div className="text-center text-[0.9em]">Please be at the terminal 30 minutes before departure. Keep this ticket for the journey.</div>
    </div>
  );
}

/** The paper width last chosen on this device (80 or 58 mm), so a ticket printed straight after a sale uses it. */
/**
 * Paper: 57/58 mm rolls (the counters' MPT-II printers: 48 mm actually printed) unless this device chose 80 mm.
 * `page`: the paper; `body`: the printed width; `side`: the page margin left and right.
 */
const PAPER_KEY = "nk-ticket-paper";
const PAPER = { 58: { body: 48, side: 5 }, 80: { body: 74, side: 3 } };
const savedPaper = () => {
  try {
    return Number(localStorage.getItem(PAPER_KEY)) === 80 ? 80 : 58;
  } catch {
    return 58;
  }
};

/**
 * /admin/ticket/:id — the printed ticket. With ?print=1 (straight after a counter sale, or Reprint) it prints itself
 * as soon as it has loaded, then goes back to the counter: on a computer once printing is done (with Chrome's
 * kiosk printing there is no print window at all); on a phone or tablet the clerk presses "Back to counter", since
 * the phone's own print screen is still open when the page could move on.
 */
export function TicketPrint() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const autoPrint = params.get("print") === "1";
  const b = useLoad(() => adminApi.booking(id), [id]);
  const [width, setWidthState] = useState(savedPaper);
  const setWidth = (w) => {
    setWidthState(w);
    try {
      localStorage.setItem(PAPER_KEY, String(w));
    } catch {
      /* not remembered */
    }
  };
  useEffect(() => {
    const s = document.createElement("style");
    s.textContent = `@page { size: ${width}mm auto; margin: 3mm ${PAPER[width].side}mm; } @media print { body { background: #fff !important; } .slip-tools { display: none !important; } }`;
    document.head.appendChild(s);
    return () => s.remove();
  }, [width]);
  // How this device prints: its own print window, or the Bluetooth printer through RawBT (Android phones).
  const [mode, setModeState] = useState(printMode);
  const setMode = (m) => { setPrintMode(m); setModeState(m); };
  const bluetooth = mode === "rawbt";
  const printNow = () => (bluetooth ? printTicketRawbt(b.data) : window.print());
  const printed = useRef(false);
  const loaded = Boolean(b.data);
  useEffect(() => {
    // Bluetooth: printing has to start from a tap (Android), so the clerk presses Print.
    if (!autoPrint || !loaded || printed.current || printMode() === "rawbt") return undefined;
    printed.current = true;
    const touch = window.matchMedia?.("(pointer: coarse)").matches;
    const back = () => navigate("/admin/counter", { replace: true });
    if (!touch) window.addEventListener("afterprint", back, { once: true });
    // A moment for the QR code and the page style to be in place before printing.
    const t = setTimeout(() => window.print(), 350);
    return () => {
      clearTimeout(t);
      window.removeEventListener("afterprint", back);
    };
  }, [autoPrint, loaded, navigate]);
  if (b.err) return <div className="p-6"><ErrorNote err={b.err} onRetry={b.reload} /></div>;
  const x = b.data;
  if (!x) return <p className="p-6 text-sm">{autoPrint ? "Preparing the ticket for printing…" : "Loading…"}</p>;
  return (
    <div className="min-h-screen bg-neutral-200 py-4 print:bg-white print:py-0">
      <div className="slip-tools mx-auto mb-3 flex max-w-md flex-wrap items-center justify-center gap-2 px-3">
        {autoPrint && (
          <Link to="/admin/counter" replace className="btn btn-gold order-first !min-h-12 w-full text-base">Back to counter</Link>
        )}
        {(isAndroid() || bluetooth) && (
          <Select aria-label="Print with" className="!w-full" value={mode} onChange={(e) => setMode(e.target.value)}
            options={[{ value: "screen", label: "Print with: this phone's print screen" }, { value: "rawbt", label: "Print with: Bluetooth printer (RawBT app)" }]} />
        )}
        {!bluetooth && (
          <Select aria-label="Paper width" className="!w-auto" value={width} onChange={(e) => setWidth(Number(e.target.value))} options={[{ value: 58, label: "57/58 mm paper" }, { value: 80, label: "80 mm paper" }]} />
        )}
        <Btn kind={autoPrint && !bluetooth ? "ghost" : "primary"} className="min-h-11" onClick={printNow}>{autoPrint && !bluetooth ? "Print again" : "Print ticket"}</Btn>
        {bluetooth && (
          <p className="w-full text-center text-xs text-neutral-700">
            Prints on the Bluetooth printer through the RawBT app (57/58 mm). After this, tickets sold on this phone print by themselves.
          </p>
        )}
      </div>
      <TicketSlip x={x} width={width} />
    </div>
  );
}

/* ------------------------------------------------------------------ driver / conductor */

export function MyTrips() {
  const trips = useLoad(() => adminApi.myTrips(), []);
  useEvery(trips.reload, 5 * 60_000);
  const byDay = useMemo(() => {
    const m = new Map();
    for (const t of trips.data ?? []) m.set(dayKey(t.departureAt), [...(m.get(dayKey(t.departureAt)) ?? []), t]);
    return [...m.entries()];
  }, [trips.data]);
  const todayKey = pkDate();
  return (
    <Page title="My trips" intro="The trips you are assigned to, from two days ago to a week ahead. Ask the terminal manager about any change.">
      <ErrorNote err={trips.err} onRetry={trips.reload} />
      {!trips.data && trips.loading && <SkeletonCards count={3} className="mt-6 grid gap-3" />}
      {trips.data && trips.data.length === 0 && <p className="rounded-xl border border-dashed border-neutral-400 p-4 text-sm text-mute">You have no trips in these days.</p>}
      {byDay.map(([day, list]) => (
        <Section key={day} title={<>{dayName(list[0].departureAt)} {day === todayKey && <Badge tone="green">today</Badge>}</>}>
          <div className="grid gap-3">
            {list.map((t) => (
              <div key={t.id} className="rounded-xl border border-neutral-300 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xl font-extrabold">{time(t.stops[0]?.at ?? t.departureAt)} {t.delayMinutes > 0 && <Badge tone="amber">+{t.delayMinutes} min</Badge>}</p>
                  <StatusBadge s={t.status} />
                </div>
                <p className="font-bold">{t.routeName}</p>
                <p className="text-sm">{t.stops.map((s) => `${s.city} ${time(s.at)}`).join(" → ")}</p>
                <p className="mt-1 text-sm text-mute">
                  Bus <b className="text-black">{t.busNo}</b>{t.fleetNo ? ` (${t.fleetNo})` : ""} · you are the <b className="text-black">{t.myRole}</b>
                  {t.myRole === "driver" ? ` · conductor ${t.conductorName ?? "–"}${t.conductorPhone ? ` ${t.conductorPhone}` : ""}` : ` · driver ${t.driverName ?? "–"}${t.driverPhone ? ` ${t.driverPhone}` : ""}`}
                  {t.hostessName ? ` · hostess ${t.hostessName}` : ""}
                </p>
              </div>
            ))}
          </div>
        </Section>
      ))}
    </Page>
  );
}

/* ------------------------------------------------------------------ manager board */

export function Board({ isAdmin }) {
  const [date, setDate] = useState(pkDate());
  const b = useLoad(() => adminApi.board(date), [date]);
  useEvery(b.reload, 60_000);
  const d = b.data;
  const c = d?.counts;
  const Stat = ({ label, value, tone }) => (
    <div className={`rounded-2xl border-2 bg-white p-3 ${tone === "red" && value > 0 ? "border-red-600" : "border-black"}`}>
      <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">{label}</p>
      <p className={`mt-1 text-2xl font-extrabold ${tone === "red" && value > 0 ? "text-red-700" : ""}`}>{value ?? <SkeletonBar className="mt-1 h-7 w-12" />}</p>
    </div>
  );
  return (
    <Page title="Operations board" intro="Every bus of the day across all terminals. Refreshes every minute.">
      <Filters>
        <div>
          <Label htmlFor="bd-d">Date</Label>
          <Input id="bd-d" type="date" value={date} onChange={(e) => setDate(e.target.value || pkDate())} />
        </div>
        <Btn onClick={() => setDate(pkDate())}>Today</Btn>
        <Btn onClick={() => setDate(pkDate(1))}>Tomorrow</Btn>
        <Btn onClick={b.reload}>Refresh</Btn>
      </Filters>
      <ErrorNote err={b.err} onRetry={b.reload} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <Stat label="Trips" value={c?.trips} />
        <Stat label="Scheduled" value={c?.scheduled} />
        <Stat label="Boarding" value={c?.boarding} />
        <Stat label="On route" value={c?.departed} />
        <Stat label="Arrived" value={c?.arrived} />
        <Stat label="Delayed" value={c?.delayed} tone="red" />
        <Stat label="Missing crew" value={c?.missingCrew} tone="red" />
        <Stat label="Seats sold" value={c?.seatsSold} />
      </div>
      {d && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {d.dayPlan ? <Badge tone="green">Day plan published v{d.dayPlan.version} by {d.dayPlan.publishedByName}</Badge> : <Link to="/admin/day-plan"><Badge tone="amber">Day plan not published</Badge></Link>}
          {d.draftReports.n > 0 && isAdmin && <Link to="/admin/round-trips"><Badge tone="blue">{d.draftReports.n} round trip report{d.draftReports.n === 1 ? "" : "s"} to complete</Badge></Link>}
          {c?.busToConfirm > 0 && <Link to={`/admin/trips?date=${date}`}><Badge tone="amber">{c.busToConfirm} bus{c.busToConfirm === 1 ? "" : "es"} to confirm</Badge></Link>}
          {c?.cancelled > 0 && <Badge>{c.cancelled} cancelled</Badge>}
        </div>
      )}
      <Section title="Buses">
        <Table
          loading={b.loading}
          rows={d?.trips}
          empty="No trips on this day."
          cols={[
            { key: "t", label: "Departs", render: (t) => <><b>{time(t.departureAt)}</b>{t.delayMinutes > 0 && <div><Badge tone="amber">+{t.delayMinutes} min</Badge></div>}</> },
            {
              key: "route",
              label: "Route",
              render: (t) => (
                <>
                  {t.routeName}
                  <div className="text-xs text-mute">
                    from {t.fromCity} · {t.busConfirmed === false ? <><Badge tone="amber">bus to confirm</Badge> planned {t.busNo}</> : <>bus {t.busNo}</>}
                  </div>
                </>
              ),
            },
            {
              key: "crew",
              label: "Crew",
              render: (t) => (
                <>
                  {t.driverName ? <div>{t.driverName}{t.driverLicenceExpired && <Badge tone="red">licence expired</Badge>}</div> : <Badge tone="red">no driver</Badge>}
                  {t.conductorName ? <div className="text-xs text-mute">{t.conductorName}</div> : <div><Badge tone="red">no conductor</Badge></div>}
                </>
              ),
            },
            { key: "status", label: "Status", render: (t) => <><StatusBadge s={t.status} />{t.lastLeft && <div className="text-xs text-mute">left {t.lastLeft} {time(t.lastLeftAt)}</div>}</> },
            { key: "v", label: "Vouchers", render: (t) => <Link to={`/admin/trip-vouchers/${t.id}`}>{t.vouchers} / {t.voucherStops}</Link> },
            { key: "seats", label: "Seats", className: "text-right", render: (t) => `${t.seatsTaken}/${t.seats}` },
            { key: "r", label: "", render: (t) => (t.roundTripId && isAdmin ? <Link className="text-sm" to={`/admin/round-trips/${t.roundTripId}`}>Report {t.roundTripId}</Link> : null) },
          ]}
        />
        <p className="mt-3 text-sm text-mute">To change status, confirm the bus or set the crew, use <Link to={`/admin/trips?date=${date}`}>Trips &amp; boarding</Link>.</p>
      </Section>
    </Page>
  );
}
