import { forwardRef, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LegalDocBody } from "../components/PolicyPage";
import { legalDoc, legalUpdated } from "../data/legal";
import { href } from "../lib/links";
import { bt } from "./strings";

/** The policies' version a customer agrees to: their "last updated" date (kept on the booking). */
export const termsVersion = () => legalUpdated.en;

/** Puts elements into a translated sentence: "I agree to the {terms} and the {privacy}." */
function withParts(text, parts) {
  return text.split(/(\{\w+\})/).map((piece, i) => {
    const k = piece.match(/^\{(\w+)\}$/)?.[1];
    return k && parts[k] ? <span key={i}>{parts[k]}</span> : piece;
  });
}

/**
 * Checkout: "I agree to the Terms and conditions and the Privacy policy." Each name opens the full policy in a
 * window over the checkout, with "Back to checkout", so the seats and everything typed stay as they are.
 * Native <dialog>: focus stays inside and Escape closes it.
 */
export const AgreeTerms = forwardRef(function AgreeTerms({ lang, checked, onChange, error }, boxRef) {
  const dlg = useRef(null);
  const [doc, setDoc] = useState(null);
  const open = (id) => {
    setDoc(legalDoc(id));
    dlg.current?.showModal();
  };
  const linkBtn = (id, key) => (
    <button type="button" onClick={() => open(id)} className="font-semibold text-black underline underline-offset-4">
      {bt(key, lang)}
    </button>
  );
  return (
    <section className="card mt-4" aria-labelledby="agree-h">
      <h2 id="agree-h" className="h3 text-black">{bt("agreeHeading", lang)}</h2>
      <div className="mt-3 flex items-start gap-3">
        <input
          ref={boxRef}
          id="f-agree"
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "e-agree" : "h-agree"}
          className="mt-1 h-5 w-5 shrink-0 accent-black"
        />
        <div>
          {/* The label is the sentence; the two names inside are buttons that open the policy. */}
          <label htmlFor="f-agree" className="text-black">
            {withParts(bt("agreeTerms", lang), { terms: linkBtn("terms", "agreeTermsLink"), privacy: linkBtn("privacy", "agreePrivacyLink") })}
          </label>
          <p id="h-agree" className="mt-1 text-sm text-mute">{bt("agreeRead", lang)}</p>
          {error && <p id="e-agree" role="alert" className="mt-1 text-sm font-semibold text-red-700">{error}</p>}
        </div>
      </div>

      <dialog
        ref={dlg}
        aria-labelledby="agree-doc-h"
        className="m-auto max-h-[88dvh] w-[min(94vw,46rem)] overflow-hidden rounded-2xl border-2 border-black p-0 backdrop:bg-black/60"
        dir={lang === "ur" ? "rtl" : "ltr"}
        onClose={() => setDoc(null)}
      >
        {doc && (
          <div className="flex max-h-[88dvh] flex-col">
            <div className="flex items-center justify-between gap-3 border-b-2 border-black px-5 py-3">
              <h2 id="agree-doc-h" className="h3 text-black">{doc.title[lang]}</h2>
              <button type="button" onClick={() => dlg.current?.close()} className="btn btn-gold !min-h-10 shrink-0 !px-4 !py-1 text-sm">{bt("backToCheckout", lang)}</button>
            </div>
            <div className="overflow-y-auto px-5 py-5">
              <p className="mb-5 text-sm text-mute">{doc.summary?.[lang]}</p>
              <LegalDocBody doc={doc} lang={lang} headingLevel="h3" />
              <button type="button" onClick={() => dlg.current?.close()} className="btn btn-gold mt-6 w-full sm:w-auto">{bt("backToCheckout", lang)}</button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
});

/** Payment page: "By paying you accept the Terms and the Refund policy." (links open the policy pages in a new tab) */
export function PayAgreeNote({ lang }) {
  const a = (path, key) => (
    <Link to={href(lang, path)} target="_blank" rel="noopener" className="font-semibold text-black underline underline-offset-4">{bt(key, lang)}</Link>
  );
  return <p className="mt-3 text-sm text-mute">{withParts(bt("payAgreeNote", lang), { terms: a("/terms", "agreeTermsLink"), refund: a("/policies#refund", "agreeRefundLink") })}</p>;
}
