/**
 * Conductor screen (/admin/conductor), made for a phone:
 *   1. Enter the voucher number from the counter slip.
 *   2. See the bus live: every seat (taken or empty), passengers with their destination. Refreshes every 30 s.
 *   3. Tap an empty seat to book a road passenger (fare collected, or free). The seat is then taken for every
 *      later terminal, so it cannot be sold twice.
 *   4. Boarding check: when a terminal generates its voucher, its paid passengers are marked boarded (green dot).
 *      The conductor walks the bus; a seat that is empty but should have someone is tapped and marked "did not
 *      travel" (red dot): the seat is then free for the terminals ahead. Grey dot = boards at a later terminal.
 *      A wrong mark can be undone while the seat has not been sold again.
 *   5. Extra load paid on the bus, for road passengers only (an LD slip on their booking; the cash stays with him).
 *      Right after a road passenger is booked their seat opens, so the load can be added in the same go.
 *      Passengers from a terminal pay for extra load at the counter.
 * Only the trip's conductor (or its stand-in) can open it; managers and admins can open any trip.
 */
import { CnicInput, PhoneInput, phoneMessage } from "../../components/PatternFields";
import { CNIC_MESSAGES, cnicProblem, formatCnic } from "../../lib/cnic";
import { nameMessage } from "../../lib/name";
import { useCallback, useEffect, useState } from "react";
import { adminApi } from "../api";
import { act, Badge, Btn, ErrorNote, Input, Label, Modal, Page, Section, Select, StatusBadge } from "../ui";
import { departure, money } from "../../report/format";
import { aisleIndex } from "../../booking/seatRules";
import { SteeringIcon } from "../../booking/SeatMap";
import { LoadForm, LoadSlipList, useCanCancelSlip } from "./LoadSlips";

const KEY = "nk-conductor-voucher";
const remembered = () => {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};
const remember = (no) => {
  try {
    localStorage.setItem(KEY, no);
  } catch {
    // storage blocked: the conductor types the number again next time
  }
};

/** The boarding dot in a seat's corner: green boarded, red did not travel (seat free), blue got off at a qasba
 *  (seat free), grey not boarded yet. */
const DOT = {
  boarded: { cls: "bg-green-600", label: "boarded" },
  no_show: { cls: "bg-red-600", label: "did not travel, seat free" },
  dropped_off: { cls: "bg-blue-600", label: "got off at a qasba, seat free" },
  waiting: { cls: "bg-neutral-400", label: "not boarded yet" },
};
/** An empty seat freed twice (did not travel, then got off): the later of the two. */
const freedOf = (s) => {
  if (s.noShow && s.gotOff) return new Date(s.gotOff.freedAt) >= new Date(s.noShow.freedAt) ? s.gotOff : s.noShow;
  return s.gotOff ?? s.noShow ?? null;
};
const dotOf = (s) => (s.passenger ? s.passenger.boarding : freedOf(s)?.boarding ?? null);

function DotLegend() {
  return (
    <p className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {Object.entries(DOT).map(([k, d]) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className={`h-2.5 w-2.5 rounded-full ${d.cls}`} aria-hidden />
          {d.label}
        </span>
      ))}
    </p>
  );
}

