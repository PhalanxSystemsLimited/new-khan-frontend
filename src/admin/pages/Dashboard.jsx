/**
 * Dashboard (admins and managers): the day at a glance, for all terminals or one.
 *   All terminals: the company totals, a card per terminal (tap one to open it), takings by terminal, the day's
 *   departures.
 *   One terminal: its money and counts, its buses, sales by hour, where its passengers go, men and women, its buses
 *   of the day.
 * A booking counts for the terminal its passengers board at (GET /admin/reports/terminals, which adds up to the
 * company summary). Numbers count up, cards rise in and bars grow; all of it is off when the device asks for
 * reduced motion. Refreshes every two minutes while the tab is showing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { adminApi } from "../api";
import { Badge, Btn, ErrorNote, Filters, fmtT, Input, Label, Page, pkDate, Section, Select, SkeletonBar, StatusBadge, Table, useLoad } from "../ui";

const TZ = "Asia/Karachi";
const money = (n) => `Rs ${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
const count = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
const dayLabel = (d) => new Date(`${d}T12:00:00+05:00`).toLocaleDateString("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** A value kept for this browser tab (so the chosen terminal and day survive a reload). */
function useTabValue(key, initial) {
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
      sessionStorage.setItem(key, x);
    } catch {
      /* kept for this page only */
    }
  }, [key]);
  return [v, set];
}

