/**
 * Building blocks shared by every admin screen: page frame, table, buttons, badges, dialogs, a form described
 * by a field list, a data-loading hook, and Pakistan-time formatting. Admin screens are English only.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "../components/Toast";
import { getSession } from "../booking/auth";
import { getCached, loadCacheGeneration, refreshStarted, setCached } from "../lib/loadCache";
import { CnicInput, cnicMessage, PhoneInput, phoneMessage } from "../components/PatternFields";
import { SearchSelect } from "../components/pickers";

/* ------------------------------------------------------------------ browser tab title */

export const ADMIN_TITLE = "New Khan Admin";

/**
 * Shows `title` on the browser tab while this screen is open ("Users & staff · New Khan Admin"); leaving the
 * screen puts back the plain admin title, so a title never sticks to the next page. `print: true` uses the
 * title as is (print pages: the browser also uses it as the PDF file name). No title = leave the tab alone.
 */
export function usePageTitle(title, { print = false } = {}) {
  useEffect(() => {
    if (!title) return undefined;
    const text = print ? title : `${title} · ${ADMIN_TITLE}`;
    document.title = text;
    return () => {
      if (document.title === text) document.title = ADMIN_TITLE;
    };
  }, [title, print]);
}

/* ------------------------------------------------------------------ time (Pakistan) */

const TZ = "Asia/Karachi";
export const fmtDT = (v) =>
  v ? new Date(v).toLocaleString("en-GB", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "–";
export const fmtD = (v) => (v ? new Date(v).toLocaleDateString("en-GB", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric" }) : "–");
export const fmtT = (v) => (v ? new Date(v).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "–");
/** Today (or today + n days) in Pakistan as YYYY-MM-DD. */
export const pkDate = (addDays = 0) => new Date(Date.now() + addDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: TZ });
/** "2026-11-06T14:30" from a datetime-local input, read as Pakistan time, to an ISO string with offset. */
export const pkLocalToIso = (v) => (v ? `${v.length === 16 ? `${v}:00` : v}+05:00` : undefined);
export const rs = (n) => (n === null || n === undefined || n === "" ? "–" : `Rs ${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`);

/* ------------------------------------------------------------------ data */

/** The saved-data key of a screen's load: who, which page, which call, with which values. null = do not save. */
function loadKey(fn, deps) {
  try {
    return [getSession()?.user?.id ?? "", window.location.pathname, String(fn), JSON.stringify(deps)].join("");
  } catch {
    return null;
  }
}

/**
 * Runs `fn` on mount and whenever `deps` change. Returns { data, err, loading, stale, reload, setData }.
 * A screen opened again shows the data it had last time at once (`stale` = true) while the fresh copy loads,
 * see lib/loadCache.js. `{ fresh: true }` never shows saved data: for seats on sale, cash quotes, boarding.
 */
export function useLoad(fn, deps = [], { fresh = false } = {}) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const key = fresh ? null : loadKey(fn, deps);
  const [data, setData] = useState(() => (key ? getCached(key) ?? null : null));
  const [stale, setStale] = useState(() => Boolean(key && getCached(key) !== undefined));
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const shownKey = useRef(key);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    const n = ++seq.current;
    const gen = loadCacheGeneration();
    // New values (another date, another page of a list): show what was saved for them, if anything.
    if (key && key !== shownKey.current) {
      shownKey.current = key;
      const saved = getCached(key);
      if (saved !== undefined) {
        setData(saved);
        setStale(true);
      }
    }
    setLoading(true);
    try {
      const d = await fn();
      if (n === seq.current) {
        setData(d);
        setStale(false);
        setErr("");
        if (key) setCached(key, d, gen);
      }
    } catch (e) {
      if (n === seq.current) {
        setErr(e.message || "Could not load");
        setStale(false);
      }
    }
    if (n === seq.current) setLoading(false);
  }, deps);
  useEffect(() => {
    reload();
  }, [reload]);
  // "Updating…" in the corner while saved data is on the screen.
  const showingSaved = stale && loading;
  useEffect(() => (showingSaved ? refreshStarted() : undefined), [showingSaved]);
  return { data, err, loading, stale: showingSaved, reload, setData };
}

