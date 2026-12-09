/**
 * Route form laid out like the route-alignment sheet: each stop with its travel time to the next stop and its stay,
 * and the arrival / departure clock times worked out for a bus leaving at a chosen time.
 *
 * Stored per stop (route_stops): minutesFromOrigin = when the bus LEAVES the stop, stayMinutes = how long it waits
 * there (it arrives stayMinutes earlier). Staff never type minutes from the first stop: they are added up here.
 */
import { useEffect, useMemo, useState } from "react";
import { adminApi } from "../api";
import { toast } from "../../components/Toast";
import { act, Btn, Input, Label, Modal, pkDate, Select, useConfirm, useLoad } from "../ui";

const BUS_CLASSES = ["economy", "executive", "business", "sleeper"].map((c) => ({ value: c, label: c }));
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DEFAULT_STAY = "0:10";

/* ------------------------------------------------------------------ times */

/** "2:15" (or "2.15") → 135 minutes. Blank → null. Anything else → NaN. */
export function parseDur(v) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m || Number(m[2]) > 59) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}
/** 135 → "2:15". */
export const fmtDur = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
/** "06:30" → 390. */
const parseClock = (v) => {
  const m = String(v ?? "").match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
/** Clock time of a bus leaving at `start` (minutes after midnight), `m` minutes later: "8:45", "1:10 +1 day". */
export function clockAt(start, m) {
  const t = start + m;
  const day = Math.floor(t / 1440);
  const in_ = t % 1440;
  return `${Math.floor(in_ / 60)}:${String(in_ % 60).padStart(2, "0")}${day > 0 ? ` +${day} day` : ""}`;
}

let nextKey = 1;
const blankRow = (o = {}) => ({ key: nextKey++, terminalId: "", travel: "", stay: "", km: "", boards: true, drops: true, ...o });

/** Saved stops → form rows (travel time to the next stop and stay, as the sheet has them). */
function rowsFromStops(stops) {
  return stops.map((s, i) => {
    const next = stops[i + 1];
    const stay = Number(s.stayMinutes ?? 0);
    return blankRow({
      terminalId: s.terminalId,
      travel: next ? fmtDur(next.minutesFromOrigin - Number(next.stayMinutes ?? 0) - s.minutesFromOrigin) : "",
      stay: i > 0 && i < stops.length - 1 ? fmtDur(stay) : "",
      km: Number(s.kmFromOrigin ?? 0) ? String(Number(s.kmFromOrigin)) : "",
      boards: s.isBoardingPoint,
      drops: s.isDroppingPoint,
    });
  });
}

/**
 * Adds the rows up. For each row: arrive / leave (minutes from the first stop, null when unknown) and the problem
 * with its travel or stay box. `stops` is the body the server takes, when nothing is wrong.
 */
export function workOut(rows) {
  const last = rows.length - 1;
  const out = [];
  const problems = [];
  let leftPrev = 0; // when the bus left the stop before (null once a travel time is missing)
  rows.forEach((r, i) => {
    const o = { arrive: null, leave: null, travelErr: "", stayErr: "" };
    if (i === 0) o.leave = 0;
    else {
      const travel = parseDur(rows[i - 1].travel);
      o.arrive = leftPrev === null || !(travel > 0) ? null : leftPrev + travel;
      const stay = i === last ? 0 : parseDur(r.stay);
      if (i < last && Number.isNaN(stay)) o.stayErr = "Write it as h:mm, e.g. 0:10";
      o.leave = o.arrive === null || Number.isNaN(stay) ? null : o.arrive + (stay ?? 0);
    }
    if (i < last) {
      const travel = parseDur(r.travel);
      if (travel === null) o.travelErr = "Needed";
      else if (Number.isNaN(travel)) o.travelErr = "Write it as h:mm, e.g. 2:15";
      else if (travel <= 0) o.travelErr = "Must be more than 0:00";
    }
    leftPrev = o.leave;
    out.push(o);
  });
  if (rows.some((r) => !r.terminalId)) problems.push("Choose a terminal for every stop.");
  const ids = rows.map((r) => String(r.terminalId)).filter(Boolean);
  if (new Set(ids).size !== ids.length) problems.push("A terminal can be on the route only once.");
  if (out.some((o) => o.travelErr)) problems.push("Fill in every travel time (h:mm, more than 0:00).");
  if (out.some((o) => o.stayErr)) problems.push("Write stay times as h:mm, e.g. 0:10 (blank = no stay).");
  if (rows.some((r) => r.km !== "" && !(Number(r.km) >= 0))) problems.push("Km must be a number.");
  const stops = problems.length
    ? null
    : rows.map((r, i) => ({
        terminalId: Number(r.terminalId),
        minutesFromOrigin: i === last ? out[i].arrive : out[i].leave,
        stayMinutes: i === 0 || i === last ? 0 : parseDur(r.stay) ?? 0,
        kmFromOrigin: Number(r.km) || 0,
        isBoardingPoint: r.boards,
        isDroppingPoint: r.drops,
      }));
  return { out, problems, stops, total: out[last]?.arrive ?? null };
}

/* ------------------------------------------------------------------ the return route */

/**
 * The same stops the other way (the server's stop form, as workOut makes it or a saved route has it): the travel
 * time between each pair and each stay are kept, km are counted from the new first stop, and Boards / Drops swap
 * (a stop where people only got off now is one where they only get on).
 * A stop the bus leaves at minute L (arriving at L - stay) is, the other way, left at total - (L - stay).
 */
export function reverseStops(stops) {
  const end = stops[stops.length - 1];
  const total = Number(end.minutesFromOrigin);
  const totalKm = Number(end.kmFromOrigin) || 0;
  return [...stops].reverse().map((s, i, a) => {
    const stay = Number(s.stayMinutes) || 0;
    return {
      terminalId: Number(s.terminalId),
      minutesFromOrigin: total - (Number(s.minutesFromOrigin) - stay),
      stayMinutes: i === 0 || i === a.length - 1 ? 0 : stay,
      kmFromOrigin: totalKm > 0 ? Math.max(0, totalKm - (Number(s.kmFromOrigin) || 0)) : 0,
      isBoardingPoint: s.isDroppingPoint,
      isDroppingPoint: s.isBoardingPoint,
    };
  });
}

/** "LAH-DIK" → "DIK-LAH", "NK-LHR-MWI-DIK" → "NK-DIK-MWI-LHR" (a leading NK stays first). */
export function returnCode(code) {
  const parts = String(code ?? "").trim().toUpperCase().split("-").filter(Boolean);
  if (parts.length < 2) return "";
  const head = parts[0] === "NK" && parts.length > 2 ? [parts.shift()] : [];
  return [...head, ...parts.reverse()].join("-").slice(0, 20);
}

/** "Lahore to D-I-KHAN (via Mianwali, Esakhel)" → "D-I-KHAN to Lahore (via Esakhel, Mianwali)"; else "<to> to <from>". */
export function returnName(name, fromCity, toCity) {
  const m = String(name ?? "").trim().match(/^(.+?)\s+(to|→)\s+(.+?)(\s*\(via\s+(.+)\))?$/i);
  if (m) return `${m[3]} ${m[2]} ${m[1]}${m[5] ? ` (via ${m[5].split(/\s*,\s*/).reverse().join(", ")})` : ""}`;
  return fromCity && toCity ? `${toCity} to ${fromCity}` : "";
}

/** The saved route with exactly these stops in this order (routes: the admin list, with stopTerminalIds). */
export const routeWithStops = (routes, ids) =>
  ids.length >= 2 ? (routes ?? []).find((r) => (r.stopTerminalIds ?? []).map(String).join(",") === ids.map(String).join(",")) : undefined;

const hm = (m) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
const abbr = (city = "") => {
  const words = city.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 3)).toUpperCase().replace(/[^A-Z0-9]/g, "");
};