/** Reloads every `ms` while the tab is showing, and at once when it is shown again. */
function useEvery(fn, ms) {
  useEffect(() => {
    const t = setInterval(() => !document.hidden && fn(), ms);
    const onShow = () => !document.hidden && fn();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [fn, ms]);
}

/** A number that counts up to its value (from 0 the first time, then from the old value). */
function CountUp({ value, format = count }) {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(reducedMotion() ? target : 0);
  const from = useRef(reducedMotion() ? target : 0);
  useEffect(() => {
    if (reducedMotion()) {
      setShown(target);
      from.current = target;
      return undefined;
    }
    const start = performance.now();
    const a = from.current;
    let raf;
    const step = (now) => {
      const k = Math.min(1, (now - start) / 700);
      const eased = 1 - (1 - k) ** 3;
      setShown(a + (target - a) * eased);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return <span className="tabular-nums">{format(shown)}</span>;
}

/** A stat tile: label, a counting number, an optional line under it; a link when `to` is given. */
function Tile({ label, value, format, sub, to, delay = 0, loading }) {
  const body = (
    <>
      <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">{label}</p>
      <p className="mt-1 text-2xl font-extrabold text-black">{loading || value === null || value === undefined ? <SkeletonBar className="mt-1 h-7 w-16" /> : <CountUp value={value} format={format} />}</p>
      {sub && <p className="mt-1 text-xs text-neutral-600">{sub}</p>}
    </>
  );
  const cls = "nk-rise block rounded-2xl border-2 border-black bg-white p-4";
  const style = { "--d": `${delay}ms` };
  return to ? (
    <Link to={to} className={`${cls} nk-lift no-underline hover:bg-neutral-50`} style={style}>{body}</Link>
  ) : (
    <div className={cls} style={style}>{body}</div>
  );
}

/** A horizontal bar list: one colour (an amount, not a category), the value written beside each bar. */
function BarList({ rows, format = count, empty, label }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (!rows.length || max === 0) return <p className="rounded-xl border border-dashed border-neutral-400 p-3 text-sm text-mute">{empty}</p>;
  return (
    <ul className="grid gap-2" aria-label={label}>
      {rows.map((r, i) => (
        <li key={r.key} className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-center gap-3 text-sm max-sm:grid-cols-[5.5rem_minmax(0,1fr)_auto]" title={r.title ?? `${r.label}: ${format(r.value)}`}>
          <span className="truncate font-semibold text-neutral-800">{r.label}</span>
          <span className="h-3 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
            <span className="nk-bar-x block h-full rounded-full bg-neutral-800" style={{ width: `${(r.value / max) * 100}%`, "--d": `${120 + i * 50}ms` }} />
          </span>
          <span className="tabular-nums font-bold text-neutral-900">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Sales by hour: 24 columns, one colour, hours written under every third column; hover gives the hour's amount. */
function Hours({ hourly }) {
  const max = Math.max(0, ...hourly);
  const peak = hourly.indexOf(max);
  const h12 = (h) => `${((h + 11) % 12) + 1}${h < 12 ? "am" : "pm"}`;
  if (max === 0) return <p className="rounded-xl border border-dashed border-neutral-400 p-3 text-sm text-mute">No ticket money taken on this day yet.</p>;
  return (
    <div>
      <p className="mb-3 text-sm text-neutral-700">Busiest hour: <b>{h12(peak)}–{h12((peak + 1) % 24)}</b>, {money(max)}</p>
      <div className="flex h-36 items-end gap-[2px] border-b border-neutral-300" role="img" aria-label={`Ticket money by hour. Busiest ${h12(peak)}, ${money(max)}.`}>
        {hourly.map((v, h) => (
          <div key={h} className="group relative flex h-full flex-1 items-end" title={`${h12(h)}–${h12((h + 1) % 24)}: ${money(v)}`}>
            <span
              className={`nk-bar-y block w-full rounded-t-[4px] ${h === peak ? "bg-neutral-900" : "bg-neutral-500"} group-hover:bg-neutral-900`}
              style={{ height: v > 0 ? `${Math.max(3, (v / max) * 100)}%` : "0", "--d": `${100 + h * 18}ms` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex text-[10px] text-neutral-500" aria-hidden>
        {hourly.map((_, h) => <span key={h} className="flex-1 text-center">{h % 3 === 0 ? h12(h) : ""}</span>)}
      </div>
    </div>
  );
}

/** Men and women travelling from the terminal: one split bar, each part named with its count and share. */
function Genders({ g }) {
  const total = g.male + g.female + g.other;
  if (!total) return <p className="rounded-xl border border-dashed border-neutral-400 p-3 text-sm text-mute">No passengers travelling from here on this day yet.</p>;
  const parts = [
    { key: "male", label: "Men", n: g.male, color: "#0ea5e9" },
    { key: "female", label: "Women", n: g.female, color: "#f472b6" },
    { key: "other", label: "Other", n: g.other, color: "#a3a3a3" },
  ].filter((p) => p.n > 0);
  return (
    <div>
      <div className="flex h-4 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label} ${p.n}`).join(", ")}>
        {parts.map((p, i) => (
          <span key={p.key} className="nk-bar-x block h-full first:rounded-s-full last:rounded-e-full" style={{ width: `${(p.n / total) * 100}%`, background: p.color, "--d": `${150 + i * 120}ms` }} title={`${p.label}: ${p.n} (${pct(p.n, total)}%)`} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {parts.map((p) => (
          <li key={p.key} className="inline-flex items-center gap-2">
            <span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: p.color }} />
            <span className="text-neutral-800">{p.label} <b className="tabular-nums">{p.n}</b> · {pct(p.n, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One terminal's card on the "All terminals" view: tap it to open that terminal. */
function TerminalCard({ t, onOpen, delay }) {
  const quiet = t.takings === 0 && t.buses.count === 0;
  return (
    <button
      type="button"
      onClick={() => onOpen(String(t.id))}
      className={`nk-rise nk-lift rounded-2xl border-2 bg-white p-4 text-start ${quiet ? "border-neutral-300 text-neutral-500" : "border-black"}`}
      style={{ "--d": `${delay}ms` }}
      aria-label={`Open ${t.city} · ${t.name}`}
    >
      <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">{t.city}</p>
      <p className="truncate text-sm font-semibold text-neutral-700">{t.name}</p>
      <p className="mt-2 text-2xl font-extrabold text-black"><CountUp value={t.takings} format={money} /></p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-neutral-700">
        <dt>Tickets</dt><dd className="text-end tabular-nums">{money(t.tickets.money)}</dd>
        <dt>Seats · bookings</dt><dd className="text-end tabular-nums">{count(t.tickets.seats)} · {count(t.tickets.bookings)}</dd>
        <dt>Load</dt><dd className="text-end tabular-nums">{money(t.load.amount)}</dd>
        <dt>Cargo</dt><dd className="text-end tabular-nums">{money(t.cargo.money)}</dd>
        <dt>Buses</dt><dd className="text-end tabular-nums">{t.buses.count}{t.buses.count ? ` · ${pct(t.buses.taken, t.buses.seats)}% full` : ""}</dd>
      </dl>
    </button>
  );
}

export function Dashboard() {
  const [date, setDate] = useTabValue("nk-dash-date", pkDate());
  const [terminalId, setTerminalId] = useTabValue("nk-dash-terminal", "");
  const day = date || pkDate();
  const report = useLoad(() => adminApi.terminalsReport(day, terminalId || undefined), [day, terminalId]);
  const sum = useLoad(() => adminApi.summary(day, day), [day]);
  const trips = useLoad(() => (terminalId ? Promise.resolve(null) : adminApi.trips(day)), [day, terminalId]);
  const refunds = useLoad(() => adminApi.refunds({ status: "requested", limit: 1 }), []);
  const reloadAll = useCallback(() => {
    report.reload();
    sum.reload();
    if (!terminalId) trips.reload();
    refunds.reload();
  }, [terminalId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEvery(reloadAll, 120_000);

  const terminals = report.data?.terminals ?? [];
  const chosen = terminalId ? terminals.find((t) => String(t.id) === String(terminalId)) : null;
  const ranked = useMemo(() => [...terminals].sort((a, b) => b.takings - a.takings || a.city.localeCompare(b.city)), [terminals]);
  const s = sum.data;
  const isToday = day === pkDate();
  // A day ahead: buses and passengers show the bookings so far; the money and sales cards count sales made ON that day.
  const isFuture = day > pkDate();
  // Replays the rise-in when the terminal or the day changes.
  const viewKey = `${terminalId}|${day}`;

  return (
    <Page title={chosen ? `Dashboard · ${chosen.city}` : "Dashboard"} intro={`${dayLabel(day)} (Pakistan time). A booking counts for the terminal its passengers board at.`}>
      <Filters>
        <div className="min-w-56">
          <Label htmlFor="db-t">Terminal</Label>
          <Select id="db-t" value={terminalId} onChange={(e) => setTerminalId(e.target.value)}
            options={[{ value: "", label: "All terminals" }, ...terminals.map((t) => ({ value: String(t.id), label: `${t.city} · ${t.name}` }))]} />
        </div>
        <div>
          <Label htmlFor="db-d">Date</Label>
          <Input id="db-d" type="date" value={day} max={pkDate(90)} onChange={(e) => setDate(e.target.value || pkDate())} />
        </div>
        <Btn onClick={() => setDate(pkDate())} aria-pressed={isToday}>Today</Btn>
        <Btn onClick={() => setDate(pkDate(-1))} aria-pressed={day === pkDate(-1)}>Yesterday</Btn>
        <Btn onClick={() => setDate(pkDate(1))} aria-pressed={day === pkDate(1)}>Tomorrow</Btn>
        <Btn onClick={reloadAll}>Refresh</Btn>
      </Filters>
      {isFuture && (
        <p role="note" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          A day ahead: the buses and passengers below show the bookings so far. Money and sales cards count sales made on that day, so they stay at 0 until then.
        </p>
      )}
      <ErrorNote err={report.err || sum.err || trips.err || refunds.err} onRetry={reloadAll} />

      <div key={viewKey}>
        {!terminalId ? (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Tile label="Bookings" value={s?.confirmedBookings} to="/admin/bookings" delay={0} />
              <Tile label="Seats sold" value={s?.seatsSold} delay={40} />
              <Tile label="Ticket money taken" value={s?.grossRevenue} format={money} to="/admin/reports" delay={80} />
              <Tile label="Cancellations" value={s?.cancellations} delay={120} />
              <Tile label="Departures" value={trips.data ? trips.data.length : null} to="/admin/trips" delay={160} />
              <Tile label="Refunds to review" value={refunds.data?.pagination?.total} to="/admin/refunds" delay={200} />
            </div>

            <Section title={`Terminals ${isToday ? "today" : "on this day"}`}>
              <p className="-mt-1 mb-3 text-sm text-mute">Tickets, extra load and cargo taken at each terminal. Tap a terminal to see its details.</p>
              {report.loading && !report.data ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <SkeletonBar key={i} className="h-40 w-full rounded-2xl" />)}</div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {ranked.map((t, i) => <TerminalCard key={t.id} t={t} onOpen={setTerminalId} delay={Math.min(i, 12) * 40} />)}
                </div>
              )}
            </Section>

            <Section title="Takings by terminal">
              <BarList
                label="Takings by terminal"
                format={money}
                empty="Nothing taken on this day yet."
                rows={ranked.filter((t) => t.takings > 0).map((t) => ({
                  key: t.id,
                  label: t.city,
                  value: t.takings,
                  title: `${t.city} · ${t.name}: ${money(t.takings)} (tickets ${money(t.tickets.money)}, load ${money(t.load.amount)}, cargo ${money(t.cargo.money)})`,
                }))}
              />
            </Section>

            <Section title={`Departures ${isToday ? "today" : "on this day"}`} actions={<Link to="/admin/trips" className="btn btn-ghost !min-h-9 !px-3 !py-1 text-sm">Open trips</Link>}>
              <Table
                cardsOnPhone
                loading={trips.loading}
                rows={trips.data}
                empty="No departures on this day. Generate trips from Schedules & trips."
                cols={[
                  { key: "t", label: "Departs", render: (r) => fmtT(r.departureAt) },
                  { key: "routeName", label: "Route" },
                  { key: "registrationNo", label: "Bus", render: (r) => (r.busConfirmed === false ? <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1"><Badge tone="amber">to confirm</Badge> <span className="text-xs text-mute">planned {r.registrationNo}</span></span> : r.registrationNo) },
                  { key: "seatsTaken", label: "Seats taken" },
                  {
                    key: "status",
                    label: "Status",
                    render: (r) => (
                      <>
                        <StatusBadge s={r.status} />
                        {r.lastLeft && <div className="mt-1 text-xs text-mute">On route: left {r.lastLeft} {fmtT(r.lastLeftAt)}</div>}
                      </>
                    ),
                  },
                ]}
              />
            </Section>
          </>
        ) : (
          <TerminalView t={chosen} detail={report.data?.detail} loading={report.loading && !chosen} isToday={isToday} onAll={() => setTerminalId("")} />
        )}
      </div>
    </Page>
  );
}

/** One terminal's day. */
function TerminalView({ t, detail, loading, isToday, onAll }) {
  if (loading || !t) {
    return <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <SkeletonBar key={i} className="h-24 w-full rounded-2xl" />)}</div>;
  }
  const k = t.tickets;
  return (
    <>
      <p className="mb-3"><button type="button" className="text-sm font-bold underline" onClick={onAll}>‹ All terminals</button></p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Total taken" value={t.takings} format={money} sub="Tickets + extra load + cargo" delay={0} />
        <Tile label="Ticket money" value={k.money} format={money} sub={`Counter ${money(k.counterCash)} · Online ${money(k.online)} · On the bus ${money(k.onBus)}`} delay={40} />
        <Tile label="Seats sold" value={k.seats} sub={`${count(k.bookings)} booking${k.bookings === 1 ? "" : "s"}`} delay={80} />
        <Tile label="Cancellations" value={k.cancellations} sub={`Refunds paid ${money(k.refunds)}`} delay={120} />
        <Tile label="Extra load" value={t.load.amount} format={money} sub={`${count(t.load.slips)} slip${t.load.slips === 1 ? "" : "s"}`} delay={160} />
        <Tile label="Cargo money" value={t.cargo.money} format={money} sub={`${t.cargo.booked} booked here · ${t.cargo.arrived} arrived here`} delay={200} />
        <Tile label="Parcels waiting here" value={t.cargo.waiting} sub="For collection now" to="/admin/cargo-arrivals" delay={240} />
        <Tile label="Buses leaving" value={t.buses.count} sub={`${pct(t.buses.taken, t.buses.seats)}% full · vouchers ${t.buses.vouchersDone} done, ${t.buses.vouchersToDo} to do`} delay={280} />
      </div>

      <div className="grid gap-x-4 lg:grid-cols-2">
        <Section title="Ticket money by hour">
          {detail ? <Hours hourly={detail.hourly} /> : <SkeletonBar className="h-36 w-full" />}
        </Section>
        <Section title={`Where passengers go ${isToday ? "today" : "on this day"}`}>
          <p className="-mt-1 mb-3 text-sm text-mute">Passengers travelling from {t.city} on this day's buses.</p>
          {detail ? (
            <BarList label="Passengers by destination" empty="No passengers travelling from here on this day yet." rows={detail.destinations.map((d) => ({ key: d.city, label: d.city, value: d.passengers, title: `${d.city}: ${d.passengers} passenger${d.passengers === 1 ? "" : "s"}` }))} />
          ) : <SkeletonBar className="h-24 w-full" />}
        </Section>
      </div>

      <div className="grid gap-x-4 lg:grid-cols-2">
        <Section title="Passengers: men and women">
          {detail ? <Genders g={detail.gender} /> : <SkeletonBar className="h-10 w-full" />}
        </Section>
        <Section title="How full the buses are">
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-neutral-700">{count(t.buses.taken)} of {count(t.buses.seats)} seats taken</span>
            <b className="text-2xl"><CountUp value={pct(t.buses.taken, t.buses.seats)} format={(v) => `${Math.round(v)}%`} /></b>
          </div>
          <div className="mt-2 h-3 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
            <span className="nk-bar-x block h-full rounded-full bg-neutral-800" style={{ width: `${pct(t.buses.taken, t.buses.seats)}%`, "--d": "200ms" }} />
          </div>
          <p className="mt-2 text-xs text-mute">All seats on the buses leaving {t.city} on this day, sold anywhere on the route.</p>
        </Section>
      </div>

      <Section title={`Buses leaving ${t.city}`}>
        <Table
          cardsOnPhone
          rows={detail?.departures}
          loading={!detail}
          rowKey={(r) => r.tripId}
          empty="No buses leave this terminal on this day."
          cols={[
            { key: "t", label: "Leaves here", render: (r) => fmtT(r.hereAt) },
            { key: "routeName", label: "Route" },
            { key: "busNo", label: "Bus" },
            { key: "s", label: "Seats taken", render: (r) => `${r.taken} / ${r.seats}` },
            { key: "status", label: "Status", render: (r) => <StatusBadge s={r.status} /> },
            { key: "v", label: "Voucher", render: (r) => (r.voucher ? <Badge tone="green">generated</Badge> : <Badge tone="amber">not yet</Badge>) },
          ]}
        />
      </Section>
    </>
  );
}