/** Runs an action, shows a toast for success or failure, and returns true when it worked. */
// Form windows show a failed save INSIDE the form (under the field when the server names it) instead of a
// notification: while a form is saving, act() keeps the error for the form rather than showing a toast.
let quietForms = 0;
let lastError = null;
/** The error of the last failed act() (for the form that is showing it). */
export const lastActError = () => lastError;
/** Runs a form's save with act() errors kept for the form (no "Not saved" notification). */
export async function inFormSave(fn) {
  quietForms++;
  lastError = null;
  try {
    return await fn();
  } finally {
    quietForms--;
  }
}

export async function act(fn, okTitle, okBody = "") {
  try {
    await fn();
    if (okTitle) toast(okTitle, { body: okBody, duration: 3500 });
    return true;
  } catch (e) {
    lastError = e;
    if (!quietForms) toast("Not saved", { body: e.message || "Something went wrong", kind: "error", duration: 7000 });
    return false;
  }
}

/** A save error inside a form: the server's message, plus the field it names (if any) for that field's own message. */
export const formError = (e) => {
  if (!e) return null;
  const byField = {};
  for (const d of e.details ?? []) if (d?.field) byField[String(d.field).split(".")[0]] ??= d.message;
  return { message: e.message || "Not saved. Something went wrong.", byField };
};

/** The red box above a form's buttons. */
export function FormError({ err }) {
  if (!err) return null;
  return (
    <p role="alert" className="rounded-xl border-2 border-red-600 bg-red-50 p-3 text-sm font-semibold text-red-900">
      Not saved: {err.message}
    </p>
  );
}

/* ------------------------------------------------------------------ loading skeletons */

/** One grey pulsing bar. Screen readers hear "Loading" once, from the skeleton's container. */
export const SkeletonBar = ({ className = "h-4 w-full" }) => <span aria-hidden className={`block animate-pulse rounded-md bg-neutral-200 ${className}`} />;

const BAR_WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-5/6", "w-1/3"];