/* ------------------------------------------------------------------ the form */

/**
 * New route (isNew) or a saved route's stops and times (route). terminals: active terminals with cityName.
 * schedules: the route's schedules (their times are offered as "leaving at").
 * routes: every saved route (with stopTerminalIds), to say when a new route or its return already exists.
 * initial (new route): stops, name, code and distance to start from ("Make return route" of a saved route).
 * onMakeReturn (saved route): shows "Make return route".
 */
export function RouteEditor({ title, route, terminals, schedules = [], routes = [], initial, onMakeReturn, onSchedulesAdded, onClose, onSaved, isNew }) {
  const startStops = initial?.stops ?? route?.stops;
  const [rows, setRows] = useState(() => (startStops?.length ? rowsFromStops(startStops) : [blankRow(), blankRow()]));
  const [code, setCode] = useState(initial?.code ?? "");
  const [codeTouched, setCodeTouched] = useState(Boolean(initial?.code));
  const [name, setName] = useState(initial?.name ?? "");
  const [nameTouched, setNameTouched] = useState(Boolean(initial?.name));
  const [distance, setDistance] = useState(initial?.distance ?? "");
  // Each time once (two schedules can share a time: two buses at 06:00).
  const times = [...new Set(schedules.map((s) => s.departureTime.slice(0, 5)))].sort();
  const [start, setStart] = useState(times[0] ?? "06:00");
  const [more, setMore] = useState(() => Boolean(startStops?.some((s) => Number(s.kmFromOrigin) || !s.isBoardingPoint || !s.isDroppingPoint)));
  const [sched, setSched] = useState(null); // "Also create schedules": { times, busClass, defaultBusId, days, from }
  // "Also create the return route": its code and name follow the route's until typed over.
  const [withReturn, setWithReturn] = useState(false);
  const [retCode, setRetCode] = useState("");
  const [retCodeTouched, setRetCodeTouched] = useState(false);
  const [retName, setRetName] = useState("");
  const [retNameTouched, setRetNameTouched] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, askNode] = useConfirm();
  const [adding, setAdding] = useState(false); // "Add schedules" window (saved route)
  const buses = useLoad(() => (isNew ? adminApi.buses() : Promise.resolve([])), [isNew]);

  const byId = useMemo(() => new Map(terminals.map((t) => [String(t.id), t])), [terminals]);
  const opts = [{ value: "", label: "Choose terminal" }, ...terminals.map((t) => ({ value: t.id, label: t.isStopOnly ? `${t.cityName} · qasba (stop only)` : `${t.cityName} · ${t.name}` }))];
  const worked = workOut(rows);
  const { out, total } = worked;
  // A qasba (stop-only town, no terminal): passengers only get off there, and a route never starts or ends there.
  // The server applies the same rules.
  const isQasba = (id) => Boolean(byId.get(String(id))?.isStopOnly);
  const qasbaStops = (list) => list && list.map((s) => (isQasba(s.terminalId) ? { ...s, isBoardingPoint: false, isDroppingPoint: true } : s));
  const stops = qasbaStops(worked.stops);
  const problems = [
    ...worked.problems,
    ...[rows[0], rows[rows.length - 1]]
      .filter((r) => r && isQasba(r.terminalId))
      .map((r) => `${byId.get(String(r.terminalId)).cityName} is a qasba (stop only): a route starts and ends at a terminal.`),
  ];
  const startMin = parseClock(start);
  const last = rows.length - 1;

  // New route: the code and name follow the first and last stops until typed over.
  const origin = byId.get(String(rows[0]?.terminalId));
  const dest = byId.get(String(rows[last]?.terminalId));
  useEffect(() => {
    if (!isNew || !origin || !dest) return;
    if (!codeTouched) setCode(`${abbr(origin.cityName)}-${abbr(dest.cityName)}`.slice(0, 20));
    if (!nameTouched) setName(`${origin.cityName} to ${dest.cityName}`);
  }, [isNew, origin, dest, codeTouched, nameTouched]);
  useEffect(() => {
    if (!retCodeTouched) setRetCode(returnCode(code));
    if (!retNameTouched) setRetName(returnName(name, origin?.cityName, dest?.cityName));
  }, [code, name, origin, dest, retCodeTouched, retNameTouched]);

  // A new route whose stops (or whose return's stops) are already a saved route.
  const ids = rows.every((r) => r.terminalId) ? rows.map((r) => r.terminalId) : [];
  const sameRoute = isNew ? routeWithStops(routes, ids) : undefined;
  const sameReturn = isNew ? routeWithStops(routes, [...ids].reverse()) : undefined;
  const wantReturn = isNew && withReturn && !sameReturn; // a return that already exists is not made again
  const backStops = wantReturn && stops ? qasbaStops(reverseStops(stops)) : null;
  const update = setRows;
  const set = (i, k, v) => update((a) => a.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const move = (i, d) => update((a) => { const b = [...a]; [b[i], b[i + d]] = [b[i + d], b[i]]; return b; });
  const remove = (i) => update((a) => a.filter((_, j) => j !== i));
  // A stop after row i. Added at the end: the stop that was last now needs a travel time and gets a stay.
  const insertAfter = (i) =>
    update((a) => {
      const b = a.map((r, j) => (j === a.length - 1 && i === a.length - 1 && !r.stay && j > 0 ? { ...r, stay: DEFAULT_STAY } : r));
      b.splice(i + 1, 0, blankRow({ stay: i + 1 < a.length ? DEFAULT_STAY : "" }));
      return b;
    });

  const schedProblems = sched ? scheduleProblems(sched) : [];
  const allProblems = [
    ...(isNew && !/^[A-Za-z0-9-]{2,20}$/.test(code.trim()) ? ["Code: 2 to 20 letters, numbers or dashes, e.g. LAH-DIK."] : []),
    ...(isNew && name.trim().length < 3 ? ["Fill in the route name."] : []),
    ...(isNew && distance !== "" && !(Number(distance) > 0) ? ["Distance must be a number of km."] : []),
    ...problems,
    ...schedProblems,
    ...(wantReturn && !/^[A-Za-z0-9-]{2,20}$/.test(retCode.trim()) ? ["Return route code: 2 to 20 letters, numbers or dashes, e.g. DIK-LAH."] : []),
    ...(wantReturn && retCode.trim() && retCode.trim().toUpperCase() === code.trim().toUpperCase() ? ["The return route needs its own code."] : []),
    ...(wantReturn && retName.trim().length < 3 ? ["Fill in the return route's name."] : []),
  ];

  async function save() {
    setTried(true);
    if (allProblems.length) return;
    setBusy(true);
    if (isNew) {
      let made = null;
      const ok = await act(async () => {
        made = await adminApi.createRoute({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          ...(distance !== "" ? { distanceKm: Number(distance) } : {}),
          stops,
          ...(sched ? { schedules: scheduleBody(sched) } : {}),
          ...(backStops
            ? {
                returnRoute: {
                  code: retCode.trim().toUpperCase(),
                  name: retName.trim(),
                  ...(distance !== "" ? { distanceKm: Number(distance) } : {}),
                  stops: backStops,
                },
              }
            : {}),
        });
      });
      setBusy(false);
      if (!ok) return;
      const n = made?.schedules?.length ?? 0;
      const back = made?.returnRoute;
      toast(back ? "Route and return route created" : "Route created", {
        body: `${back ? `${made.data.code} and ${back.code} created. ` : ""}${n ? `${n} schedule${n === 1 ? "" : "s"} created (${made.schedules.map((s) => s.departureTime.slice(0, 5)).join(", ")}). ` : ""}Set ${back ? "their" : "its"} fares on the Fares page before selling tickets.`,
        duration: back ? 10000 : 8000,
      });
      onSaved();
      onClose();
      return;
    }
    // Saved route: the server asks first when fares would be deleted or booked tickets would show new times.
    let declined = false;
    let res = null;
    const ok = await act(async () => {
      let flags = {};
      for (let tries = 0; tries < 4; tries++) {
        try {
          res = await adminApi.replaceStops(route.id, stops, flags);
          return;
        } catch (e) {
          if (e?.code === "FARES_WOULD_BE_DELETED") {
            if (!(await ask("Delete this route's fares?", e.message, { confirm: "Save stops and delete fares" }))) {
              declined = true;
              return;
            }
            flags = { ...flags, deleteFares: true };
          } else if (e?.code === "TIMES_CHANGE_BOOKED") {
            if (!(await ask("Change the times of booked tickets?", e.message, { confirm: "Save the new times", danger: false }))) {
              declined = true;
              return;
            }
            flags = { ...flags, confirmTimesChange: true };
          } else if (e?.code === "STOPS_CHANGE_BOOKED") {
            if (!(await ask("Change the stops of a route with bookings?", e.message, { confirm: "Save the stops", danger: false }))) {
              declined = true;
              return;
            }
            flags = { ...flags, confirmStopsChange: true };
          } else throw e;
        }
      }
    });
    setBusy(false);
    if (!ok || declined) return;
    // A new stop needs its fares before it can be sold: say so.
    const addedStops = res?.added ?? [];
    toast("Stops saved", {
      body: addedStops.length
        ? `The route's fares are kept. Set the fares for ${addedStops.join(", ")} on the Fares page: until then it cannot be sold.`
        : res?.inPlace ? "The route's fares are kept." : "",
      duration: addedStops.length ? 9000 : 4000,
    });
    onSaved();
    onClose();
  }

  const cell = "border-b border-neutral-200 px-2 py-1.5 align-middle";
  const errCls = "border-red-600";
  return (
    <Modal size="xl" title={title} onClose={onClose}>
      {isNew ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_10rem_9rem]">
          <div>
            <Label htmlFor="r-name">Route name *</Label>
            <Input id="r-name" placeholder="Lahore to Dera Ismail Khan" value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} />
          </div>
          <div>
            <Label htmlFor="r-code">Code *</Label>
            <Input id="r-code" placeholder="LAH-DIK" value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setCodeTouched(true); }} />
          </div>
          <div>
            <Label htmlFor="r-km">Distance (one way)</Label>
            <Input id="r-km" type="number" min={1} placeholder="km" value={distance} onChange={(e) => setDistance(e.target.value)} />
          </div>
        </div>
      ) : null}
      {sameRoute && (
        <p role="note" className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          A route with these stops in this order already exists: <b>{sameRoute.code}</b> · {sameRoute.name}
          {sameRoute.isActive ? "" : " (not active)"}. Saving makes a second one.
        </p>
      )}
      {!isNew && (
        <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Changing travel times, stays, km or Boards / Drops keeps the fares, and works after tickets are sold (booked tickets show the new times).
          New stops can be added anywhere after the first stop, also after tickets are sold: sold tickets and fares stay, and the new stop
          needs its own fares. A stop can be removed only if nothing was ever sold there. Changing the first stop or the order of the
          stops is only possible while the route has no bookings.
        </p>
      )}

      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="r-start">Show times for a bus leaving at</Label>
          <Input id="r-start" type="time" className="w-36" value={start} onChange={(e) => setStart(e.target.value || "00:00")} />
        </div>
        {times.length > 0 && (
          <div className="flex flex-wrap gap-1 pb-1 text-sm">
            <span className="self-center text-mute">This route's schedules:</span>
            {times.map((t) => (
              <Btn key={t} small kind={t === start ? "primary" : "ghost"} onClick={() => setStart(t)}>{t}</Btn>
            ))}
          </div>
        )}
        <label className="ml-auto flex items-center gap-1 pb-2 text-sm">
          <input type="checkbox" className="accent-black" checked={more} onChange={(e) => setMore(e.target.checked)} />
          More (km, Boards / Drops)
        </label>
      </div>
      <p className="mb-2 text-sm text-mute">
        Type each stop's <b>travel time to the next stop</b> and its <b>stay</b> as h:mm (2:15, 0:10). Arrival and departure times are worked out for you.
      </p>

      <div className="overflow-x-auto rounded-xl border-2 border-black">
        <table className="w-full min-w-[46rem] text-sm">
          <thead className="bg-neutral-100 text-left text-xs font-bold uppercase tracking-wide text-neutral-700">
            <tr>
              <th className={cell}>#</th>
              <th className={cell}>Stop</th>
              <th className={cell}>Arrival</th>
              <th className={cell}>Departure</th>
              <th className={cell}>Travel time to next</th>
              <th className={cell}>Stay</th>
              {more && <th className={cell}>Km</th>}
              {more && <th className={cell}>Passengers</th>}
              <th className={cell}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const o = out[i];
              return (
                  <tr key={r.key}>
                    <td className={`${cell} text-center font-bold`}>{i}</td>
                    <td className={`${cell} min-w-[14rem]`}>
                      <Select aria-label={`Stop ${i} terminal`} value={r.terminalId} options={opts}
                        onChange={(e) => {
                          const v = e.target.value;
                          // A qasba is a short stop: the usual 0:10 stay is cleared (it can still be typed in).
                          update((a) => a.map((x, j) => (j === i ? { ...x, terminalId: v, stay: isQasba(v) && x.stay === DEFAULT_STAY ? "" : x.stay } : x)));
                        }}
                        className={tried && !r.terminalId ? errCls : ""} />
                    </td>
                    <td className={`${cell} whitespace-nowrap font-mono`} data-testid={`arr-${i}`}>{i === 0 ? "–" : o.arrive === null ? "?" : clockAt(startMin, o.arrive)}</td>
                    <td className={`${cell} whitespace-nowrap font-mono`} data-testid={`dep-${i}`}>{i === last ? "–" : o.leave === null ? "?" : clockAt(startMin, o.leave)}</td>
                    <td className={cell}>
                      {i < last && (
                        <>
                          <Input aria-label={`Stop ${i} travel time to next`} inputMode="numeric" placeholder="2:15" className={`w-24 ${(tried || r.travel) && o.travelErr ? errCls : ""}`}
                            value={r.travel} onChange={(e) => set(i, "travel", e.target.value)} />
                          {(tried || r.travel) && o.travelErr && <span className="mt-0.5 block text-xs text-red-700">{o.travelErr}</span>}
                        </>
                      )}
                    </td>
                    <td className={cell}>
                      {i > 0 && i < last && (
                        <>
                          <Input aria-label={`Stop ${i} stay`} inputMode="numeric" placeholder="0:10" className={`w-20 ${o.stayErr ? errCls : ""}`}
                            value={r.stay} onChange={(e) => set(i, "stay", e.target.value)} />
                          {o.stayErr && <span className="mt-0.5 block text-xs text-red-700">{o.stayErr}</span>}
                        </>
                      )}
                    </td>
                    {more && (
                      <td className={cell}>
                        <Input aria-label={`Stop ${i} km from first stop`} type="number" min={0} className="w-20" value={r.km} onChange={(e) => set(i, "km", e.target.value)} />
                      </td>
                    )}
                    {more && (
                      <td className={`${cell} whitespace-nowrap`}>
                        {isQasba(r.terminalId) ? (
                          <span className="text-xs" title="A qasba has no counter: tickets are sold to it, and the conductor adds passengers picked up there.">Drops only (qasba)</span>
                        ) : (
                          <>
                            <label className="mr-2 inline-flex items-center gap-1"><input type="checkbox" className="accent-black" checked={r.boards} onChange={(e) => set(i, "boards", e.target.checked)} />Boards</label>
                            <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-black" checked={r.drops} onChange={(e) => set(i, "drops", e.target.checked)} />Drops</label>
                          </>
                        )}
                      </td>
                    )}
                    <td className={`${cell} whitespace-nowrap`}>
                      <div className="flex gap-1">
                        <Btn small disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move stop ${i} up`}>↑</Btn>
                        <Btn small disabled={i === last} onClick={() => move(i, 1)} aria-label={`Move stop ${i} down`}>↓</Btn>
                        <Btn small onClick={() => insertAfter(i)} aria-label={`Add a stop after stop ${i}`} title="Add a stop after this one">+</Btn>
                        <Btn small kind="danger" disabled={rows.length <= 2} onClick={() => remove(i)} aria-label={`Remove stop ${i}`}>✕</Btn>
                      </div>
                    </td>
                  </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Btn onClick={() => insertAfter(last)}>+ Add stop at the end</Btn>
        <span className="text-sm">
          Total journey: <b data-testid="total">{total === null ? "–" : hm(total)}</b>
          {total !== null && <> · arrives {clockAt(startMin, total)}</>}
        </span>
      </div>

      {isNew && (
        <div className="mt-4 rounded-xl border border-neutral-300 p-3">
          <label className="flex items-center gap-2 font-semibold">
            <input id="r-sched" type="checkbox" className="accent-black" checked={Boolean(sched)}
              onChange={(e) => setSched(e.target.checked ? blankSchedules(start) : null)} />
            Also create schedules (the departure times of this route)
          </label>
          {sched && <ScheduleFields sched={sched} setSched={setSched} buses={buses.data} />}
        </div>
      )}

      {isNew && (
        <div className="mt-4 rounded-xl border border-neutral-300 p-3" data-testid="return-box">
          <label className="flex items-center gap-2 font-semibold">
            <input id="r-return" type="checkbox" className="accent-black" checked={wantReturn} disabled={Boolean(sameReturn)}
              onChange={(e) => setWithReturn(e.target.checked)} />
            Also create the return route{origin && dest ? ` (${dest.cityName} to ${origin.cityName})` : ""}
          </label>
          {sameReturn ? (
            <p className="mt-1 text-sm text-mute">
              The return route already exists: <b>{sameReturn.code}</b> · {sameReturn.name}{sameReturn.isActive ? "" : " (not active)"}.
            </p>
          ) : wantReturn ? (
            <div className="mt-3 grid gap-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                <div>
                  <Label htmlFor="r-ret-name">Return route name *</Label>
                  <Input id="r-ret-name" value={retName} onChange={(e) => { setRetName(e.target.value); setRetNameTouched(true); }} />
                </div>
                <div>
                  <Label htmlFor="r-ret-code">Return code *</Label>
                  <Input id="r-ret-code" value={retCode} onChange={(e) => { setRetCode(e.target.value.toUpperCase()); setRetCodeTouched(true); }} />
                </div>
              </div>
              {backStops ? (
                <p className="text-sm" data-testid="return-stops">
                  {backStops.map((s, i) => {
                    const t = byId.get(String(s.terminalId));
                    const prev = backStops[i - 1];
                    const travel = prev ? s.minutesFromOrigin - s.stayMinutes - prev.minutesFromOrigin : 0;
                    return (
                      <span key={s.terminalId}>
                        {i > 0 && <span className="text-mute"> — {fmtDur(travel)} → </span>}
                        <b>{t?.cityName ?? "?"}</b>
                        {s.stayMinutes > 0 && <span className="text-mute"> (stay {fmtDur(s.stayMinutes)})</span>}
                      </span>
                    );
                  })}
                  <span className="text-mute"> · total {hm(backStops[backStops.length - 1].minutesFromOrigin)}</span>
                </p>
              ) : (
                <p className="text-sm text-mute">Fill in the stops above and the return route is worked out from them.</p>
              )}
              <p className="text-xs text-mute">
                The same stops the other way, with the same travel times, stays and km{more ? ", and Boards / Drops swapped" : ""}. Both routes are
                saved together. Its fares are set on the Fares page{sched ? "; the schedules above are for this route only" : ""}.
              </p>
            </div>
          ) : null}
        </div>
      )}

      {tried && allProblems.length > 0 && (
        <ul role="alert" className="mt-3 list-disc rounded-xl border-2 border-red-600 bg-red-50 p-3 pl-7 text-sm text-red-800">
          {allProblems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Btn kind="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : isNew ? "Create route" : "Save stops & times"}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {!isNew && onSchedulesAdded && (
          <Btn className="sm:ml-auto" onClick={async () => {
            // A route that already has schedules: say which, and ask before adding more.
            if (schedules.length && !(await ask(
              `This route already has ${schedules.length} schedule${schedules.length === 1 ? "" : "s"}`,
              <>
                {[...schedules].sort((a, b) => a.departureTime.localeCompare(b.departureTime)).map((s) => (
                  <span key={s.id} className="block font-semibold">{scheduleLine(s)}</span>
                ))}
                <span className="mt-2 block">Do you still want to add more?</span>
              </>,
              { danger: false, confirm: "Yes, add more" },
            ))) return;
            setAdding(true);
          }} title="Departure times for this route, as on New route">Add schedules</Btn>
        )}
        {!isNew && onMakeReturn && (
          <Btn className={onSchedulesAdded ? "" : "sm:ml-auto"} onClick={onMakeReturn} title="A new route with these saved stops the other way">Make return route</Btn>
        )}
      </div>
      {adding && (
        <AddSchedules route={route} existing={schedules} start={start}
          onClose={() => setAdding(false)}
          onAdded={(made) => { setAdding(false); onSchedulesAdded(made); }} />
      )}
      {askNode}
    </Modal>
  );
}

/* ------------------------------------------------------------------ schedules (New route and Add schedules) */

/** The schedule form's starting values: one departure time, every day, from today. */
const blankSchedules = (time) => ({ times: [time], busClass: "executive", defaultBusId: "", days: [1, 2, 3, 4, 5, 6, 7], from: pkDate() });

/** What stops the schedules being saved, in plain words. */
function scheduleProblems(sched) {
  const p = [];
  if (!sched.times.length || sched.times.some((t) => !/^\d{2}:\d{2}$/.test(t))) p.push("Fill in every departure time, or remove it.");
  if (!sched.days.length) p.push("Choose at least one day the schedules run.");
  return p;
}

/** The form's values as the server takes them (New route's "schedules", and Add schedules). */
const scheduleBody = (sched) => ({
  times: sched.times,
  busClass: sched.busClass,
  ...(sched.defaultBusId ? { defaultBusId: Number(sched.defaultBusId) } : {}),
  daysOfWeek: sched.days,
  effectiveFrom: sched.from || undefined,
});

/** "06:00 · every day · bus CAV 5085" (or "Mon, Wed · no bus yet · not active"). */
function scheduleLine(s) {
  const days = s.daysOfWeek?.length === 7 ? "every day" : (s.daysOfWeek ?? []).map((d) => DAYS[d - 1]).join(", ");
  return `${s.departureTime.slice(0, 5)} · ${days} · ${s.defaultBus ? `bus ${s.defaultBus}` : "no bus yet"}${s.isActive === false ? " · not active" : ""}`;
}

/** Departure times, bus class, default bus, from date and days: the same fields on New route and Add schedules. */
/**
 * What the schedule form says when the class, or the default bus's class, has stop pairs with no fare on the route.
 * coverage: { pairs, missing: { class: [pair] } } of a saved route (none for a route not saved yet).
 */
function scheduleFareWarnings(sched, buses, coverage) {
  if (!coverage) return [];
  const say = (klass, what) => {
    const n = coverage.missing?.[klass]?.length ?? 0;
    if (!n) return null;
    return n >= coverage.pairs
      ? `This route has no ${klass} fare, so ${what} can't be sold. You can still save; then set the ${klass} fares on the Fares page.`
      : `${n} of ${coverage.pairs} stop pairs on this route have no ${klass} fare, so those seats on ${what} can't be sold. Set them on the Fares page.`;
  };
  const bus = (buses ?? []).find((b) => String(b.id) === String(sched.defaultBusId));
  return [
    say(sched.busClass, `${sched.busClass} buses`),
    bus && bus.busClass !== sched.busClass ? say(bus.busClass, `bus ${bus.registrationNo} (${bus.busClass})`) : null,
  ].filter(Boolean);
}