/** Seat grid in bus order, with an aisle gap in the middle. */
function SeatMap({ seats, onSeat }) {
  const decks = [...new Set(seats.map((s) => s.deck))];
  return decks.map((deck) => {
    const list = seats.filter((s) => s.deck === deck);
    const maxCol = Math.max(...list.map((s) => s.colNo));
    // The same aisle rule as the website seat map (an empty column on the fleet layouts: nothing extra to draw).
    const a = aisleIndex(list.map((s) => ({ row: s.rowNo, col: s.colNo - 1, deck: s.deck })));
    const aisle = a >= 0 ? a + 1 : 0;
    const rows = [...new Set(list.map((s) => s.rowNo))].sort((a, b) => a - b);
    return (
      <div key={deck} data-ui="seatmap" className="mx-auto w-fit">
        {decks.length > 1 && <p className="mb-1 text-center text-xs font-bold">Deck {deck}</p>}
        <p className="mb-2 text-center text-xs font-bold tracking-widest text-neutral-500">▲ FRONT</p>
        <div className="grid gap-1.5">
          {rows.map((r) => (
            <div key={r} className="flex gap-1.5">
              {Array.from({ length: maxCol }, (_, i) => i + 1).map((c) => {
                const s = list.find((x) => x.rowNo === r && x.colNo === c);
                const gap = aisle && c === aisle + 1 ? <span key={`g${c}`} className="w-4" aria-hidden /> : null;
                if (!s) return [gap, <span key={c} className="h-14 w-14" aria-hidden />];
                if (s.kind === "driver")
                  return [gap, <span key={c} role="img" aria-label="Driver" title="Driver" className="flex h-14 w-14 items-center justify-center rounded-xl border-2 border-dashed border-neutral-400 text-neutral-500"><SteeringIcon className="h-7 w-7" /></span>];
                const p = s.passenger;
                const dot = DOT[dotOf(s)];
                const cls = !s.bookable
                  ? "border-neutral-300 bg-neutral-200 text-neutral-400"
                  : p
                    ? p.gender === "female" ? "border-pink-500 bg-pink-100 text-pink-950" : "border-sky-600 bg-sky-100 text-sky-950"
                    : "border-black bg-white text-black";
                return [
                  gap,
                  <button
                    key={c}
                    type="button"
                    disabled={!s.bookable}
                    onClick={() => onSeat(s)}
                    className={`relative flex h-14 w-14 flex-col items-center justify-center rounded-xl border-2 text-[11px] font-bold leading-tight ${cls}`}
                    aria-label={p ? `Seat ${s.seatNumber}: ${p.name} to ${p.to}, ${dot.label}` : `Seat ${s.seatNumber}: empty${dot ? ` (${dot.label})` : ""}`}
                  >
                    {dot && <span data-dot={dotOf(s)} className={`absolute right-1 top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white ${dot.cls}`} aria-hidden />}
                    <span>{s.seatNumber}</span>
                    {p ? <span className="w-full truncate px-0.5 font-semibold">{p.to}</span> : <span className="font-normal">{dotOf(s) === "dropped_off" ? "got off" : s.noShow ? "no-show" : "empty"}</span>}
                  </button>,
                ];
              })}
            </div>
          ))}
        </div>
      </div>
    );
  });
}

