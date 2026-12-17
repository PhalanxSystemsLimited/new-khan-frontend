import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { acceptAll, CATEGORIES, closePreferencesModal, openPreferencesModal, privacySignal, rejectAll, savePreferences, useConsent } from "../lib/consent";
import { href } from "../lib/links";
import { applyTrackers, needsConsent, usedCategories } from "../lib/trackers";
import { xt } from "./parts";

const LANG_KEY = "nk_lang_choice";

const TEXT = {
  necessary: {
    t: ["Strictly necessary", "لازمی"],
    d: [
      "Keeps you signed in, remembers the booking you are making and the language you picked, and keeps payments safe. The website cannot work without these, so they are always on.",
      "آپ کو سائن اِن رکھتی ہیں، بکنگ کے دوران آپ کی بکنگ اور منتخب زبان یاد رکھتی ہیں، اور ادائیگی کو محفوظ رکھتی ہیں۔ ان کے بغیر ویب سائٹ نہیں چل سکتی، اس لیے یہ ہمیشہ آن رہتی ہیں۔",
    ],
  },
  functional: {
    t: ["Functional", "سہولت"],
    d: ["Extra conveniences, such as remembering your usual route.", "اضافی سہولتیں، جیسے آپ کا معمول کا روٹ یاد رکھنا۔"],
  },
  analytics: {
    t: ["Analytics", "تجزیہ"],
    d: ["Counts visits and how pages are used, so we can improve the website. No one is identified by name.", "وزٹس اور صفحات کے استعمال کی گنتی، تاکہ ہم ویب سائٹ بہتر بنا سکیں۔ کسی کی نام سے شناخت نہیں ہوتی۔"],
  },
  marketing: {
    t: ["Marketing", "مارکیٹنگ"],
    d: ["Lets advertising partners show you New Khan offers on other websites and measure them.", "اشتہاری شراکت داروں کو دوسری ویب سائٹس پر آپ کو نیو خان کی پیشکشیں دکھانے اور ان کی پیمائش کی اجازت دیتی ہیں۔"],
  },
};

/** Adds the scripts the visitor has allowed (none until they choose). Renders nothing. */
export function ConsentScripts() {
  const { consent, ready } = useConsent();
  useEffect(() => {
    if (ready) applyTrackers(consent);
  }, [consent, ready]);
  return null;
}

/**
 * The cookie banner and the Cookie settings window. The banner only appears when a tracker is registered in
 * lib/trackers.js (none today), the visitor has not chosen yet, and their browser does not send a privacy signal.
 * It waits for the language and notice pop-ups, so pop-ups never stack. Cookie settings (footer) always works.
 */
export function CookieConsent({ lang }) {
  const { ready, choice, modalOpen } = useConsent();
  const [bannerReady, setBannerReady] = useState(false);
  const wanted = ready && !choice && needsConsent() && !privacySignal();

  // Wait until the language pop-up has been answered and no other pop-up is open.
  useEffect(() => {
    if (!wanted) return undefined;
    let t = null;
    const langChosen = () => {
      try {
        return Boolean(localStorage.getItem(LANG_KEY));
      } catch {
        return true;
      }
    };
    const tick = () => {
      if (langChosen() && !document.querySelector(".pk-langwrap")) setBannerReady(true);
      else t = setTimeout(tick, 600);
    };
    t = setTimeout(tick, 800);
    return () => clearTimeout(t);
  }, [wanted]);

  return (
    <>
      {wanted && bannerReady && !modalOpen && <Banner lang={lang} />}
      {modalOpen && <Preferences lang={lang} />}
    </>
  );
}

function Banner({ lang }) {
  return (
    <div className="pk-ck" role="dialog" aria-modal="false" aria-labelledby="pk-ck-t" aria-describedby="pk-ck-d">
      <div className="pk-ck-in">
        <div className="pk-ck-text">
          <p id="pk-ck-t" className="pk-ck-title">{xt(lang, "Cookies on New Khan", "نیو خان پر کوکیز")}</p>
          <p id="pk-ck-d">
            {xt(lang, "We use the cookies the website needs to work. With your permission we would also use optional ones, as explained in our", "ہم وہ کوکیز استعمال کرتے ہیں جو ویب سائٹ چلانے کے لیے ضروری ہیں۔ آپ کی اجازت سے ہم اختیاری کوکیز بھی استعمال کریں گے، جیسا کہ ہماری")}{" "}
            <Link to={href(lang, "/privacy")}>{xt(lang, "Privacy policy", "رازداری کی پالیسی")}</Link>
            {xt(lang, ". You can change your choice at any time in Cookie settings.", " میں بتایا گیا ہے۔ آپ کوکی سیٹنگز میں کسی بھی وقت اپنا انتخاب بدل سکتے ہیں۔")}
          </p>
        </div>
        <div className="pk-ck-actions">
          <button type="button" className="pk-ck-btn" onClick={rejectAll}>{xt(lang, "Reject all", "سب مسترد کریں")}</button>
          <button type="button" className="pk-ck-btn" onClick={acceptAll}>{xt(lang, "Accept all", "سب قبول کریں")}</button>
          <button type="button" className="pk-ck-link" onClick={openPreferencesModal}>{xt(lang, "Manage preferences", "ترجیحات منتخب کریں")}</button>
        </div>
      </div>
    </div>
  );
}

