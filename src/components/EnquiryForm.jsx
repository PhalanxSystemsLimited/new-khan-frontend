import { useState } from "react";
import { toast } from "./Toast";
import { PhoneInput, phoneMessage } from "./PatternFields";
import { SearchSelect } from "./pickers";
import { company, getTerminal } from "../data/site";
import { ui } from "../lib/i18n";
import { whatsappLink } from "../lib/links";

const REF_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
// "EQ-": an enquiry only. Real parcel numbers (CG-0000001) are made when the parcel is booked at the counter.
const newRef = () => "EQ-" + Array.from({ length: 6 }, () => REF_CHARS[Math.floor(Math.random() * REF_CHARS.length)]).join("");

/** Web3Forms access key (public by design). Without one, the enquiry is handed to WhatsApp instead. */
const W3_KEY = import.meta.env.VITE_WEB3FORMS_KEY;

const kindTitle = {
  charter: { en: "Charter enquiry", ur: "بس کرائے پر لینے کی درخواست" },
  cargo: { en: "Parcel / cargo request", ur: "پارسل / کارگو کی درخواست" },
  contact: { en: "Message", ur: "پیغام" },
};

const handoff = {
  en: "WhatsApp has opened with your details filled in. Press send there and we will reply on the same chat.",
  ur: "واٹس ایپ آپ کی تفصیل کے ساتھ کھل گیا ہے۔ وہاں بھیجیں کا بٹن دبائیں، ہم اسی چیٹ پر جواب دیں گے۔",
};
const reopen = { en: "Open WhatsApp again", ur: "واٹس ایپ دوبارہ کھولیں" };
const printReceipt = { en: "Print a copy of your enquiry", ur: "اپنی انکوائری کی کاپی پرنٹ کریں" };

/**
 * The form's own messages, in the page's language (the browser's pop-ups would be in the browser's language and
 * vanish after a moment). Each names its field.
 */
const MSG = {
  fill: { en: (l) => `${l}: please fill this in.`, ur: (l) => `${l}: براہِ کرم یہ خانہ پُر کریں۔` },
  choose: { en: (l) => `${l}: please choose one.`, ur: (l) => `${l}: براہِ کرم ایک منتخب کریں۔` },
  email: { en: () => "Enter a valid email, like name@example.com.", ur: () => "درست ای میل لکھیں، جیسے name@example.com۔" },
  min: { en: (l, n) => `${l}: must be at least ${n}.`, ur: (l, n) => `${l}: کم از کم ${n} ہونا چاہیے۔` },
  number: { en: (l) => `${l}: enter a number.`, ur: (l) => `${l}: ہندسوں میں لکھیں۔` },
  length: { en: (l, n) => `${l}: please write at least ${n} characters.`, ur: (l, n) => `${l}: کم از کم ${n} حروف لکھیں۔` },
};
/** What is wrong with one field ("" when fine), from its definition and what was typed. */
function fieldProblem(f, el, lang) {
  if (!el || f.type === "checkbox" || f.type === "tel") return "";
  const L = lang === "ur" ? "ur" : "en";
  const label = String(f.label ?? f.name).replace(/\s*\*\s*$/, "");
  const v = String(el.value ?? "").trim();
  if (!v) return f.required ? MSG[f.type === "select" ? "choose" : "fill"][L](label) : "";
  if (f.type === "email" && el.validity?.typeMismatch) return MSG.email[L]();
  if (f.type === "number") {
    if (el.validity?.badInput || Number.isNaN(Number(v))) return MSG.number[L](label);
    if (f.min !== undefined && Number(v) < Number(f.min)) return MSG.min[L](label, f.min);
  }
  if (f.minLength && v.length < f.minLength) return MSG.length[L](label, f.minLength);
  return "";
}

/**
 * A terminal choice that can be scrolled or searched (a town's English or Urdu name finds it). A hidden <select>
 * carries the field's name and value, so the form reads it like any other field.
 */