function ScheduleFields({ sched, setSched, buses, dupes = [], coverage = null }) {
  const fareWarnings = scheduleFareWarnings(sched, buses, coverage);
  return (
    <div className="mt-3 grid gap-3">
      <div>
        <Label>Departure times from the first stop</Label>
        <div className="flex flex-wrap items-center gap-2">
          {sched.times.map((t, k) => (
            <span key={k} className="flex items-center gap-1">
              <Input type="time" aria-label={`Departure time ${k + 1}`} className={`w-32 ${dupes.includes(t) ? "!border-amber-500" : ""}`} value={t}
                onChange={(e) => setSched((s) => ({ ...s, times: s.times.map((x, j) => (j === k ? e.target.value : x)) }))} />
              <Btn small kind="danger" disabled={sched.times.length <= 1} aria-label={`Remove departure time ${k + 1}`}
                onClick={() => setSched((s) => ({ ...s, times: s.times.filter((_, j) => j !== k) }))}>✕</Btn>
            </span>
          ))}
          <Btn small onClick={() => setSched((s) => ({ ...s, times: [...s.times, ""] }))}>+ Add time</Btn>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <Label htmlFor="r-class">Bus class</Label>
          <Select id="r-class" value={sched.busClass} options={BUS_CLASSES} onChange={(e) => setSched((s) => ({ ...s, busClass: e.target.value }))} />
        </div>
        <div>
          <Label htmlFor="r-bus">Default bus</Label>
          <Select id="r-bus" value={sched.defaultBusId} onChange={(e) => setSched((s) => ({ ...s, defaultBusId: e.target.value }))}
            options={[{ value: "", label: "None yet" }, ...(buses ?? []).filter((b) => b.isActive).map((b) => ({ value: b.id, label: `${b.registrationNo}${b.fleetNo ? ` (${b.fleetNo})` : ""} · ${b.busClass}` }))]} />
        </div>
        <div>
          <Label htmlFor="r-from">From date</Label>
          <Input id="r-from" type="date" value={sched.from} onChange={(e) => setSched((s) => ({ ...s, from: e.target.value }))} />
        </div>
      </div>
      {fareWarnings.map((w) => (
        <p key={w} role="status" className="rounded-lg border border-amber-500 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">⚠ {w}</p>
      ))}
      <div>
        <Label>Runs on</Label>
        <div className="flex flex-wrap gap-3 text-sm">
          {DAYS.map((d, k) => (
            <label key={d} className="flex items-center gap-1">
              <input type="checkbox" className="accent-black" checked={sched.days.includes(k + 1)}
                onChange={(e) => setSched((s) => ({ ...s, days: e.target.checked ? [...s.days, k + 1].sort() : s.days.filter((x) => x !== k + 1) }))} />
              {d}
            </label>
          ))}
        </div>
      </div>
      <p className="text-xs text-mute">Each time becomes a schedule. Create its trips afterwards on Schedules &amp; trips → Create trips (a default bus is needed for that).</p>
    </div>
  );
}

