/** Fleet and places: buses, drivers, seat layouts (read-only), cities and terminals used by booking. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { adminApi } from "../api";
import { act, Badge, Btn, DeleteBtn, ErrorNote, fmtD, fmtT, Modal, Page, Section, Select, StatusBadge, Table, useDelete, useForm, useLoad } from "../ui";

/** What every Delete window here says: a record that was used is kept, for its history. */
const ONLY_UNUSED = 'Only possible while nothing uses it (no trips, bookings or reports). If it has been used you will be told what uses it: untick "Active" in Edit instead.';
import { BUS_CLASSES } from "./Network";
import { useEmployeeEditor } from "./employeeEditor";
import { CnicMissing } from "./Employees";

/** Shown when no active designation is used for the driver / conductor dropdown, so the Add button cannot work. */
const NoDesignation = ({ what }) => (
  <p role="alert" className="mb-3 rounded-xl border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
    No active designation is used for the {what} dropdown, so a {what} cannot be added here. Check Fleet &amp; people → <Link to="/admin/employee-lists" className="font-semibold underline">Employee lists</Link> → Designations.
  </p>
);

/** Who the bus belongs to: New Khan's own, or run on commission. */
const OWNERSHIP = [
  { value: "owned", label: "Owned" },
  { value: "commissioned", label: "Commissioned" },
];
const ownershipLabel = (v) => OWNERSHIP.find((o) => o.value === v)?.label ?? "–";

const AMENITIES = ["ac", "wifi", "charging", "snacks", "lcd", "washroom", "blanket", "water", "gps"].map((a) => ({ value: a, label: a }));

/* ------------------------------------------------------------------ buses */

const WEEKDAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const daysText = (d) => (d?.length === 7 ? "every day" : (d ?? []).map((n) => WEEKDAYS[n]).join(", "));

/**
 * "Replace this bus": its upcoming trips (and schedules) move to another bus with the same seat layout and class,
 * in one go. Trips with a voucher, or a confirmed trip the new bus is already busy at, are skipped and listed.
 */