/** A table's shape (the real column titles, grey rows) while its rows load. */
export function SkeletonTable({ cols = [], rows = 6, numbered = false }) {
  const n = Math.max(cols.length, 3);
  return (
    <div role="status" aria-label="Loading" data-skeleton className="overflow-x-auto rounded-xl border border-neutral-300">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-neutral-100 text-xs uppercase tracking-wide text-neutral-600">
          <tr>
            {numbered && <th className="w-10 px-3 py-2 text-right font-bold">#</th>}
            {(cols.length ? cols : Array.from({ length: n }, () => "")).map((c, i) => <th key={i} className="px-3 py-2 font-bold">{c}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-200">
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>
              {numbered && <td className="w-10 px-3 py-3"><SkeletonBar className="ms-auto h-3 w-4" /></td>}
              {Array.from({ length: n }, (_, i) => (
                <td key={i} className="px-3 py-3"><SkeletonBar className={`h-3 ${BAR_WIDTHS[(r + i) % BAR_WIDTHS.length]}`} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Cards in a grid (the counter's departures, the board, summaries) while they load. */
export function SkeletonCards({ count = 4, className = "grid gap-3 sm:grid-cols-2 xl:grid-cols-3" }) {
  return (
    <div role="status" aria-label="Loading" data-skeleton className={className}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-2xl border-2 border-neutral-200 bg-white p-4">
          <SkeletonBar className="h-5 w-1/2" />
          <SkeletonBar className="mt-3 h-3 w-3/4" />
          <SkeletonBar className="mt-2 h-3 w-2/3" />
          <div className="mt-4 flex gap-2">
            <SkeletonBar className="h-8 w-24 rounded-xl" />
            <SkeletonBar className="h-8 w-20 rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A details panel or form (label + value lines) while it loads. */
export function SkeletonDetails({ lines = 6 }) {
  return (
    <div role="status" aria-label="Loading" data-skeleton className="grid gap-3">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="grid gap-1.5">
          <SkeletonBar className="h-3 w-24" />
          <SkeletonBar className={`h-4 ${BAR_WIDTHS[i % BAR_WIDTHS.length]}`} />
        </div>
      ))}
    </div>
  );
}

/** A full screen (title + table) while it loads: used before a screen knows anything about itself. */
export function SkeletonPage({ title }) {
  return (
    <div>
      {title ? <h1 className="text-2xl font-extrabold text-black">{title}</h1> : <SkeletonBar className="h-7 w-56" />}
      <SkeletonBar className="mt-2 h-3 w-80 max-w-full" />
      <div className="mt-5"><SkeletonTable rows={5} /></div>
    </div>
  );
}

/* ------------------------------------------------------------------ layout pieces */

export function Page({ title, intro, actions, children }) {
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-black">{title}</h1>
          {intro && <p className="mt-1 max-w-3xl text-sm text-mute">{intro}</p>}
        </div>
        {actions && <div data-ui="page-actions" className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="mt-5">{children}</div>
    </div>
  );
}

export function Section({ title, actions, children }) {
  return (
    <section className="mt-6 rounded-2xl border-2 border-black bg-white p-4">
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-bold text-black">{title}</h2>}
          {actions && <div data-ui="section-actions" className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

const BTN = {
  primary: "border-black bg-black text-white hover:bg-neutral-800",
  ghost: "border-black bg-white text-black hover:bg-neutral-100",
  danger: "border-red-700 bg-white text-red-800 hover:bg-red-50",
  ok: "border-green-700 bg-green-700 text-white hover:bg-green-800",
};
export function Btn({ kind = "ghost", small = false, className = "", ...p }) {
  return (
    <button
      type="button"
      {...p}
      className={`inline-flex items-center justify-center gap-1 rounded-xl border-2 font-bold disabled:cursor-not-allowed disabled:opacity-50 ${small ? "min-h-8 px-2.5 text-xs" : "min-h-10 px-4 text-sm"} ${BTN[kind]} ${className}`}
    />
  );
}

const TONE = {
  green: "border-green-600 bg-green-100 text-green-900",
  amber: "border-amber-500 bg-amber-100 text-amber-900",
  red: "border-red-500 bg-red-100 text-red-900",
  grey: "border-neutral-400 bg-neutral-100 text-neutral-800",
  blue: "border-sky-500 bg-sky-100 text-sky-900",
};
export const Badge = ({ tone = "grey", children }) => (
  <span className={`inline-flex items-center justify-center self-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold leading-4 ${TONE[tone]}`}>{children}</span>
);
const STATUS_TONE = {
  confirmed: "green", completed: "green", succeeded: "green", processed: "green", arrived: "green", active: "green",
  pending: "amber", requested: "amber", delayed: "amber", boarding: "blue", departed: "blue", boarded: "green", dropped_off: "blue", approved: "blue", scheduled: "grey",
  cancelled: "red", expired: "grey", refunded: "grey", rejected: "red", failed: "red", inactive: "red",
};
export const StatusBadge = ({ s }) => <Badge tone={STATUS_TONE[s] ?? "grey"}>{String(s ?? "–").replace(/_/g, " ")}</Badge>;

export function ErrorNote({ err, onRetry }) {
  if (!err) return null;
  return (
    <p role="alert" className="mt-3 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">
      {err} {onRetry && <button type="button" onClick={onRetry} className="ms-2 font-bold underline">Try again</button>}
    </p>
  );
}

/**
 * Table. cols: [{ key, label, render?(row), className? }]. Scrolls sideways on narrow screens.
 */
/**
 * `numbered` adds a "#" column (row position, not an id) and a count line under the table:
 *   numbered={{ noun: ["user", "users"], pagination }}  — pagination from the server ({ page, limit, total, totalPages })
 *   makes the numbers carry on across pages (page 2 of 50 starts at 51). Without it, the rows shown are the whole list.
 */
/**
 * `cardsOnPhone`: on a phone-sized screen each row is a card (every column as "Label: value", the buttons column
 * full width at the bottom) instead of a table that has to be swiped sideways. Wider screens: the table.
 */
export function Table({ cols, rows, empty = "Nothing here yet.", loading = false, rowKey = (r) => r.id, numbered = null, cardsOnPhone = false }) {
  if (loading && !rows) return <SkeletonTable cols={cols.map((c) => c.label)} numbered={Boolean(numbered)} />;
  if (!rows?.length) return <p className="rounded-xl border border-dashed border-neutral-400 p-4 text-sm text-mute">{empty}</p>;
  const p = numbered?.pagination;
  const first = p?.page && p?.limit ? (p.page - 1) * p.limit + 1 : 1;
  const total = p?.total ?? rows.length;
  const [one, many] = numbered?.noun ?? ["row", "rows"];
  const n = (x) => Number(x).toLocaleString("en-US");
  const cell = (c, r) => (c.render ? c.render(r) : (r[c.key] ?? "–"));
  return (
    <>
      {cardsOnPhone && (
        <ul className="grid gap-3 sm:hidden">
          {rows.map((r, i) => (
            <li key={rowKey(r) ?? i} className="rounded-2xl border-2 border-neutral-300 bg-white p-3 text-sm">
              {numbered && <p className="mb-1 text-xs text-neutral-400">#{first + i}</p>}
              <dl className="grid gap-1.5">
                {cols.map((c) =>
                  c.label ? (
                    <div key={c.key} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
                      <dt className="text-xs font-bold uppercase tracking-wide text-neutral-500">{c.label}</dt>
                      <dd className="min-w-0 break-words">{cell(c, r)}</dd>
                    </div>
                  ) : (
                    // The buttons column: full width, buttons stretched.
                    <dd key={c.key} className="mt-1 [&_.btn]:flex-1 [&_.flex]:flex-wrap [&_a]:grow [&_button]:grow [&_button]:min-h-11">{cell(c, r)}</dd>
                  ),
                )}
              </dl>
            </li>
          ))}
        </ul>
      )}
      <div className={`overflow-x-auto rounded-xl border border-neutral-300 ${cardsOnPhone ? "max-sm:hidden" : ""}`}>
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-neutral-100 text-xs uppercase tracking-wide text-neutral-600">
            <tr>
              {numbered && <th className="w-10 px-3 py-2 text-right font-bold" title="Row number">#</th>}
              {cols.map((c) => <th key={c.key} className={`px-3 py-2 font-bold ${c.className ?? ""}`}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200">
            {rows.map((r, i) => (
              <tr key={rowKey(r) ?? i} className="align-top hover:bg-neutral-50">
                {numbered && <td className="w-10 px-3 py-2 text-right tabular-nums text-neutral-400">{first + i}</td>}
                {cols.map((c) => (
                  <td key={c.key} className={`px-3 py-2 ${c.className ?? ""}`}>{cell(c, r)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {numbered && (
        <p className="mt-2 text-xs text-mute" data-table-count>
          {p?.totalPages > 1
            ? `Showing ${n(first)}–${n(first + rows.length - 1)} of ${n(total)} ${total === 1 ? one : many}`
            : `${n(total)} ${total === 1 ? one : many}`}
        </p>
      )}
    </>
  );
}

/** Centred dialog (native <dialog>: focus trap and Escape for free). Rendered only while open. `wide`, or size="xl" (the counter sale). */
/**
 * `fullOnPhone`: on a phone-sized screen the window fills the whole screen (the counter's sell window).
 * `small`: a yes / no question (useConfirm). On the staff phone screens (.nk-m in index.css) every other window
 * fills the phone screen; a small one stays a centred box.
 */
export function Modal({ title, onClose, children, wide = false, size, fullOnPhone = false, small = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      data-phone={small ? "small" : "full"}
      onCancel={(e) => {
        e.preventDefault();
        // Escape closes only this window: React would otherwise pass it on to a window underneath (the ticket
        // preview over the seat map), closing that one too.
        e.stopPropagation();
        onClose();
      }}
      className={`m-auto max-h-[90vh] overflow-y-auto rounded-2xl border-2 border-black p-0 backdrop:bg-black/60 ${size === "xl" ? "w-[min(96vw,72rem)]" : wide ? "w-[min(96vw,64rem)]" : "w-[min(94vw,34rem)]"} ${fullOnPhone ? "max-sm:m-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-screen max-sm:max-w-none max-sm:rounded-none max-sm:border-0" : ""}`}
    >
      <div className={`sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-neutral-200 bg-white px-5 py-3 ${fullOnPhone ? "max-sm:px-3" : ""}`}>
        <h2 className="text-lg font-bold text-black">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className={`flex shrink-0 items-center justify-center rounded-full border-2 border-black ${fullOnPhone ? "h-10 w-10" : "h-8 w-8"}`}>
          <svg aria-hidden viewBox="0 0 24 24" width="14" height="14"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className={`p-5 ${fullOnPhone ? "max-sm:p-3" : ""}`}>{children}</div>
    </dialog>
  );
}

/** "Are you sure?" dialog; returns a Promise<boolean> through `ask`. */
export function useConfirm() {
  const [state, setState] = useState(null);
  const ask = (title, body, { danger = true, confirm = "Yes" } = {}) =>
    new Promise((resolve) => setState({ title, body, danger, confirm, resolve }));
  const close = (v) => {
    state?.resolve(v);
    setState(null);
  };
  const node = state && (
    <Modal small title={state.title} onClose={() => close(false)}>
      <p className="text-neutral-800">{state.body}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Btn kind={state.danger ? "danger" : "primary"} onClick={() => close(true)}>{state.confirm}</Btn>
        <Btn autoFocus onClick={() => close(false)}>Go back</Btn>
      </div>
    </Modal>
  );
  return [ask, node];
}

/**
 * Delete with "Are you sure?" first. The server deletes only what nothing uses; when it refuses, its message says
 * what uses the record and what to do instead (untick Active, cancel the trip...).
 *   const [del, delNode] = useDelete();
 *   del({ title, body, run: () => adminApi.deleteX(id), done: list.reload, okBody })
 * okBody may be a function of what `run` returned.
 */
export function useDelete() {
  const [ask, node] = useConfirm();
  const del = async ({ title, body, run, done, okBody = "" }) => {
    if (!(await ask(title, body, { confirm: "Delete" }))) return false;
    try {
      const r = await run();
      toast("Deleted", { body: typeof okBody === "function" ? okBody(r) : okBody, duration: 4000 });
      done?.();
      return true;
    } catch (e) {
      toast("Not deleted", { body: e.message || "Something went wrong", kind: "error", duration: 10000 });
      return false;
    }
  };
  return [del, node];
}

/** The red Delete button of a table row. */
export const DeleteBtn = (p) => <Btn small kind="danger" {...p}>Delete</Btn>;

/* ------------------------------------------------------------------ forms */

const inputCls = "w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm text-black";
export const Label = ({ children, htmlFor }) => <label htmlFor={htmlFor} className="mb-1 block text-xs font-bold uppercase tracking-wide text-neutral-600">{children}</label>;
export const Input = (p) => <input {...p} className={`${inputCls} ${p.className ?? ""}`} />;
const NativeSelect = ({ options, ...p }) => (
  <select {...p} className={`${inputCls} ${p.className ?? ""}`}>
    {options.map((o) => (
      <option key={String(o.value)} value={o.value}>{o.label}</option>
    ))}
  </select>
);

/** Dropdowns with this many choices or more can be searched by typing (and still scrolled); shorter ones stay plain. */
const SEARCH_FROM = 8;

/**
 * Every admin dropdown. A long one opens a list that can be scrolled or narrowed by typing ("DI Khan" finds
 * "New Khan DI Khan Terminal"): same props and same onChange(event) as a plain <select>, so forms need no change.
 * A hidden real <select> keeps the field's name and value, so a required one still stops an empty save with the
 * browser's own message, and reading the form still works.
 */
export function Select({ options, ...p }) {
  const hidden = useRef(null);
  const button = useRef(null);
  if (options.length < SEARCH_FROM || p.multiple) return <NativeSelect options={options} {...p} />;
  const { id, name, value, onChange, required, disabled, className, ...rest } = p;
  const change = (v) => {
    const target = { value: String(v ?? ""), name };
    onChange?.({ target, currentTarget: target });
  };
  return (
    <span className={`relative block ${className?.includes("w-auto") ? "w-auto" : "w-full"}`}>
      <SearchSelect
        ref={button}
        id={id}
        label={rest["aria-label"] ?? "Choose"}
        ariaLabel={rest["aria-label"]}
        value={value}
        onChange={change}
        options={options.map((o) => ({ value: o.value, label: String(o.label ?? o.value), disabled: o.disabled }))}
        placeholder={options.find((o) => String(o.value) === "")?.label ?? "— choose —"}
        error={rest["aria-invalid"] === true || rest["aria-invalid"] === "true"}
        describedBy={rest["aria-describedby"]}
        disabled={disabled}
        triggerClassName={`${inputCls} flex items-center justify-between gap-2 text-start ${className ?? ""}`}
      />
      <select
        ref={hidden}
        tabIndex={-1}
        aria-hidden="true"
        name={name}
        required={required}
        disabled={disabled}
        value={value ?? ""}
        onChange={() => {}}
        onFocus={() => button.current?.focus()}
        className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0"
      >
        {options.map((o) => (
          <option key={String(o.value)} value={o.value}>{o.label}</option>
        ))}
      </select>
    </span>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * A form described by a field list. Field: { name, label, type, options?, required?, hint?, nullable?, min?, max?, step?, warn? }
 * warn(value, values) → a message or null: shown in amber under the field while it applies; it never stops the save.
 * Types: text, textarea, number, select, checkbox, date, time, datetime (Pakistan time), days (1-7 checkboxes), multi (checkbox list),
 *        cnic (35202-1234567-1, stops at 13 digits), phone (Pakistani mobile 0300 1234567, stops at 11 digits).
 * Blank optional fields are left out (or sent as null when nullable). Numbers are sent as numbers.
 * A field of type "custom" draws itself: render(value, setValue, { tried, error }) and may stop the save with
 * problem(value) → a message or null. Its value is handed to onSubmit as it is. errorFields: the server field names
 * whose message belongs to it.
 */
export function FormModal({ title, fields, initial = {}, submitLabel = "Save", onSubmit, onClose, note }) {
  const [v, setV] = useState(() => {
    const o = {};
    for (const f of fields) o[f.name] = initial[f.name] ?? (f.type === "checkbox" ? false : f.type === "days" || f.type === "multi" ? [] : "");
    return o;
  });
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false); // submit pressed: show every field's message
  const [err, setErr] = useState(null); // the server's answer when the save failed
  const set = (k, x) => setV((p) => ({ ...p, [k]: x }));

  async function submit(e) {
    e.preventDefault();
    setTried(true);
    // A CNIC or mobile number that is incomplete or wrong: say so under the field, do not send.
    const bad = fields.find(
      (f) => !f.readOnly && ((f.type === "cnic" && cnicMessage(v[f.name], { required: f.required })) || (f.type === "phone" && phoneMessage(v[f.name], { required: f.required }))),
    );
    if (bad) {
      document.getElementById(`f-${bad.name}`)?.focus();
      return;
    }
    // A custom field that is not complete shows its own message (it is told `tried`).
    if (fields.some((f) => f.type === "custom" && f.problem?.(v[f.name]))) return;
    const out = {};
    for (const f of fields) {
      let x = v[f.name];
      if (f.readOnly) continue;
      if (f.type === "custom") out[f.name] = x;
      else if (f.type === "checkbox") out[f.name] = Boolean(x);
      else if (f.type === "days" || f.type === "multi") out[f.name] = x;
      else if (x === "" || x === null || x === undefined) {
        if (f.nullable) out[f.name] = null;
      } else if (f.type === "number") out[f.name] = Number(x);
      else if (f.type === "datetime") out[f.name] = pkLocalToIso(x);
      else if (f.type === "select" && f.numeric) out[f.name] = Number(x);
      else out[f.name] = typeof x === "string" ? x.trim() : x;
    }
    setBusy(true);
    setErr(null);
    const ok = await inFormSave(() => onSubmit(out));
    setBusy(false);
    if (ok !== false) onClose();
    else setErr(formError(lastActError()));
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        {note && <p className="rounded-xl bg-neutral-100 p-3 text-sm text-neutral-800">{note}</p>}
        {fields.map((f) => {
          if (f.type === "custom") {
            const error = [f.name, ...(f.errorFields ?? [])].map((n) => err?.byField[n]).find(Boolean) ?? null;
            return <div key={f.name}>{f.render(v[f.name], (x) => set(f.name, x), { tried, error })}</div>;
          }
          const id = `f-${f.name}`;
          const common = { id, disabled: f.readOnly, required: f.required };
          let input;
          if (f.type === "cnic" || f.type === "phone") {
            const P = f.type === "cnic" ? CnicInput : PhoneInput;
            input = <P {...common} className={inputCls} value={v[f.name]} onChange={(x) => set(f.name, x)} showErrors={tried} />;
          } else if (f.type === "textarea") input = <textarea {...common} rows={f.rows ?? 3} className={inputCls} value={v[f.name]} onChange={(e) => set(f.name, e.target.value)} />;
          else if (f.type === "select")
            input = <Select {...common} value={v[f.name]} onChange={(e) => set(f.name, e.target.value)} options={[{ value: "", label: f.required ? "— choose —" : "—" }, ...f.options]} />;
          else if (f.type === "checkbox")
            input = (
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" id={id} disabled={f.readOnly} checked={Boolean(v[f.name])} onChange={(e) => set(f.name, e.target.checked)} className="h-5 w-5 accent-black" />
                {f.checkLabel ?? "Yes"}
              </label>
            );
          else if (f.type === "days" || f.type === "multi") {
            const opts = f.type === "days" ? DAYS.map((d, i) => ({ value: i + 1, label: d })) : f.options;
            input = (
              <div className="flex flex-wrap gap-2">
                {opts.map((o) => {
                  const on = v[f.name].includes(o.value);
                  return (
                    <button
                      type="button"
                      key={o.value}
                      onClick={() => set(f.name, on ? v[f.name].filter((x) => x !== o.value) : [...v[f.name], o.value])}
                      className={`rounded-lg border-2 px-3 py-1 text-sm font-bold ${on ? "border-black bg-black text-white" : "border-neutral-400 bg-white text-neutral-700"}`}
                      aria-pressed={on}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>
            );
          } else {
            const type = { number: "number", date: "date", time: "time", datetime: "datetime-local" }[f.type] ?? "text";
            input = <Input {...common} type={type} min={f.min} max={f.max} step={f.step ?? (f.type === "number" ? "any" : undefined)} placeholder={f.placeholder} value={v[f.name]} onChange={(e) => set(f.name, e.target.value)} />;
          }
          return (
            <div key={f.name}>
              {f.type !== "checkbox" || f.label ? <Label htmlFor={id}>{f.label}{f.required ? " *" : ""}</Label> : null}
              {input}
              {err?.byField[f.name] && <p role="alert" className="mt-1 text-sm text-red-700">{err.byField[f.name]}</p>}
              {f.hint && <p className="mt-1 text-xs text-mute">{f.hint}</p>}
              {f.warn?.(v[f.name], v) && <p role="status" className="mt-1.5 rounded-lg border border-amber-500 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900">⚠ {f.warn(v[f.name], v)}</p>}
            </div>
          );
        })}
        <FormError err={err} />
        <div className="flex flex-wrap gap-2 pt-1">
          <Btn kind="primary" type="submit" disabled={busy}>{busy ? "Saving…" : submitLabel}</Btn>
          <Btn onClick={onClose}>Cancel</Btn>
        </div>
      </form>
    </Modal>
  );
}

/** Opens a FormModal from a button; `form` is null or the FormModal props. */
export function useForm() {
  const [form, setForm] = useState(null);
  const node = form && <FormModal {...form} onClose={() => setForm(null)} />;
  return [setForm, node];
}

/** Small filter row wrapper. */
export const Filters = ({ children, className = "" }) => <div data-ui="filters" className={`mb-4 flex flex-wrap items-end gap-3 ${className}`}>{children}</div>;
