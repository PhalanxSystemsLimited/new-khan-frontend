import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addDaysPKT, todayPKT } from "../booking/time";
import { company } from "../data/site";
import { filterItems, highlightParts } from "../lib/search";

/* ------------------------------------------------------------------ */
/* Shared popover: portal + fixed position, so no parent can clip it   */
/* ------------------------------------------------------------------ */

function Popover({ open, onClose, anchorRef, width, children, label }) {
  const box = useRef(null);
  const [pos, setPos] = useState(null);

  const place = useCallback(() => {
    const a = anchorRef.current;
    if (!a) return;
    const r = a.getBoundingClientRect();
    const sheet = window.innerWidth < 640;
    const w = sheet ? window.innerWidth - 24 : width === "anchor" ? Math.max(r.width, 240) : width;
    const rtl = getComputedStyle(a).direction === "rtl";
    let left = rtl ? r.right - w : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    const h = box.current?.offsetHeight ?? 360;
    let top = r.bottom + 8;
    if (top + h > window.innerHeight - 8 && r.top - h - 8 > 8) top = r.top - h - 8; // flip above when there is no room below
    top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
    setPos({ top, left, w, sheet });
  }, [anchorRef, width]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const again = requestAnimationFrame(place); // second pass once the real height is known
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(again);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const down = (e) => {
      if (box.current?.contains(e.target) || anchorRef.current?.contains(e.target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [open, onClose, anchorRef]);

  if (!open) return null;
  const sheet = pos?.sheet ?? false;
  // Inside an open <dialog> (admin forms), the list must be inside it too: the rest of the page sits behind it.
  const host = anchorRef.current?.closest("dialog[open]") ?? document.body;
  return createPortal(
    <>
      {sheet && <div aria-hidden className="fixed inset-0 z-[60] bg-black/45" />}
      <div
        ref={box}
        role="dialog"
        aria-label={label}
        dir={document.documentElement.dir}
        className={`z-[61] rounded-2xl border-2 border-black bg-white p-3 text-black shadow-[0_24px_60px_-12px_rgba(0,0,0,0.55)] ${sheet ? "fixed inset-x-3 bottom-3 max-h-[80vh] overflow-auto" : "fixed"}`}
        style={sheet ? undefined : { top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: pos?.w ?? undefined }}
      >
        {children}
      </div>
    </>,
    host,
  );
}

const Chevron = () => (
  <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

const triggerCls = (error) => `field flex w-full items-center justify-between gap-2 text-start ${error ? "!border-red-600" : ""}`;

const useMergedRef = (ref) => {
  const own = useRef(null);
  const set = (el) => {
    own.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };
  return [own, set];
};

/* ------------------------------------------------------------------ */
/* Searchable dropdown: scroll the list, or type to filter it          */
/* ------------------------------------------------------------------ */

const S = {
  search: { en: "Type to search…", ur: "تلاش کے لیے لکھیں…" },
  none: { en: (q) => `Nothing found for "${q}".`, ur: (q) => `"${q}" کے لیے کچھ نہیں ملا۔` },
  count: { en: (n) => `${n} ${n === 1 ? "result" : "results"}`, ur: (n) => `${n} نتائج` },
};
// Phones and tablets: the keyboard is not opened by itself (it would cover the list); tapping the box opens it.
const touchFirst = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

/**
 * A dropdown whose open list can be scrolled, or narrowed by typing (lib/search.js: starts with, then a word
 * starts with, then contains). Used by the city boxes, the enquiry forms and every long admin dropdown.
 *
 * options: [{ value, label, texts?: [other names it may be found by], disabled?, badge?: node }]
 * onChange(value) with the option's own value. `trigger(selected)` draws the closed box's content.
 */
export const SearchSelect = forwardRef(function SearchSelect(
  { id, label, value, onChange, options, lang = "en", placeholder = "", error = false, describedBy, disabled = false, trigger, triggerClassName, emptyText, ariaLabel },
  ref,
) {
  const [own, setRefs] = useMergedRef(ref);
  const L = lang === "ur" ? "ur" : "en";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(null); // the highlighted option's value
  const input = useRef(null);
  const list = useRef(null);
  const listId = useId();
  const optId = (v) => `${listId}-${String(v).replace(/[^\w-]/g, "_")}`;
  const same = (a, b) => String(a ?? "") === String(b ?? "");
  const selected = options.find((o) => same(o.value, value));
  const shown = useMemo(() => filterItems(options, query, (o) => [o.label, ...(o.texts ?? [])]), [options, query]);
  const usable = shown.filter((o) => !o.disabled);

  const openList = () => {
    if (disabled) return;
    setQuery("");
    setActive(selected && !selected.disabled ? selected.value : (options.find((o) => !o.disabled)?.value ?? null));
    setOpen(true);
  };
  const close = useCallback(() => setOpen(false), []);
  const pick = (o) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    setOpen(false);
    own.current?.focus();
  };
  // Typing: the best match is highlighted, so Enter picks it.
  const type = (q) => {
    setQuery(q);
    const first = filterItems(options, q, (o) => [o.label, ...(o.texts ?? [])]).find((o) => !o.disabled);
    setActive(first ? first.value : null);
  };
  const move = (dir) => {
    if (!usable.length) return;
    const at = usable.findIndex((o) => same(o.value, active));
    const next = usable[Math.max(0, Math.min(usable.length - 1, at < 0 ? 0 : at + dir))];
    setActive(next.value);
  };

  // Desktop: the cursor goes into the search box. Touch screens: it stays on the box until it is tapped.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => (touchFirst() ? null : input.current?.focus()), 0);
    return () => clearTimeout(t);
  }, [open]);
  // The highlighted option stays in view while moving with the arrow keys.
  useEffect(() => {
    if (open && active !== null) document.getElementById(optId(active))?.scrollIntoView({ block: "nearest" });
  }, [open, active]); // eslint-disable-line react-hooks/exhaustive-deps

  function onKey(e) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); move(1); break;
      case "ArrowUp": e.preventDefault(); move(-1); break;
      case "Home": if (e.target !== input.current) { e.preventDefault(); setActive(usable[0]?.value ?? null); } break;
      case "End": if (e.target !== input.current) { e.preventDefault(); setActive(usable.at(-1)?.value ?? null); } break;
      case "Enter": e.preventDefault(); pick(shown.find((o) => same(o.value, active))); break;
      case "Escape":
        // Only this list: never the form window around it. A search is cleared first, then the list closes.
        e.preventDefault();
        e.stopPropagation();
        if (query) type("");
        else {
          close();
          own.current?.focus();
        }
        break;
      case "Tab": close(); break;
      default:
        // Typing on the closed box's button (touch screens): the letters go into the search box.
        if (e.target !== input.current && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          type(query + e.key);
          input.current?.focus();
        }
    }
  }

  const bold = (text) => {
    const parts = highlightParts(text, query);
    return parts ? <>{parts[0]}<b className="font-extrabold">{parts[1]}</b>{parts[2]}</> : text;
  };

  return (
    <>
      <button
        ref={setRefs}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel ?? `${label}: ${selected ? selected.label : placeholder}`}
        aria-invalid={error || undefined}
        aria-describedby={describedBy}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKey}
        className={triggerClassName ?? triggerCls(error)}
      >
        {trigger ? trigger(selected) : (
          <>
            <span className={`min-w-0 truncate ${selected ? "text-black" : "text-mute"}`}>{selected ? selected.label : placeholder}</span>
            <span className="shrink-0 text-mute"><Chevron /></span>
          </>
        )}
      </button>
      <Popover open={open} onClose={close} anchorRef={own} width="anchor" label={label}>
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label={`${label}: ${S.search[L]}`}
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active !== null && shown.some((o) => same(o.value, active)) ? optId(active) : undefined}
          placeholder={S.search[L]}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKey}
          className="field mb-2 w-full !min-h-11 !py-2"
        />
        {/* Screen readers hear how many are left as the list narrows. */}
        <p className="sr-only" role="status">{query ? S.count[L](usable.length) : ""}</p>
        <ul ref={list} id={listId} role="listbox" aria-label={label} className="max-h-72 overflow-auto overscroll-contain">
          {shown.map((o) => {
            const on = same(o.value, value);
            const hot = same(o.value, active) && !o.disabled;
            return (
              <li
                key={String(o.value)}
                id={optId(o.value)}
                role="option"
                aria-selected={on}
                aria-disabled={o.disabled || undefined}
                onPointerMove={() => !o.disabled && setActive(o.value)}
                onClick={() => pick(o)}
                className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 ${o.disabled ? "cursor-not-allowed opacity-40" : ""} ${hot ? "bg-gold/25" : ""} ${on ? "font-bold" : ""}`}
              >
                <span className="min-w-0">
                  {bold(o.label)}
                  {o.badge}
                </span>
                {on && <span aria-hidden className="text-gold-light">✓</span>}
              </li>
            );
          })}
        </ul>
        {query && shown.length === 0 && (
          <p className="px-3 py-3 text-sm text-mute">{emptyText ? emptyText(query) : S.none[L](query)}</p>
        )}
      </Popover>
    </>
  );
});

/* ------------------------------------------------------------------ */
/* City picker: From / To on every public page                         */
/* ------------------------------------------------------------------ */

const CITY_NONE = {
  en: (q, tel) => `No city found for "${q}". Call ${tel} to ask about other towns.`,
  ur: (q, tel) => `"${q}" نام کا کوئی شہر نہیں ملا۔ دوسرے شہروں کے بارے میں پوچھنے کے لیے ${tel} پر کال کریں۔`,
};

export const CityPicker = forwardRef(function CityPicker({ id, label, value, onChange, options, lang, placeholder, disabledId, error = false, describedBy }, ref) {
  const L = lang === "ur" ? "ur" : "en";
  // Found by its English and its Urdu name, whichever language the page is in.
  const items = options.map((o) => ({
    value: o.id,
    label: o.name[lang],
    texts: [o.name.en, o.name.ur].filter(Boolean),
    disabled: o.id === disabledId, // the city chosen in the other box
    badge: o.name.en === "Lahore" ? <span className="ms-2 rounded bg-black px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold-bright">{lang === "ur" ? "ہیڈ آفس" : "Head office"}</span> : null,
  }));
  return (
    <SearchSelect
      ref={ref}
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      options={items}
      lang={lang}
      placeholder={placeholder}
      error={error}
      describedBy={describedBy}
      emptyText={(q) => CITY_NONE[L](q, company.helpline)}
      trigger={(selected) => (
        <>
          <span className={`flex min-w-0 items-center gap-2 ${selected ? "font-semibold text-black" : "text-mute"}`}>
            <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="shrink-0 text-gold-light"><path d="M12 21s6-5.6 6-10.5a6 6 0 1 0-12 0C6 15.4 12 21 12 21Zm0-8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" /></svg>
            <span className="truncate">{selected ? selected.label : placeholder}</span>
          </span>
          <span className="shrink-0 text-mute"><Chevron /></span>
        </>
      )}
    />
  );
});

/* ------------------------------------------------------------------ */
/* Date picker (custom calendar)                                       */
/* ------------------------------------------------------------------ */

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return { y, m: m - 1, d };
};
const addMonths = (s, n) => {
  const { y, m, d } = parse(s);
  const t = new Date(Date.UTC(y, m + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return iso(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, last));
};
const loc = (lang) => (lang === "ur" ? "ur-PK-u-nu-latn" : "en-GB");
const dateLabel = (s, lang, o) => new Intl.DateTimeFormat(loc(lang), { timeZone: "UTC", ...o }).format(new Date(`${s}T12:00:00Z`));

const T = {
  choose: { en: "Select date", ur: "تاریخ منتخب کریں" },
  prev: { en: "Previous month", ur: "پچھلا مہینہ" },
  next: { en: "Next month", ur: "اگلا مہینہ" },
  today: { en: "Today", ur: "آج" },
  tomorrow: { en: "Tomorrow", ur: "کل" },
};

export const DatePicker = forwardRef(function DatePicker({ id, label, value, onChange, min, lang, error = false, describedBy }, ref) {
  const [own, setRefs] = useMergedRef(ref);
  const [open, setOpen] = useState(false);
  const [today, setToday] = useState("");
  const [focused, setFocused] = useState("");
  const grid = useRef(null);
  const lo = min && (!today || min > today) ? min : today || min || "";
  const rtl = lang === "ur";

  useEffect(() => setToday(todayPKT()), []);

  const openCal = () => {
    setFocused(value && value >= lo ? value : lo || todayPKT());
    setOpen(true);
  };
  const close = useCallback(() => setOpen(false), []);
  const choose = (d) => {
    if (lo && d < lo) return;
    onChange(d);
    setOpen(false);
    own.current?.focus();
  };

  // keep keyboard focus on the focused day while the calendar is open
  useEffect(() => {
    if (!open) return;
    grid.current?.querySelector(`[data-date="${focused}"]`)?.focus();
  }, [open, focused]);

  const go = (next) => setFocused(lo && next < lo ? lo : next);
  function onGridKey(e) {
    const step = e.key === "ArrowLeft" ? (rtl ? 1 : -1) : e.key === "ArrowRight" ? (rtl ? -1 : 1) : e.key === "ArrowUp" ? -7 : e.key === "ArrowDown" ? 7 : 0;
    if (step) {
      e.preventDefault();
      go(addDaysPKT(focused, step));
      return;
    }
    const wd = (new Date(`${focused}T12:00:00Z`).getUTCDay() + 6) % 7;
    switch (e.key) {
      case "Home": e.preventDefault(); go(addDaysPKT(focused, -wd)); break;
      case "End": e.preventDefault(); go(addDaysPKT(focused, 6 - wd)); break;
      case "PageUp": e.preventDefault(); go(addMonths(focused, e.shiftKey ? -12 : -1)); break;
      case "PageDown": e.preventDefault(); go(addMonths(focused, e.shiftKey ? 12 : 1)); break;
      case "Escape": e.preventDefault(); close(); own.current?.focus(); break;
      case "Tab": close(); break;
      case "Enter":
      case " ": e.preventDefault(); choose(focused); break;
      default:
    }
  }

  const view = focused ? parse(focused) : parse(todayPKT());
  const first = new Date(Date.UTC(view.y, view.m, 1));
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => iso(view.y, view.m, i + 1))];
  const weekdays = Array.from({ length: 7 }, (_, i) => dateLabel(iso(2024, 0, 1 + i), lang, { weekday: "short" })); // 1 Jan 2024 is a Monday
  const monthTitle = dateLabel(iso(view.y, view.m, 1), lang, { month: "long", year: "numeric" });
  const prevDisabled = !!lo && addDaysPKT(iso(view.y, view.m, 1), -1) < lo;
  const tomorrow = today ? addDaysPKT(today, 1) : "";

  return (
    <>
      <button
        ref={setRefs}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${value ? dateLabel(value, lang, { dateStyle: "full" }) : T.choose[lang]}`}
        aria-invalid={error || undefined}
        aria-describedby={describedBy}
        onClick={() => (open ? close() : openCal())}
        className={triggerCls(error)}
      >
        <span className={`flex min-w-0 items-center gap-2 ${value ? "font-semibold text-black" : "text-mute"}`}>
          <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="shrink-0 text-gold-light"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4m8-4v4" /></svg>
          <span className="truncate">{value ? dateLabel(value, lang, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : T.choose[lang]}</span>
        </span>
        <span className="shrink-0 text-mute"><Chevron /></span>
      </button>

      <Popover open={open} onClose={close} anchorRef={own} width={320} label={label}>
        <div className="flex items-center justify-between gap-2 px-1 pb-2">
          <button type="button" aria-label={T.prev[lang]} disabled={prevDisabled} onClick={() => go(addMonths(focused, -1))} className="flex h-11 w-11 items-center justify-center rounded-xl border border-black/30 text-lg hover:bg-gold/20 disabled:opacity-30">{rtl ? "›" : "‹"}</button>
          <p className="text-base font-extrabold" aria-live="polite">{monthTitle}</p>
          <button type="button" aria-label={T.next[lang]} onClick={() => go(addMonths(focused, 1))} className="flex h-11 w-11 items-center justify-center rounded-xl border border-black/30 text-lg hover:bg-gold/20">{rtl ? "‹" : "›"}</button>
        </div>
        <div className="grid grid-cols-7 text-center text-[11px] font-bold uppercase text-mute" aria-hidden>
          {weekdays.map((w, i) => (<span key={i} className="py-1">{w}</span>))}
        </div>
        <div ref={grid} role="grid" aria-label={monthTitle} onKeyDown={onGridKey} className="grid grid-cols-7 gap-y-1" dir={rtl ? "rtl" : "ltr"}>
          {cells.map((d, i) =>
            d === null ? (
              <span key={`b${i}`} />
            ) : (
              <button
                key={d}
                type="button"
                role="gridcell"
                data-date={d}
                tabIndex={d === focused ? 0 : -1}
                disabled={!!lo && d < lo}
                aria-selected={d === value}
                aria-current={d === today ? "date" : undefined}
                aria-label={dateLabel(d, lang, { dateStyle: "full" })}
                onClick={() => choose(d)}
                className={`mx-auto flex h-11 w-11 items-center justify-center rounded-full text-sm font-semibold transition-colors ${
                  d === value ? "bg-black text-gold-bright" : d === today ? "border-2 border-gold hover:bg-gold/25" : "hover:bg-gold/25"
                } disabled:cursor-not-allowed disabled:text-black/25 disabled:hover:bg-transparent`}
              >
                <span className="ltr">{parse(d).d}</span>
              </button>
            ),
          )}
        </div>
        <div className="mt-2 flex gap-2 border-t border-line pt-3">
          <button type="button" disabled={!today || (!!lo && today < lo)} onClick={() => choose(today)} className="btn btn-ghost !min-h-11 flex-1 !px-2 text-sm disabled:opacity-40">{T.today[lang]}</button>
          <button type="button" disabled={!tomorrow || (!!lo && tomorrow < lo)} onClick={() => choose(tomorrow)} className="btn btn-ghost !min-h-11 flex-1 !px-2 text-sm disabled:opacity-40">{T.tomorrow[lang]}</button>
        </div>
      </Popover>
    </>
  );
});