function ReplaceBus({ bus, u, buses, movable, result, setResult, onReplaced }) {
  const [to, setTo] = useState("");
  const [withSchedules, setWithSchedules] = useState(true);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const choices = (buses ?? []).filter((b) => b.id !== bus.id && b.isActive && b.layoutId === bus.layoutId && b.busClass === bus.busClass);
  const target = choices.find((b) => String(b.id) === to);
  const what = [u.upcomingTotal ? `${u.upcomingTotal} upcoming ${u.upcomingTotal === 1 ? "trip" : "trips"}` : "", withSchedules && u.schedules.length ? `${u.schedules.length} ${u.schedules.length === 1 ? "schedule" : "schedules"}` : ""].filter(Boolean).join(" and ");
  const run = async () => {
    setBusy(true);
    let r = null;
    await act(async () => {
      r = await adminApi.replaceBus(bus.id, { newBusId: target.id, schedules: withSchedules });
    }); // no toast: the box below says what moved and what did not
    setBusy(false);
    setAsking(false);
    if (r) {
      setResult(r);
      setTo("");
      onReplaced();
    }
  };
  return (
    <section className="rounded-xl border-2 border-black p-3" data-testid="replace-bus">
      <h3 className="font-bold">Replace this bus</h3>
      {result && (
        <div className="mt-2 rounded-lg bg-neutral-100 p-2" data-testid="replace-result">
          <p>
            Moved {result.moved} {result.moved === 1 ? "trip" : "trips"}
            {result.schedulesChanged ? ` and ${result.schedulesChanged} ${result.schedulesChanged === 1 ? "schedule" : "schedules"}` : ""} to bus <b>{result.newBusNo}</b>.
          </p>
          {result.skipped.length > 0 && (
            <>
              <p className="mt-1 font-semibold text-amber-900">Not moved ({result.skipped.length}):</p>
              <ul className="list-disc pl-5 text-amber-900">
                {result.skipped.map((s) => (
                  <li key={s.id}>{fmtD(s.departureAt)} {fmtT(s.departureAt)} · {s.routeName}: {s.reason}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {!movable ? null : choices.length === 0 ? (
        <p className="mt-1 text-mute">No other active bus has the same seat layout ({bus.layoutName}) and class ({bus.busClass}).</p>
      ) : (
        <>
          <p className="mt-1 text-mute">
            Moves the upcoming trips to another bus with the same seat layout and class. Passengers keep their seats; past trips keep this bus.
          </p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="grid gap-1">
              <span className="text-xs font-bold uppercase tracking-wide text-neutral-600">New bus</span>
              {/* Searchable once the fleet is long (type part of the number plate) */}
              <Select
                value={to}
                onChange={(e) => { setTo(e.target.value); setAsking(false); }}
                className="min-w-48"
                aria-label="New bus"
                options={[{ value: "", label: "— choose —" }, ...choices.map((b) => ({ value: b.id, label: b.registrationNo }))]}
              />
            </label>
            {u.schedules.length > 0 && (
              <label className="flex items-center gap-2 pb-2">
                <input type="checkbox" checked={withSchedules} onChange={(e) => { setWithSchedules(e.target.checked); setAsking(false); }} />
                Also change the schedules to the new bus
              </label>
            )}
          </div>
          {target && !asking && (
            <Btn kind="primary" className="mt-2" onClick={() => setAsking(true)} disabled={!what}>Replace…</Btn>
          )}
          {target && asking && (
            <div className="mt-2 rounded-lg border border-amber-400 bg-amber-50 p-2 text-amber-900" role="alert">
              <p>Move {what} from <b>{bus.registrationNo}</b> to <b>{target.registrationNo}</b>?</p>
              <div className="mt-2 flex gap-2">
                <Btn kind="primary" onClick={run} disabled={busy}>{busy ? "Replacing…" : "Yes, replace"}</Btn>
                <Btn onClick={() => setAsking(false)} disabled={busy}>Cancel</Btn>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Shown instead of "Not deleted" when a bus is in use: what uses it and how to free it. Schedules and upcoming trips
 * can move to another bus (then Delete works). History (past trips, reports, vouchers) keeps the bus for good, so
 * it is taken out of service instead.
 */
function BusUsage({ bus, u, buses, onClose, onOutOfService, onReplaced, onDelete }) {
  const movable = u.schedules.length > 0 || u.upcomingTotal > 0;
  const [replaced, setReplaced] = useState(null); // the last replace, kept on screen after the window refreshes
  return (
    <Modal title={`Where bus ${bus.registrationNo} is used`} onClose={onClose}>
      <div className="grid gap-4 text-sm" data-testid="bus-usage">
        {u.canDelete ? (
          <div className="rounded-xl border border-green-600 bg-green-50 p-3 text-green-900">
            <p><b>Nothing uses this bus any more.</b> It can be deleted now.</p>
            <Btn kind="danger" className="mt-2" onClick={onDelete}>Delete bus {bus.registrationNo}</Btn>
          </div>
        ) : u.history ? (
          <p role="alert" className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-amber-900">
            <b>This bus can't be deleted.</b> It has history: {u.history}. Tickets, vouchers and reports need it, so it
            is kept. Take it out of service instead: it stays in the records but is no longer offered for trips.
            {movable && " Move the schedules and upcoming trips below to another bus as well."}
          </p>
        ) : (
          <p className="rounded-xl bg-neutral-100 p-3 text-neutral-800">
            Move everything below to another bus, then <b>Delete</b> will work.
          </p>
        )}
        {(movable || replaced) && <ReplaceBus bus={bus} u={u} buses={buses} movable={movable} result={replaced} setResult={setReplaced} onReplaced={onReplaced} />}
        {u.schedules.length > 0 && (
          <section>
            <h3 className="font-bold">Schedules ({u.schedules.length})</h3>
            <ul className="mt-1 list-disc pl-5">
              {u.schedules.map((s) => (
                <li key={s.id}>
                  {s.routeName} · {s.departureTime} · {daysText(s.daysOfWeek)}
                  {!s.isActive && " · inactive"}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-mute">
              <Link to="/admin/schedules" className="font-semibold text-black underline">Open Schedules &amp; trips</Link> and choose another bus on each.
            </p>
          </section>
        )}
        {u.upcomingTotal > 0 && (
          <section>
            <h3 className="font-bold">Upcoming trips ({u.upcomingTotal})</h3>
            <ul className="mt-1 list-disc pl-5">
              {u.upcomingTrips.map((t) => (
                <li key={t.id}>
                  {fmtD(t.departureAt)} {fmtT(t.departureAt)} · {t.routeName} · {t.seatsSold} {t.seatsSold === 1 ? "seat" : "seats"} sold ·{" "}
                  <Link to={`/admin/trips?date=${t.day}`} className="font-semibold underline">open that day</Link>
                </li>
              ))}
            </ul>
            {u.upcomingTotal > u.upcomingTrips.length && <p className="mt-1 text-mute">Showing the first {u.upcomingTrips.length}.</p>}
            <p className="mt-1 text-mute">
              In Trips &amp; boarding, use <b>Bus &amp; crew</b> on each trip to choose another bus. A trip with sold seats can only move to a bus with the same seat layout and class.
            </p>
          </section>
        )}
        <div className="flex flex-wrap gap-2">
          {u.history && bus.isActive && (
            <Btn kind="primary" onClick={onOutOfService}>Take out of service</Btn>
          )}
          <Btn onClick={onClose}>Close</Btn>
        </div>
      </div>
    </Modal>
  );
}

export function Buses() {
  const buses = useLoad(() => adminApi.buses(), []);
  const layouts = useLoad(() => adminApi.layouts(), []);
  const [openForm, form] = useForm();
  const [del, delNode] = useDelete();
  const [usage, setUsage] = useState(null); // { bus, u }: the "Where this bus is used" window
  // Delete: a bus in use opens the window above instead of "Not deleted". If the check itself fails, Delete runs as
  // before (the server refuses a bus in use either way).
  const tryDelete = async (r) => {
    let u = null;
    try {
      u = await adminApi.busUsage(r.id);
    } catch {
      /* fall through to the normal Delete */
    }
    if (u && !u.canDelete) return setUsage({ bus: r, u });
    del({ title: `Delete bus ${r.registrationNo}?`, body: ONLY_UNUSED, run: () => adminApi.deleteBus(r.id), done: buses.reload, okBody: `Bus ${r.registrationNo} deleted.` });
  };
  // After a replace: the window shows what is left (or that the bus can now be deleted), and the list is fresh.
  const refreshUsage = async (bus) => {
    buses.reload();
    try {
      setUsage({ bus, u: await adminApi.busUsage(bus.id) });
    } catch {
      setUsage(null);
    }
  };
  const deleteFromWindow = (bus) => {
    setUsage(null);
    del({ title: `Delete bus ${bus.registrationNo}?`, body: ONLY_UNUSED, run: () => adminApi.deleteBus(bus.id), done: buses.reload, okBody: `Bus ${bus.registrationNo} deleted.` });
  };
  const outOfService = (bus) =>
    act(() => adminApi.updateBus(bus.id, { isActive: false }), "Bus taken out of service", `${bus.registrationNo} is kept in the records.`).then((ok) => {
      if (ok) {
        setUsage(null);
        buses.reload();
      }
    });
  // Only layouts in use are offered (the old test 40-seater is switched off); a bus keeps showing its own layout.
  const layoutOpts = (keepId) =>
    (layouts.data ?? [])
      .filter((l) => l.isActive !== false || l.id === keepId)
      .map((l) => ({ value: l.id, label: `${l.name} (${l.totalSeats ?? "?"} seats)${l.isActive === false ? " · not offered for new buses" : ""}` }));

  const fields = (keepId) => [
    { name: "registrationNo", label: "Registration no.", type: "text", required: true, placeholder: "LES-1234" },
    { name: "ownership", label: "Ownership", type: "select", required: true, options: OWNERSHIP },
    { name: "layoutId", label: "Seat layout", type: "select", numeric: true, required: true, options: layoutOpts(keepId), hint: "Can't be changed while future trips on this bus have bookings." },
    { name: "busClass", label: "Class", type: "select", required: true, options: BUS_CLASSES },
    { name: "make", label: "Make", type: "text", placeholder: "Higer" },
    { name: "model", label: "Model", type: "text" },
    { name: "manufactureYear", label: "Year", type: "number", min: 1980, max: 2100 },
    { name: "amenities", label: "Amenities", type: "multi", options: AMENITIES },
    // Shown once the database has the column (db/migrations/2026-11-07-round-trip-reports.sql).
    ...(buses.data?.some((b) => "hasHostess" in b)
      ? [{ name: "hasHostess", label: "Hostess", type: "checkbox", checkLabel: "Carries a hostess (adds the Daily hostess off-route expense)" }]
      : []),
    { name: "isActive", label: "Active", type: "checkbox", checkLabel: "In service" },
  ];
  // Only send the layout when it changed: the server refuses any layout change on a bus with booked future trips.
  const save = (id, was) => (b) => {
    const body = id && was && b.layoutId === was.layoutId ? (({ layoutId, ...rest }) => rest)(b) : b; // eslint-disable-line no-unused-vars
    return act(() => (id ? adminApi.updateBus(id, body) : adminApi.createBus(body)), "Bus saved").then((ok) => (ok && buses.reload(), ok));
  };

  return (
    <Page
      title="Buses"
      intro="Coaches in the fleet. A trip's seat map comes from its bus's seat layout."
      actions={<Btn kind="primary" onClick={() => openForm({ title: "Add a bus", fields: fields(), initial: { ownership: "owned", busClass: "executive", isActive: true, amenities: ["ac"] }, onSubmit: save() })}>+ Add bus</Btn>}
    >
      <ErrorNote err={buses.err || layouts.err} onRetry={buses.reload} />
      <Table
        loading={buses.loading}
        rows={buses.data}
        numbered={{ noun: ["bus", "buses"] }}
        cols={[
          { key: "registrationNo", label: "Registration", render: (r) => <b>{r.registrationNo}</b> },
          { key: "ownership", label: "Ownership", render: (r) => ownershipLabel(r.ownership) },
          { key: "layoutName", label: "Layout", render: (r) => `${r.layoutName} · ${r.totalSeats} seats` },
          { key: "busClass", label: "Class" },
          { key: "m", label: "Make / model", render: (r) => [r.make, r.model, r.manufactureYear].filter(Boolean).join(" ") || "–" },
          { key: "amenities", label: "Amenities", render: (r) => [...(r.amenities ?? []), ...(r.hasHostess ? ["hostess"] : [])].join(", ") || "–" },
          { key: "isActive", label: "Status", render: (r) => <StatusBadge s={r.isActive ? "active" : "inactive"} /> },
          {
            key: "a",
            label: "",
            render: (r) => (
              <div className="flex gap-1">
                <Btn small onClick={() => openForm({ title: `Edit ${r.registrationNo}`, fields: fields(r.layoutId), initial: { ...r, ownership: r.ownership ?? "owned", make: r.make ?? "", model: r.model ?? "", manufactureYear: r.manufactureYear ?? "", amenities: r.amenities ?? [] }, onSubmit: save(r.id, r) })}>
                  Edit
                </Btn>
                <DeleteBtn aria-label={`Delete bus ${r.registrationNo}`} onClick={() => tryDelete(r)} />
              </div>
            ),
          },
        ]}
      />
      <Section title="Seat layouts">
        <p className="mb-3 text-sm text-mute">Seat plans buses can use. New layouts are added by the developer (POST /fleet/layouts), since each seat's position is set one by one.</p>
        <Table
          loading={layouts.loading}
          rows={layouts.data}
          cols={[
            { key: "name", label: "Name", render: (r) => <b>{r.name}</b> },
            { key: "totalSeats", label: "Seats" },
            { key: "g", label: "Grid", render: (r) => `${r.rowCount ?? "?"} rows × ${r.colCount ?? "?"} columns${r.decks > 1 ? `, ${r.decks} decks` : ""}` },
            { key: "isActive", label: "New buses", render: (r) => (r.isActive === false ? <Badge tone="amber">not offered</Badge> : <Badge tone="green">offered</Badge>) },
          ]}
        />
      </Section>
      {form}
      {delNode}
      {usage && <BusUsage bus={usage.bus} u={usage.u} buses={buses.data} onClose={() => setUsage(null)} onOutOfService={() => outOfService(usage.bus)} onReplaced={() => refreshUsage(usage.bus)} onDelete={() => deleteFromWindow(usage.bus)} />}
    </Page>
  );
}

/* ------------------------------------------------------------------ drivers */

export function Drivers() {
  const list = useLoad(() => adminApi.drivers(), []);
  const [openForm, form] = useForm();
  const [del, delNode] = useDelete();
  const fields = [
    { name: "fullName", label: "Full name", type: "text", required: true },
    { name: "phone", label: "Phone", type: "phone", required: true },
    { name: "cnic", label: "CNIC", type: "cnic" },
    { name: "licenseNo", label: "Licence no.", type: "text", required: true },
    { name: "licenseExpiry", label: "Licence expiry", type: "date", required: true, hint: "Drivers with an expired licence can't be assigned to trips." },
    { name: "isActive", label: "Active", type: "checkbox", checkLabel: "Can be assigned to trips" },
  ];
  const save = (id) => (b) => act(() => (id ? adminApi.updateDriver(id, b) : adminApi.createDriver(b)), "Driver saved").then((ok) => (ok && list.reload(), ok));
  const emp = useEmployeeEditor("driver", list.reload);
  return (
    <Page
      title="Drivers"
      intro="Drivers are employees with the designation Driver; their licence details are on their employee record. Drivers listed here can be assigned to trips."
      actions={<Btn kind="primary" disabled={!emp.canAdd} onClick={emp.add}>+ Add driver</Btn>}
    >
      {emp.noDesignation && <NoDesignation what="driver" />}
      <ErrorNote err={list.err} onRetry={list.reload} />
      <Table
        loading={list.loading}
        rows={list.data}
        numbered={{ noun: ["driver", "drivers"] }}
        cols={[
          { key: "fullName", label: "Name", render: (r) => <b>{r.fullName}</b> },
          { key: "phone", label: "Phone" },
          { key: "cnic", label: "CNIC", render: (r) => r.cnic || <CnicMissing /> },
          { key: "licenseNo", label: "Licence" },
          { key: "licenseExpiry", label: "Expires", render: (r) => <>{fmtD(r.licenseExpiry)} {r.licenseExpired && <Badge tone="red">expired</Badge>}</> },
          { key: "isActive", label: "Status", render: (r) => <StatusBadge s={r.isActive ? "active" : "inactive"} /> },
          {
            key: "a",
            label: "",
            render: (r) =>
              r.employeeId ? (
                <Btn small disabled={emp.opening || !emp.listsReady} onClick={() => emp.edit(r.employeeId)}>Edit</Btn>
              ) : (
                // A driver from an employee record is deleted with the employee (Employees page).
                <div className="flex gap-1">
                  <Btn small onClick={() => openForm({ title: `Edit ${r.fullName}`, fields, initial: { ...r, cnic: r.cnic ?? "" }, onSubmit: save(r.id) })}>Edit</Btn>
                  <DeleteBtn aria-label={`Delete driver ${r.fullName}`} onClick={() => del({ title: `Delete driver ${r.fullName}?`, body: ONLY_UNUSED, run: () => adminApi.deleteDriver(r.id), done: list.reload })} />
                </div>
              ),
          },
        ]}
      />
      <p className="mt-3 text-xs text-neutral-600">
        Full details, printing and leaving dates: <Link to="/admin/employees" className="font-semibold underline">Employees</Link>.
      </p>
      {form}
      {emp.node}
      {delNode}
    </Page>
  );
}

/* ------------------------------------------------------------------ conductors */

export function Conductors() {
  const list = useLoad(() => adminApi.conductors(), []);
  // Login accounts that have the Conductor role (given under Users & staff).
  const logins = useLoad(() => adminApi.users({ role: "conductor", limit: 100 }), []);
  const [openForm, form] = useForm();
  const loginOpts = (logins.data?.data ?? []).map((u) => ({ value: u.id, label: `${u.fullName || "–"} · ${u.email ?? u.phone ?? ""}` }));
  const [del, delNode] = useDelete();
  const fields = [
    { name: "fullName", label: "Full name", type: "text", required: true },
    { name: "phone", label: "Phone", type: "phone", required: true },
    { name: "cnic", label: "CNIC", type: "cnic" },
    {
      name: "userId", label: "Login account", type: "select", nullable: true, options: loginOpts,
      hint: "So the conductor can sign in and use the conductor screen: they sign up on the website, an admin gives the account the Conductor role (Users & staff), then you pick it here.",
    },
    { name: "isActive", label: "Active", type: "checkbox", checkLabel: "Can be assigned to trips" },
  ];
  const save = (id) => (b) => act(() => (id ? adminApi.updateConductor(id, b) : adminApi.createConductor(b)), "Conductor saved").then((ok) => (ok && list.reload(), ok));
  const emp = useEmployeeEditor("conductor", list.reload);
  return (
    <Page
      title="Conductors"
      intro="Every bus needs a conductor before it can leave. Conductors are employees with the designation Conductor / Fare Collector; link their login on the Employees page."
      actions={<Btn kind="primary" disabled={!emp.canAdd} onClick={emp.add}>+ Add conductor</Btn>}
    >
      {emp.noDesignation && <NoDesignation what="conductor" />}
      <ErrorNote err={list.err || logins.err} onRetry={list.reload} />
      <Table
        loading={list.loading}
        rows={list.data}
        numbered={{ noun: ["conductor", "conductors"] }}
        empty="No conductors yet."
        cols={[
          { key: "fullName", label: "Name", render: (r) => <b>{r.fullName}</b> },
          { key: "phone", label: "Phone" },
          { key: "cnic", label: "CNIC", render: (r) => r.cnic || <CnicMissing /> },
          { key: "login", label: "Login", render: (r) => (r.userId ? r.loginEmail ?? r.loginName ?? "linked" : <Badge tone="amber">no login</Badge>) },
          { key: "isActive", label: "Status", render: (r) => <StatusBadge s={r.isActive ? "active" : "inactive"} /> },
          {
            key: "a",
            label: "",
            render: (r) =>
              r.employeeId ? (
                <Btn small disabled={emp.opening || !emp.listsReady} onClick={() => emp.edit(r.employeeId)}>Edit</Btn>
              ) : (
                <div className="flex gap-1">
                  <Btn small onClick={() => openForm({ title: `Edit ${r.fullName}`, fields, initial: { ...r, cnic: r.cnic ?? "", userId: r.userId ?? "" }, onSubmit: save(r.id) })}>Edit</Btn>
                  <DeleteBtn aria-label={`Delete conductor ${r.fullName}`} onClick={() => del({ title: `Delete conductor ${r.fullName}?`, body: ONLY_UNUSED, run: () => adminApi.deleteConductor(r.id), done: list.reload })} />
                </div>
              ),
          },
        ]}
      />
      <p className="mt-3 text-xs text-neutral-600">
        Full details, printing, leaving dates and logins: <Link to="/admin/employees" className="font-semibold underline">Employees</Link>.
      </p>
      {form}
      {emp.node}
      {delNode}
    </Page>
  );
}

/* ------------------------------------------------------------------ staff directory */

const JOBS = [
  { value: "cleaner", label: "Cleaner" },
  { value: "loader", label: "Loader" },
  { value: "helper", label: "Helper" },
  { value: "guard", label: "Guard" },
  { value: "other", label: "Other" },
];

export function StaffDirectory() {
  const list = useLoad(() => adminApi.staffDirectory(), []);
  const locs = useLoad(() => adminApi.locations(), []);
  const [openForm, form] = useForm();
  // A qasba's stop point is not a terminal anyone works at.
  const terminalOpts = (locs.data?.terminals ?? []).filter((t) => !t.isStopOnly).map((t) => ({ value: t.id, label: `${t.cityName} · ${t.name}` }));
  const fields = [
    { name: "fullName", label: "Full name", type: "text", required: true },
    { name: "job", label: "Job", type: "select", required: true, options: JOBS },
    { name: "terminalId", label: "Terminal", type: "select", numeric: true, nullable: true, options: terminalOpts },
    { name: "phone", label: "Phone", type: "phone" },
    { name: "cnic", label: "CNIC", type: "cnic" },
    { name: "notes", label: "Notes", type: "text" },
    { name: "isActive", label: "Active", type: "checkbox", checkLabel: "Still working" },
  ];
  const save = (id) => (b) => act(() => (id ? adminApi.updateStaffMember(id, b) : adminApi.createStaffMember(b)), "Saved").then((ok) => (ok && list.reload(), ok));
  return (
    <Page
      title="Staff directory"
      intro="People who work at terminals or on buses but do not sign in (cleaners, loaders, helpers…). Staff who sign in are managed under Users & staff."
      actions={<Btn kind="primary" onClick={() => openForm({ title: "Add a person", fields, initial: { job: "cleaner", isActive: true }, onSubmit: save() })}>+ Add person</Btn>}
    >
      <ErrorNote err={list.err || locs.err} onRetry={list.reload} />
      <Table
        loading={list.loading}
        rows={list.data}
        empty="Nobody listed yet."
        cols={[
          { key: "fullName", label: "Name", render: (r) => <b>{r.fullName}</b> },
          { key: "job", label: "Job", render: (r) => JOBS.find((j) => j.value === r.job)?.label ?? r.job },
          { key: "terminalName", label: "Terminal", render: (r) => r.terminalName ?? "–" },
          { key: "phone", label: "Phone", render: (r) => r.phone ?? "–" },
          { key: "isActive", label: "Status", render: (r) => <StatusBadge s={r.isActive ? "active" : "inactive"} /> },
          {
            key: "a",
            label: "",
            render: (r) => (
              <Btn small onClick={() => openForm({ title: `Edit ${r.fullName}`, fields, initial: { ...r, phone: r.phone ?? "", cnic: r.cnic ?? "", notes: r.notes ?? "", terminalId: r.terminalId ?? "" }, onSubmit: save(r.id) })}>Edit</Btn>
            ),
          },
        ]}
      />
      {form}
    </Page>
  );
}

/* ------------------------------------------------------------------ cities and terminals */

export function Locations() {
  const locs = useLoad(() => adminApi.locations(), []);
  const [openForm, form] = useForm();
  const [del, delNode] = useDelete();
  // A qasba (stop-only town) is a city whose only "terminal" is a hidden stop point: shown as a badge on the city,
  // never in the Terminals list.
  const stopOnlyCity = new Set((locs.data?.terminals ?? []).filter((t) => t.isStopOnly).map((t) => t.cityId));
  const cities = (locs.data?.cities ?? []).map((c) => ({ ...c, stopOnly: stopOnlyCity.has(c.id) }));
  const terminals = (locs.data?.terminals ?? []).filter((t) => !t.isStopOnly);
  const cityFields = [
    { name: "name", label: "Name", type: "text", required: true },
    { name: "province", label: "Province", type: "text" },
    { name: "isActive", label: "Active", type: "checkbox", checkLabel: "Shown in booking search" },
  ];
  // Only when adding: a city cannot be switched between a terminal town and a qasba afterwards.
  const addCityFields = [
    ...cityFields,
    {
      name: "stopOnly",
      label: "Qasba",
      type: "checkbox",
      checkLabel: "Stop only (qasba): no terminal here",
      hint: "The bus stops briefly to drop passengers. Tickets can be sold to it; the conductor adds passengers picked up there. No counter, cargo or voucher. Add it to routes between two terminals.",
    },
  ];
  const termFields = [
    { name: "cityId", label: "City", type: "select", numeric: true, required: true, options: cities.filter((c) => !c.stopOnly).map((c) => ({ value: c.id, label: c.name })) },
    { name: "name", label: "Name", type: "text", required: true, placeholder: "New Khan Mianwali Terminal" },
    // Optional: left empty, the system makes one from the city (NK-MUL, then NK-MUL-2 ...).
    { name: "code", label: "Code", type: "text", placeholder: "NK-MWI", hint: "Optional. Leave empty and one is made from the city (e.g. NK-MUL)." },
    { name: "address", label: "Address", type: "textarea" },
    // The same mobile-number box as bookings (0300 1234567, 11 digits, told what is wrong); optional, and emptying
    // it on Edit removes the number.
    { name: "phone", label: "Phone (mobile)", type: "phone", nullable: true },
    { name: "latitude", label: "Latitude", type: "number", min: -90, max: 90 },
    { name: "longitude", label: "Longitude", type: "number", min: -180, max: 180 },
    { name: "isActive", label: "Active", type: "checkbox", checkLabel: "In use" },
    // Shown once the database has the column (db/migrations/2026-11-12-origin-terminals-auto-reports.sql).
    ...((locs.data?.terminals ?? []).some((t) => "isOrigin" in t)
      ? [{ name: "isOrigin", label: "Origin terminal", type: "checkbox", checkLabel: "Round trips start and end here (Lahore, Multan): a bus arriving here closes its round trip report" }]
      : []),
  ];
  const saveCity = (id) => (b) => act(() => (id ? adminApi.updateCity(id, b) : adminApi.createCity(b)), "City saved").then((ok) => (ok && locs.reload(), ok));
  const saveTerm = (id) => (b) => act(() => (id ? adminApi.updateTerminal(id, b) : adminApi.createTerminal(b)), "Terminal saved").then((ok) => (ok && locs.reload(), ok));
  const blank = (r, keys) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, r[k] ?? ""])) });

  return (
    <Page title="Cities & terminals" intro="Places used by booking: the From / To lists and route stops. The Terminals page that visitors read (addresses, hours) is edited under Website content.">
      <ErrorNote err={locs.err} onRetry={locs.reload} />
      <Section title="Cities" actions={<Btn kind="primary" small onClick={() => openForm({ title: "Add a city", fields: addCityFields, initial: { isActive: true, stopOnly: false }, onSubmit: saveCity() })}>+ Add city</Btn>}>
        <Table
          loading={locs.loading}
          rows={cities}
          cols={[
            { key: "name", label: "Name", render: (r) => <><b>{r.name}</b>{r.stopOnly && <> <Badge tone="blue">Stop only (qasba)</Badge></>}</> },
            { key: "province", label: "Province" },
            { key: "isActive", label: "Status", render: (r) => <StatusBadge s={r.isActive ? "active" : "inactive"} /> },
            {
              key: "a",
              label: "",
              render: (r) => (
                <div className="flex gap-1">
                  <Btn small onClick={() => openForm({ title: `Edit ${r.name}`, fields: cityFields, initial: blank(r, ["province"]), onSubmit: saveCity(r.id) })}>Edit</Btn>
                  <DeleteBtn aria-label={`Delete city ${r.name}`} onClick={() => del({ title: `Delete city ${r.name}?`, body: r.stopOnly ? 'Only possible while the qasba is on no route. Otherwise untick "Active" in Edit.' : 'Only possible while the city has no terminals and no cargo rates. Otherwise untick "Active" in Edit to hide it from the booking search.', run: () => adminApi.deleteCity(r.id), done: locs.reload })} />
                </div>
              ),
            },
          ]}
        />
      </Section>
      <Section title="Terminals" actions={<Btn kind="primary" small onClick={() => openForm({ title: "Add a terminal", fields: termFields, initial: { isActive: true }, onSubmit: saveTerm() })}>+ Add terminal</Btn>}>
        <Table
          loading={locs.loading}
          rows={locs.data ? terminals : undefined}
          cols={[
            { key: "name", label: "Name", render: (r) => <b>{r.name}</b> },
            { key: "cityName", label: "City" },
            { key: "code", label: "Code", render: (r) => <span className="font-mono">{r.code}</span> },
            { key: "address", label: "Address", className: "max-w-xs" },
            { key: "phone", label: "Phone" },
            { key: "isActive", label: "Status", render: (r) => <StatusBadge s={r.isActive ? "active" : "inactive"} /> },
            {
              key: "a",
              label: "",
              render: (r) => (
                <div className="flex gap-1">
                  <Btn small onClick={() => openForm({ title: `Edit ${r.name}`, fields: termFields, initial: blank(r, ["address", "phone", "latitude", "longitude"]), onSubmit: saveTerm(r.id) })}>Edit</Btn>
                  <DeleteBtn aria-label={`Delete terminal ${r.name}`} onClick={() => del({ title: `Delete terminal ${r.name}?`, body: 'Only possible while the terminal is on no route and has no parcels, vouchers or staff. Otherwise untick "Active" in Edit.', run: () => adminApi.deleteTerminal(r.id), done: locs.reload })} />
                </div>
              ),
            },
          ]}
        />
      </Section>
      {form}
      {delNode}
    </Page>
  );
}