function EnquirySelect({ id, f, lang, hintId, invalid, onPicked }) {
  const [value, setValue] = useState("");
  const names = (v) => {
    const t = v ? getTerminal(v) : null;
    return t ? [t.city?.en, t.city?.ur, t.name?.en, t.name?.ur].filter(Boolean) : [];
  };
  return (
    <span className="relative block">
      <SearchSelect
        id={id}
        label={String(f.label)}
        value={value}
        onChange={(v) => { setValue(v); onPicked(); }}
        options={(f.options ?? []).map((o) => ({ value: o.value, label: o.label, texts: names(o.value) }))}
        lang={lang}
        placeholder={ui.chooseTerminal[lang]}
        error={invalid}
        describedBy={hintId}
      />
      <select tabIndex={-1} aria-hidden="true" name={f.name} value={value} onChange={() => {}} className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0">
        <option value="">{ui.chooseTerminal[lang]}</option>
        {f.options?.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </span>
  );
}

/** Terminal ids become town names; everything else is shown as typed. */
const shown = (f, v, lang) => (f.type === "select" && v ? getTerminal(v).city[lang] : v);

/** The enquiry as a WhatsApp message: a title line, the enquiry number for parcels, then one line per filled field. */
function waText(kind, lang, fields, values, ref) {
  const lines = [`New Khan: ${kindTitle[kind][lang]}`];
  if (ref) lines.push(`${ui.cargoRef[lang]}: ${ref}`);
  for (const f of fields) {
    const v = values[f.name];
    if (v && !(f.type === "checkbox" && v === "No")) lines.push(`${f.label}: ${shown(f, v, lang)}`);
  }
  return `https://wa.me/${company.whatsapp}?text=${encodeURIComponent(lines.join("\n"))}`;
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** A copy of the parcel enquiry in its own window, sized for A4, then the browser's print dialog (works in Urdu too). */
function openReceipt(lang, fields, done) {
  const w = window.open("", "_blank");
  if (!w) return window.print();
  const rows = fields
    .filter((f) => done.values[f.name])
    .map((f) => `<tr><th>${esc(f.label)}</th><td>${esc(shown(f, done.values[f.name], lang))}${f.name === "weight" ? " kg" : ""}</td></tr>`)
    .join("");
  const at = new Intl.DateTimeFormat(lang === "ur" ? "ur-PK" : "en-GB", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" }).format(new Date(done.at));
  w.document.write(`<!doctype html><html lang="${lang}" dir="${lang === "ur" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${esc(done.ref)}</title>
<style>
body{font:15px/1.5 "DM Sans","Noto Naskh Arabic",system-ui,sans-serif;color:#111;margin:32px}
header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;border-bottom:2px solid #111;padding-bottom:14px}
h1{font-size:26px;margin:0}.ref{font:700 26px/1 ui-monospace,monospace;color:#7a1f1f;letter-spacing:.05em}
small{color:#5f5f5f;text-transform:uppercase;letter-spacing:.12em;font-size:11px}
table{width:100%;border-collapse:collapse;margin-top:18px}th,td{text-align:start;padding:8px 10px;border-bottom:1px solid #ccc;vertical-align:top}th{width:38%;color:#444;font-weight:600}
p{color:#444;font-size:13px;margin-top:22px}
</style></head><body>
<header><div><h1>New Khan</h1><div>${esc(lang === "ur" ? "پارسل کی انکوائری" : "Parcel enquiry")}</div><div>${esc(at)}</div></div>
<div><small>${esc(ui.cargoRef[lang])}</small><div class="ref">${esc(done.ref)}</div></div></header>
<table>${rows}</table>
<p>${esc(lang === "ur" ? `یہ آپ کی انکوائری کی کاپی ہے، بکنگ نہیں۔ پارسل کا وزن، کرایہ اور بکنگ ٹرمینل پر ہو گی، اور پارسل نمبر وہیں آپ کی رسید پر ملے گا۔ ہیلپ لائن ${company.helpline}` : `This is a copy of your enquiry, not a booking. The parcel is weighed, charged and booked at the terminal, and you get the parcel number on your slip there. Helpline ${company.helpline}`)}</p>
<script>window.onload=function(){window.print()}</script>
</body></html>`);
  w.document.close();
}

/** Charter, cargo and contact enquiry form. */
export function EnquiryForm({ lang, kind, fields }) {
  const [state, setState] = useState("idle"); // idle | sending | sent | failed
  const [done, setDone] = useState(null); // { ref, values, at, wa }
  const [triedTel, setTriedTel] = useState(false); // send pressed: phone messages show under their fields
  const [errs, setErrs] = useState({}); // field name -> its message (after Send)

  async function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    // Anything missing or wrong: the message is under its field, the cursor goes to the first one, nothing is sent.
    const found = {};
    for (const f of fields) {
      const m = fieldProblem(f, form.elements.namedItem(f.name), lang);
      if (m) found[f.name] = m;
    }
    const isBad = (f) => found[f.name] || (f.type === "tel" && phoneMessage(String(fd.get(f.name) ?? ""), { required: f.required }));
    const first = fields.find(isBad);
    setErrs(found);
    if (first) {
      setTriedTel(true);
      document.getElementById(`f-${kind}-${first.name}`)?.focus();
      return;
    }
    const values = {};
    for (const f of fields) values[f.name] = f.type === "checkbox" ? (fd.get(f.name) ? "Yes" : "No") : String(fd.get(f.name) ?? "").trim();
    // Parcel enquiries get an enquiry number, so the sender can quote it on WhatsApp or the phone.
    const ref = kind === "cargo" ? newRef() : undefined;
    const at = new Date().toISOString();

    if (!W3_KEY) {
      const wa = waText(kind, lang, fields, values, ref);
      window.open(wa, "_blank", "noopener");
      setDone({ ref, values, at, wa });
      setState("sent");
      return;
    }

    setState("sending");
    try {
      const res = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          access_key: W3_KEY,
          subject: `New Khan ${kind} enquiry${ref ? ` ${ref}` : ""}`,
          from_name: "New Khan website",
          botcheck: String(fd.get("website") ?? ""),
          language: lang,
          reference: ref ?? "",
          ...values,
        }),
      });
      if (!res.ok) {
        toast(ui.sendFailed[lang], { kind: "error" });
        return setState("failed");
      }
      setDone({ ref, values, at });
      setState("sent");
      toast(ref ? `${ui.cargoRef[lang]}: ${ref}` : lang === "ur" ? "درخواست بھیج دی گئی" : "Enquiry sent", { body: ref ? ui.cargoSent[lang] : ui.sent[lang] });
    } catch {
      setState("failed");
    }
  }

  if (state === "sent") {
    return (
      <div role="status" className="card border-gold/60">
        {done?.ref ? (
          <>
            <p className="text-sm font-semibold uppercase tracking-widest text-mute">{ui.cargoRef[lang]}</p>
            <p className="ltr font-mono text-4xl font-bold tracking-wider text-[#7a1f1f]">{done.ref}</p>
            <p className="mt-3">{ui.cargoSent[lang]}</p>
            <dl className="mt-4 grid gap-2 rounded-xl bg-coal p-4 text-sm sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className="text-mute">{ui.item[lang]}</dt>
                <dd className="font-semibold text-black">{done.values.item}</dd>
              </div>
              <div>
                <dt className="text-mute">{ui.weight[lang]}</dt>
                <dd className="ltr font-semibold text-black">{done.values.weight} kg</dd>
              </div>
              <div>
                <dt className="text-mute">{ui.pieces[lang]}</dt>
                <dd className="ltr font-semibold text-black">{done.values.pieces}</dd>
              </div>
            </dl>
          </>
        ) : (
          !done?.wa && <p className="text-lg">{ui.sent[lang]}</p>
        )}
        {done?.wa && <p className={done.ref ? "mt-4 text-sm text-mute" : "text-lg"}>{handoff[lang]}</p>}
        <div className="mt-5 flex flex-wrap gap-3">
          {done?.ref && (
            <button type="button" onClick={() => openReceipt(lang, fields, done)} className="btn btn-gold btn-shine">
              {printReceipt[lang]}
            </button>
          )}
          {done?.wa && (
            <a href={done.wa} target="_blank" rel="noopener" className="btn btn-ghost">
              {reopen[lang]}
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    // noValidate: the form's own messages (above) instead of the browser's pop-ups. A message clears as its field changes.
    <form onSubmit={onSubmit} noValidate onChange={(e) => e.target.name && errs[e.target.name] && setErrs((x) => ({ ...x, [e.target.name]: "" }))} className="card relative grid gap-4 sm:grid-cols-2">
      {fields.map((f) => {
        const id = `f-${kind}-${f.name}`;
        const errId = errs[f.name] ? `${id}-err` : undefined;
        const hintId = [f.hint ? `${id}-hint` : "", errId ?? ""].filter(Boolean).join(" ") || undefined;
        if (f.type === "checkbox") {
          return (
            <label key={f.name} htmlFor={id} className="flex min-h-12 items-center gap-3 sm:col-span-2">
              <input id={id} name={f.name} type="checkbox" className="h-5 w-5 accent-[var(--color-gold)]" />
              <span>{f.label}</span>
            </label>
          );
        }
        return (
          <div key={f.name} className={f.type === "textarea" ? "sm:col-span-2" : ""}>
            <label htmlFor={id} className="label">
              {f.label}
              {f.required && <span className="text-gold"> *</span>}
            </label>
            {f.type === "textarea" ? (
              <textarea id={id} name={f.name} rows={f.name === "item" ? 3 : 4} required={f.required} minLength={f.minLength} maxLength={2000} aria-describedby={hintId} aria-invalid={Boolean(errId)} className="field" />
            ) : f.type === "select" ? (
              <EnquirySelect id={id} f={f} lang={lang} hintId={hintId} invalid={Boolean(errId)} onPicked={() => errs[f.name] && setErrs((x) => ({ ...x, [f.name]: "" }))} />
            ) : f.type === "tel" ? (
              <PhoneInput id={id} name={f.name} className="field" lang={lang} required={f.required} showErrors={triedTel} describedBy={hintId} />
            ) : (
              <input
                id={id}
                name={f.name}
                type={f.type}
                required={f.required}
                maxLength={200}
                min={f.min}
                step={f.step}
                defaultValue={f.defaultValue}
                aria-describedby={hintId}
                aria-invalid={Boolean(errId)}
                inputMode={f.type === "tel" ? "tel" : f.type === "number" ? "decimal" : undefined}
                autoComplete={f.name === "name" ? "name" : f.type === "tel" ? "tel" : f.type === "email" ? "email" : undefined}
                className="field"
              />
            )}
            {f.hint && <p id={`${id}-hint`} className="mt-1 text-xs text-mute">{f.hint}</p>}
            {errId && <p id={errId} role="alert" className="mt-1 text-sm text-red-700">{errs[f.name]}</p>}
          </div>
        );
      })}
      {/* Honeypot: hidden from people, bots fill it in. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div className="sm:col-span-2">
        <button type="submit" disabled={state === "sending"} className="btn btn-gold w-full sm:w-auto">
          {state === "sending" ? ui.sending[lang] : ui.send[lang]}
        </button>
        {state === "failed" && (
          <p role="alert" className="mt-3 text-sm text-amber-800">
            {ui.sendFailed[lang]}{" "}
            <a href={whatsappLink(lang)} target="_blank" rel="noopener" className="font-semibold underline">{lang === "ur" ? "واٹس ایپ" : "WhatsApp"}</a>
            {" · "}
            <a href={`tel:${company.helplineTel}`} className="font-semibold underline">
              <span className="ltr">{company.helpline}</span>
            </a>
          </p>
        )}
      </div>
    </form>
  );
}