/**
 * "Add schedules" on a saved route: the New route schedule form on its own. A time the route already has is flagged
 * (two buses at the same time), and saving it asks first.
 */
function AddSchedules({ route, existing, start, onClose, onAdded }) {
  const buses = useLoad(() => adminApi.buses(), []);
  const coverage = useLoad(() => adminApi.fareCoverage(route.id), [route.id]); // missing fares per class, today
  const [sched, setSched] = useState(() => blankSchedules(start));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, askNode] = useConfirm();
  const have = new Set(existing.map((s) => s.departureTime.slice(0, 5)));
  const dupes = [...new Set(sched.times.filter((t) => have.has(t)))];
  const problems = scheduleProblems(sched);

  async function save() {
    setTried(true);
    if (problems.length) return;
    if (dupes.length && !(await ask(
      `${dupes.join(", ")} ${dupes.length === 1 ? "is" : "are"} already scheduled`,
      `This route already has a schedule at ${dupes.join(", ")}. Adding ${dupes.length === 1 ? "it" : "them"} again means two buses at the same time. Add anyway?`,
      { danger: false, confirm: "Yes, add anyway" },
    ))) return;
    setBusy(true);
    let made = null;
    const ok = await act(async () => {
      made = await adminApi.addRouteSchedules(route.id, scheduleBody(sched));
    });
    setBusy(false);
    if (!ok) return;
    toast(`${made.length} schedule${made.length === 1 ? "" : "s"} created`, {
      body: `${route.code}: ${made.map((s) => s.departureTime.slice(0, 5)).join(", ")}. Create their trips on Schedules & trips → Create trips.`,
      duration: 8000,
    });
    onAdded(made);
  }

  return (
    <Modal title={`Add schedules · ${route.name}`} onClose={onClose} wide>
      <div data-testid="add-schedules">
        {dupes.length > 0 && (
          <p role="note" className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
            <b>{dupes.join(", ")}</b> {dupes.length === 1 ? "already has" : "already have"} a schedule on this route: adding {dupes.length === 1 ? "it" : "them"} again means two buses at the same time.
          </p>
        )}
        <ScheduleFields sched={sched} setSched={setSched} buses={buses.data} dupes={dupes} coverage={coverage.data} />
        {tried && problems.length > 0 && (
          <ul role="alert" className="mt-3 list-disc rounded-xl border-2 border-red-600 bg-red-50 p-3 pl-7 text-sm text-red-800">
            {problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Btn kind="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Create schedules"}</Btn>
          <Btn onClick={onClose}>Cancel</Btn>
        </div>
      </div>
      {askNode}
    </Modal>
  );
}

/* ------------------------------------------------------------------ timetable */

/** Read-only timetable of a saved route, like the sheet, for each of its schedules' departure times. */
export function RouteTimetable({ route, schedules = [], onClose }) {
  const times = [...new Set(schedules.map((s) => s.departureTime.slice(0, 5)))].sort();
  const [start, setStart] = useState(times[0] ?? "06:00");
  const startMin = parseClock(start);
  const stops = route.stops ?? [];
  const last = stops.length - 1;
  const cell = "border-b border-neutral-200 px-3 py-1.5";
  return (
    <Modal wide title={`Timetable · ${route.name}`} onClose={onClose}>
      <div className="mb-3 flex flex-wrap items-end gap-3 text-sm">
        <span>Distance (one way): <b>{route.distanceKm ? `${Number(route.distanceKm)} km` : "–"}</b></span>
        <span>Journey: <b>{last > 0 ? hm(stops[last].minutesFromOrigin) : "–"}</b></span>
        <div className="ml-auto flex flex-wrap items-end gap-2">
          {times.map((t) => (
            <Btn key={t} small kind={t === start ? "primary" : "ghost"} onClick={() => setStart(t)}>{t}</Btn>
          ))}
          <div>
            <Label htmlFor="tt-start">Leaving at</Label>
            <Input id="tt-start" type="time" className="w-32" value={start} onChange={(e) => setStart(e.target.value || "00:00")} />
          </div>
        </div>
      </div>
      {!times.length && <p className="mb-2 text-sm text-mute">This route has no schedules yet: showing a bus leaving at the time above.</p>}
      <div className="overflow-x-auto rounded-xl border-2 border-black">
        <table className="w-full min-w-[34rem] text-sm">
          <thead className="bg-neutral-100 text-left text-xs font-bold uppercase tracking-wide text-neutral-700">
            <tr>
              <th className={cell}>#</th><th className={cell}>Stop</th><th className={cell}>Arrival</th><th className={cell}>Departure</th>
              <th className={cell}>Travel time to next</th><th className={cell}>Stay</th>
            </tr>
          </thead>
          <tbody>
            {stops.map((s, i) => {
              const stay = Number(s.stayMinutes ?? 0);
              const next = stops[i + 1];
              return (
                <tr key={s.id ?? i}>
                  <td className={`${cell} font-bold`}>{i}</td>
                  <td className={cell}>{s.cityName} <span className="text-mute">· {s.terminalName}</span></td>
                  <td className={`${cell} font-mono`}>{i === 0 ? "–" : clockAt(startMin, s.minutesFromOrigin - stay)}</td>
                  <td className={`${cell} font-mono`}>{i === last ? "–" : clockAt(startMin, s.minutesFromOrigin)}</td>
                  <td className={`${cell} font-mono`}>{next ? fmtDur(next.minutesFromOrigin - Number(next.stayMinutes ?? 0) - s.minutesFromOrigin) : "–"}</td>
                  <td className={`${cell} font-mono`}>{i > 0 && i < last ? fmtDur(stay) : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