function Preferences({ lang }) {
  const { consent, choice } = useConsent();
  const used = usedCategories();
  const [prefs, setPrefs] = useState(() => ({ ...consent }));
  const box = useRef(null);
  const back = useRef(typeof document !== "undefined" ? document.activeElement : null);

  useEffect(() => {
    const el = box.current;
    document.body.style.overflow = "hidden";
    el?.querySelector("[data-first]")?.focus();
    const key = (e) => {
      if (e.key === "Escape") return closePreferencesModal();
      if (e.key !== "Tab" || !el) return;
      // Keep the keyboard inside the window while it is open.
      const f = [...el.querySelectorAll("button:not([disabled]), a[href]")];
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
    };
    document.addEventListener("keydown", key);
    const opener = back.current;
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", key);
      if (opener && document.contains(opener)) opener.focus?.();
    };
  }, []);

  const row = (k, on, locked) => {
    const notUsed = !locked && !used.has(k);
    return (
      <li key={k} className="pk-ck-row">
        <div>
          <p className="pk-ck-row-t" id={`pk-ck-${k}`}>{xt(lang, ...TEXT[k].t)}</p>
          <p className="pk-ck-row-d" id={`pk-ck-${k}-d`}>
            {xt(lang, ...TEXT[k].d)}
            {notUsed && <em> {xt(lang, "Not used on this website at present.", "اس وقت ویب سائٹ پر استعمال نہیں ہوتیں۔")}</em>}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby={`pk-ck-${k}`}
          aria-describedby={`pk-ck-${k}-d`}
          disabled={locked}
          className="pk-ck-switch"
          onClick={() => !locked && setPrefs((p) => ({ ...p, [k]: !p[k] }))}
        >
          <span aria-hidden className="pk-ck-knob" />
          <span className="sr-only">{on ? xt(lang, "On", "آن") : xt(lang, "Off", "آف")}</span>
        </button>
      </li>
    );
  };

  return (
    <div className="pk-langwrap pk-ckwrap" onClick={(e) => e.target === e.currentTarget && closePreferencesModal()}>
      <div ref={box} className="pk-ckpop" role="dialog" aria-modal="true" aria-labelledby="pk-ckp-t" aria-describedby="pk-ckp-d">
        <button type="button" data-first className="pk-langpop-x" aria-label={xt(lang, "Close", "بند کریں")} onClick={closePreferencesModal}>
          <svg aria-hidden viewBox="0 0 24 24" width="16" height="16">
            <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
        <p className="pk-ckpop-t" id="pk-ckp-t">{xt(lang, "Cookie settings", "کوکی سیٹنگز")}</p>
        <p className="pk-ckpop-d" id="pk-ckp-d">
          {xt(lang, "Choose which cookies New Khan may use in this browser. Optional ones stay off unless you turn them on.", "منتخب کریں کہ نیو خان اس براؤزر میں کون سی کوکیز استعمال کر سکتا ہے۔ اختیاری کوکیز اس وقت تک بند رہتی ہیں جب تک آپ انہیں آن نہ کریں۔")}{" "}
          <Link to={href(lang, "/privacy")} onClick={closePreferencesModal}>{xt(lang, "Privacy policy", "رازداری کی پالیسی")}</Link>
        </p>
        {!choice && privacySignal() && (
          <p className="pk-ckpop-note">{xt(lang, "Your browser asks websites not to track you, so all optional cookies are off.", "آپ کا براؤزر ویب سائٹس سے ٹریک نہ کرنے کی درخواست کرتا ہے، اس لیے تمام اختیاری کوکیز بند ہیں۔")}</p>
        )}
        <ul className="pk-ck-list">
          {row("necessary", true, true)}
          {CATEGORIES.map((k) => row(k, prefs[k], false))}
        </ul>
        <div className="pk-ckpop-actions">
          <button type="button" className="pk-ck-btn" onClick={rejectAll}>{xt(lang, "Reject all", "سب مسترد کریں")}</button>
          <button type="button" className="pk-ck-btn" onClick={() => savePreferences(prefs)}>{xt(lang, "Save choices", "انتخاب محفوظ کریں")}</button>
          <button type="button" className="pk-ck-btn" onClick={acceptAll}>{xt(lang, "Accept all", "سب قبول کریں")}</button>
        </div>
      </div>
    </div>
  );
}