export function ConductorScreen() {
  const [no, setNo] = useState(remembered);
  const [openNo, setOpenNo] = useState("");
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [seat, setSeat] = useState(null); // seat being booked or looked at
  const [justBooked, setJustBooked] = useState(false); // seat opened straight after booking a road passenger

  const load = useCallback(async (n) => {
    setBusy(true);
    try {
      const d = await adminApi.conductorVoucher(n);
      setData(d);
      setErr("");
      setOpenNo(n);
      remember(n);
      setBusy(false);
      return d;
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
    return null;
  }, []);

  /** After a road passenger is booked: reload, then open their seat (extra load can be added there). */
  async function openBooked(seatId) {
    setSeat(null);
    const d = await load(openNo);
    const s = d?.seats.find((x) => x.seatId === seatId);
    if (s?.passenger) {
      setJustBooked(true);
      setSeat(s);
    }
  }

  // Live: refresh every 30 seconds while a trip is open and the screen is showing; at once when shown again.
  useEffect(() => {
    if (!openNo) return undefined;
    const tick = () => {
      if (!document.hidden) load(openNo);
    };
    const t = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [openNo, load]);

  const submit = (e) => {
    e.preventDefault();
    const n = no.replace(/\D/g, "");
    if (n.length !== 10) return setErr("Voucher numbers have 10 digits.");
    load(n);
  };

  const taken = data?.seats.filter((s) => s.passenger).length ?? 0;
  const bookable = data?.seats.filter((s) => s.bookable).length ?? 0;
  const free = data?.passengers.filter((p) => p.isFree && !["no_show", "dropped_off"].includes(p.status)).length ?? 0;
  const count = (k) => data?.passengers.filter((p) => p.boarding === k).length ?? 0;
  const byDest = data
    ? Object.entries(
        data.passengers
          .filter((p) => !["no_show", "dropped_off"].includes(p.status))
          .reduce((m, p) => ({ ...m, [p.to]: [...(m[p.to] ?? []), p] }), {}),
      )
    : [];

  return (
    <Page title="Conductor" intro="Enter the voucher number from the counter slip to see your bus live and add road passengers.">
      <Section>
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="grow">
            <Label htmlFor="c-no">Voucher number</Label>
            <Input id="c-no" inputMode="numeric" autoComplete="off" value={no} onChange={(e) => setNo(e.target.value)} placeholder="1000000001" />
          </div>
          <Btn kind="primary" type="submit" disabled={busy}>{busy ? "Opening…" : "Open"}</Btn>
          {data && <Btn onClick={() => load(openNo)} disabled={busy}>Refresh</Btn>}
        </form>
        <ErrorNote err={err} />
      </Section>

      {data && (
        <>
          <Section title={data.trip.routeName}>
            <p className="text-sm">
              Departed {departure(data.trip.departureAt)} · bus <b>{data.trip.busNo}</b> · driver {data.trip.driverName ?? "–"} · conductor {data.trip.conductorName ?? "–"} · <StatusBadge s={data.trip.status} />
            </p>
            {data.voucher.status === "replaced" && (
              <p className="mt-2 rounded-xl border border-amber-400 bg-amber-50 p-2 text-sm">
                This voucher was replaced{data.voucher.replacedByNo ? ` by ${data.voucher.replacedByNo}` : ""}. The trip below is still up to date.
              </p>
            )}
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-neutral-300 p-2"><p className="text-xs text-mute">On the bus</p><p className="text-2xl font-extrabold">{taken}</p></div>
              <div className="rounded-xl border border-neutral-300 p-2"><p className="text-xs text-mute">Empty seats</p><p className="text-2xl font-extrabold">{bookable - taken}</p></div>
              <div className="rounded-xl border border-neutral-300 p-2"><p className="text-xs text-mute">Free</p><p className="text-2xl font-extrabold">{free}</p></div>
            </div>
            <p className="mt-2 text-xs text-mute">
              Stops: {data.stops.map((s) => `${s.city}${s.isStopOnly ? " (qasba)" : ""}${s.voucherGenerated ? " ✓" : ""}`).join(" → ")} (✓ = voucher generated, booking closed there).
              Updated {new Date(data.loadedAt).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" })}, refreshes every 30 seconds.
            </p>
          </Section>

          <Section title="Seats">
            <p className="mb-2 text-sm text-mute">
              {data.roadBooking ? "Walk the bus: if a seat with a green dot is empty, tap it and mark the passenger as did not travel. Tap an empty seat to add a road passenger." : "Road passengers can be added once the first terminal has generated its voucher."}
            </p>
            <p className="mb-1 text-sm" data-testid="boarding-count">
              <b>{count("boarded")}</b> boarded · <b>{count("dropped_off")}</b> got off · <b>{count("no_show")}</b> did not travel · <b>{count("waiting")}</b> not boarded yet
            </p>
            <DotLegend />
            <SeatMap seats={data.seats} onSeat={setSeat} />
          </Section>

          <Section title="Passengers by destination">
            {byDest.length === 0 && <p className="text-sm text-mute">No passengers yet.</p>}
            {byDest.map(([dest, list]) => (
              <div key={dest} className="mb-3">
                <p className="font-bold">{dest} <span className="font-normal text-mute">· {list.length}</span></p>
                <ul className="mt-1 grid gap-1 text-sm">
                  {list.map((p) => {
                    const s = data.seats.find((x) => x.passenger?.ticketId === p.ticketId);
                    return (
                      <li key={p.ticketId} className="flex flex-wrap items-center gap-2">
                        <b className="w-10">{s?.seatNumber ?? "–"}</b>
                        <span>{p.name}</span>
                        <span className="text-mute">from {p.from}</span>
                        {p.isFree && <Badge tone="blue">free</Badge>}
                        {p.onRoad && <Badge>road</Badge>}
                        {!p.paid && <Badge tone="amber">not paid</Badge>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {data.passengers.some((p) => p.status === "no_show") && (
              <p className="mt-2 text-sm">
                <b>Did not travel:</b> {data.passengers.filter((p) => p.status === "no_show").map((p) => `${p.name}${p.noShowNote ? ` (${p.noShowNote})` : ""}`).join(", ")}
              </p>
            )}
            {data.passengers.some((p) => p.status === "dropped_off") && (
              <p className="mt-2 text-sm" data-testid="got-off-list">
                <b>Got off:</b> {data.passengers.filter((p) => p.status === "dropped_off").map((p) => `${p.name} at ${p.droppedAt}`).join(", ")}
              </p>
            )}
          </Section>
        </>
      )}

      {seat && data && (
        <SeatDialog
          key={`${seat.seatId}-${seat.passenger?.ticketId ?? "empty"}`}
          seat={seat}
          data={data}
          justBooked={justBooked}
          onClose={() => { setSeat(null); setJustBooked(false); }}
          onDone={() => { setSeat(null); setJustBooked(false); load(openNo); }}
          onBooked={openBooked}
          onRefresh={() => load(openNo)}
        />
      )}
    </Page>
  );
}

function SeatDialog({ seat, data, justBooked, onClose, onDone, onBooked, onRefresh }) {
  const p = seat.passenger;
  const [slips, setSlips] = useState(p?.loadSlips ?? []); // this booking's extra load slips
  const [savedSlip, setSavedSlip] = useState(null);
  const canCancel = useCanCancelSlip();
  const road = data.roadBooking;
  const [f, setF] = useState({ name: "", gender: "male", phone: "", cnic: "", destinationStopId: road?.destinations.at(-1)?.id ?? "", fare: "", free: false });
  const [note, setNote] = useState("Did not travel");
  const [sure, setSure] = useState(false); // ticked before "did not travel": one tap must not empty a seat
  const [offAt, setOffAt] = useState(p?.getOffStops?.at(-1)?.id ?? ""); // qasba where the passenger got off
  const [sureOff, setSureOff] = useState(false);
  const freed = freedOf(seat); // the last passenger who left this empty seat (did not travel / got off)
  const [busy, setBusy] = useState(false);
  const [triedRoad, setTriedRoad] = useState(false); // Book pressed: show the mobile number's message
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  async function book(e) {
    e.preventDefault();
    setTriedRoad(true);
    // The passenger's name: says exactly what is wrong (lib/name.js, same rule as the server).
    const nameIssue = nameMessage(f.name, { missing: "Enter the passenger's name." });
    if (nameIssue) return act(() => Promise.reject(new Error(`Name: ${nameIssue}`)));
    const phoneIssue = phoneMessage(f.phone, { required: true });
    if (phoneIssue) return act(() => Promise.reject(new Error(`Mobile number: ${phoneIssue}`)));
    const cnicIssue = cnicProblem(f.cnic);
    if (cnicIssue) return act(() => Promise.reject(new Error(`CNIC: ${CNIC_MESSAGES[cnicIssue].en}`)));
    setBusy(true);
    const body = {
      seatId: seat.seatId,
      cnic: formatCnic(f.cnic),
      name: f.name.trim(),
      gender: f.gender,
      destinationStopId: Number(f.destinationStopId),
      fare: f.free ? 0 : Math.max(0, Math.round(Number(f.fare)) || 0),
      free: f.free,
      phone: f.phone.trim(),
    };
    const ok = await act(() => adminApi.conductorAddPassenger(data.trip.id, body), `Seat ${seat.seatNumber} booked`, f.free ? "Travelling free." : `Fare Rs ${money(body.fare)} collected.`);
    setBusy(false);
    if (ok) onBooked(seat.seatId);
  }
  async function noShow(e) {
    e.preventDefault();
    setBusy(true);
    const ok = await act(() => adminApi.conductorNoShow(p.ticketId, note.trim()), "Marked as not travelled", `Seat ${seat.seatNumber} is now free for the terminals ahead.`);
    setBusy(false);
    if (ok) onDone();
  }
  async function undoNoShow() {
    setBusy(true);
    const ok = await act(() => adminApi.conductorTravelled(seat.noShow.ticketId), "Marked as on the bus", `${seat.noShow.name} is back on seat ${seat.seatNumber}.`);
    setBusy(false);
    if (ok) onDone();
  }
  async function gotOff(e) {
    e.preventDefault();
    const at = p.getOffStops.find((x) => String(x.id) === String(offAt));
    if (!at) return;
    setBusy(true);
    const ok = await act(() => adminApi.conductorGotOff(p.ticketId, at.id), `Got off at ${at.city}`, `Seat ${seat.seatNumber} is now free for road passengers and the terminals ahead.`);
    setBusy(false);
    if (ok) onDone();
  }
  async function undoGotOff() {
    setBusy(true);
    const ok = await act(() => adminApi.conductorBackOn(seat.gotOff.ticketId), "Marked as on the bus", `${seat.gotOff.name} is back on seat ${seat.seatNumber}.`);
    setBusy(false);
    if (ok) onDone();
  }

  if (p)
    return (
      <Modal title={`Seat ${seat.seatNumber}`} onClose={onClose}>
        {justBooked && (
          <p className="mb-3 rounded-xl border-2 border-green-600 bg-green-50 p-2 text-sm text-green-900" role="status" data-testid="just-booked">
            Seat {seat.seatNumber} booked.{p.canAddLoad ? " If the passenger has extra luggage, add it below; otherwise close." : ""}
          </p>
        )}
        <p className="text-lg font-bold">{p.name}</p>
        <p className="text-sm">
          {p.from} → {p.to} · {p.isFree ? "free" : `Rs ${money(p.fare)}`}{p.phone ? ` · ${p.phone}` : ""}{p.onRoad ? " · road passenger" : ""} · booking {p.pnr}
        </p>
        <p className="mt-2 flex items-center gap-2 text-sm font-semibold">
          <span className={`h-2.5 w-2.5 rounded-full ${DOT[p.boarding].cls}`} aria-hidden />
          {p.boarding === "boarded" ? "Boarded" : p.boardsLater ? `Boards at ${p.from}` : "Not boarded yet"}
        </p>
        {seat.noShow && <p className="mt-2 rounded-xl bg-neutral-100 p-2 text-sm">Booked earlier by {seat.noShow.name}, who did not travel.</p>}
        {seat.gotOff && <p className="mt-2 rounded-xl bg-neutral-100 p-2 text-sm">Earlier on this seat: {seat.gotOff.name}, who got off at {seat.gotOff.droppedAt}.</p>}
        {p.paid && !p.canMarkNoShow && p.boardsLater && (
          <p className="mt-3 text-sm text-mute">You can mark this passenger as did not travel once the bus has left {p.from} (its voucher is generated).</p>
        )}
        {p.canMarkNoShow && (
          <form onSubmit={noShow} className="mt-4 grid gap-2 rounded-xl border border-neutral-300 p-3">
            <Label htmlFor="ns-note">Passenger did not travel? Note</Label>
            <Input id="ns-note" required minLength={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
            <p className="text-xs text-mute">Seat {seat.seatNumber} will be opened for sale at the terminals ahead and for road passengers. The fare is not refunded and stays in the accounts.</p>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="h-5 w-5 accent-black" checked={sure} onChange={(e) => setSure(e.target.checked)} />
              Yes, {p.name} did not travel
            </label>
            <Btn kind="danger" type="submit" disabled={busy || !sure}>Mark as did not travel</Btn>
          </form>
        )}
        {p.getOffStops?.length > 0 && (
          <form onSubmit={gotOff} className="mt-4 grid gap-2 rounded-xl border border-blue-600 p-3" data-testid="got-off-form">
            <Label htmlFor="go-at">Got off at a qasba</Label>
            <Select id="go-at" value={offAt} onChange={(e) => setOffAt(e.target.value)} options={p.getOffStops.map((x) => ({ value: x.id, label: x.city }))} />
            <p className="text-xs text-mute">Seat {seat.seatNumber} will be opened for road passengers and the terminals ahead. Getting off early is the passenger's choice: the fare is not refunded.</p>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="h-5 w-5 accent-black" checked={sureOff} onChange={(e) => setSureOff(e.target.checked)} />
              Yes, {p.name} got off
            </label>
            <Btn kind="primary" type="submit" disabled={busy || !sureOff || !offAt}>Mark as got off</Btn>
          </form>
        )}
        {(p.canAddLoad || slips.length > 0) && (
          <div className="mt-4 grid gap-3">
            <h3 className="font-bold">Extra load · booking {p.pnr}</h3>
            {savedSlip && (
              <p className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-green-600 bg-green-50 p-3 text-sm text-green-900" role="status">
                <span>Saved <b className="font-mono">{savedSlip.slipNo}</b>: Rs {money(savedSlip.amount)}.</span>
                <a className="btn btn-gold !min-h-9 !px-3 !py-1 text-sm" href={`/admin/load-slip/${savedSlip.id}`} target="_blank" rel="noreferrer">Print slip</a>
              </p>
            )}
            <LoadSlipList slips={slips} canCancel={canCancel} onChanged={onDone} empty="No extra load on this booking yet." />
            {p.canAddLoad && (
              <LoadForm
                idPrefix="cl"
                submitLabel="Save slip"
                onSave={async (body) => {
                  const s = await adminApi.conductorAddLoad(p.ticketId, body);
                  setSlips((x) => [...x, s]);
                  setSavedSlip(s);
                  onRefresh?.();
                }}
              />
            )}
          </div>
        )}
      </Modal>
    );

  return (
    <Modal title={`Seat ${seat.seatNumber}: road passenger`} onClose={onClose}>
      {freed === seat.gotOff && seat.gotOff?.canUndo && (
        <div className="mb-4 grid gap-2 rounded-xl border-2 border-blue-600 p-3" data-testid="undo-got-off">
          <p className="text-sm">
            <b>{seat.gotOff.name}</b> ({seat.gotOff.from} → {seat.gotOff.to}) got off at {seat.gotOff.droppedAt}.
          </p>
          <Btn onClick={undoGotOff} disabled={busy}>Got off by mistake (undo)</Btn>
        </div>
      )}
      {freed === seat.noShow && seat.noShow?.canUndo && (
        <div className="mb-4 grid gap-2 rounded-xl border-2 border-red-600 p-3" data-testid="undo-no-show">
          <p className="text-sm">
            <b>{seat.noShow.name}</b> ({seat.noShow.from} → {seat.noShow.to}) was marked as did not travel{seat.noShow.noShowNote ? `: ${seat.noShow.noShowNote}` : ""}.
          </p>
          <Btn onClick={undoNoShow} disabled={busy}>Passenger is on the bus (undo)</Btn>
        </div>
      )}
      {!road ? (
        <p>Road passengers can be added once the first terminal has generated its voucher.</p>
      ) : (
        <form onSubmit={book} className="grid gap-3">
          {seat.noShow && !seat.noShow.canUndo && <p className="rounded-xl bg-neutral-100 p-2 text-sm">{seat.noShow.name} booked this seat but did not travel.</p>}
          {seat.gotOff && !seat.gotOff.canUndo && <p className="rounded-xl bg-neutral-100 p-2 text-sm">{seat.gotOff.name} got off at {seat.gotOff.droppedAt}.</p>}
          <p className="text-sm text-mute">Boarding after {road.fromCity}.</p>
          <div>
            <Label htmlFor="rp-name">Name *</Label>
            <Input id="rp-name" required minLength={2} maxLength={120} value={f.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="rp-g">Gender *</Label>
              <Select id="rp-g" value={f.gender} onChange={(e) => set("gender", e.target.value)} options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]} />
            </div>
            <div>
              <Label htmlFor="rp-to">Going to *</Label>
              <Select id="rp-to" required value={f.destinationStopId} onChange={(e) => set("destinationStopId", e.target.value)} options={road.destinations.map((d) => ({ value: d.id, label: d.city }))} />
            </div>
          </div>
          <div>
            <Label htmlFor="rp-ph">Mobile number *</Label>
            <PhoneInput id="rp-ph" required className="w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm text-black" value={f.phone} onChange={(x) => set("phone", x)} showErrors={triedRoad} />
          </div>
          <div>
            <Label htmlFor="rp-cnic">CNIC *</Label>
            <CnicInput id="rp-cnic" required className="w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm text-black" value={f.cnic} onChange={(x) => set("cnic", x)} showErrors={triedRoad} />
          </div>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="h-5 w-5 accent-black" checked={f.free} onChange={(e) => set("free", e.target.checked)} />
            Travels free
          </label>
          {!f.free && (
            <div>
              <Label htmlFor="rp-fare">Fare collected (Rs) *</Label>
              <Input id="rp-fare" required type="number" min="1" step="1" inputMode="numeric" value={f.fare} onChange={(e) => set("fare", e.target.value)} />
            </div>
          )}
          <p className="text-xs text-mute">A male and a female passenger from different bookings cannot sit side by side; the system checks this.</p>
          <div className="flex gap-2">
            <Btn kind="primary" type="submit" disabled={busy}>{busy ? "Booking…" : "Book seat"}</Btn>
            <Btn onClick={onClose}>Cancel</Btn>
          </div>
        </form>
      )}
    </Modal>
  );
}
