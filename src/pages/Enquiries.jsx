import { EnquiryPage } from "../components/EnquiryPage";
import { usePageMeta } from "../components/parts";
import { cargoOrCharterNote, company } from "../data/site";
import { u } from "../lib/i18n";
import { useLang } from "../lib/useLang";

/** Parcels and cargo: a parcel enquiry (price quote) with an enquiry number and a printable copy. The parcel itself is booked at a terminal. */
export function Cargo() {
  const lang = useLang();
  const ur = lang === "ur";
  usePageMeta(
    ur ? "کارگو اور پارسل کی درخواست" : "Cargo and parcel enquiry",
    ur
      ? `نیو خان کی بسوں پر لاہور اور ہمارے روٹس کے دیگر شہروں کے درمیان پارسل اور کارگو بھیجیں۔ آن لائن درخواست بھیجیں یا ${company.helpline} پر کال کریں۔`
      : `Send parcels and cargo on New Khan buses between Lahore and the other cities on our routes. Send an enquiry online or call ${company.helpline}.`,
  );
  return (
    <EnquiryPage
      lang={lang}
      kind="cargo"
      navLabel={u("navCargo", lang)}
      banner={{ src: "/images/services/cargo-2026.webp", alt: ur ? "ٹرمینل پر بس میں پارسل لوڈ ہو رہے ہیں" : "Terminal staff loading parcels into a coach" }}
      title={ur ? "کارگو اور پارسل" : "Cargo and parcels"}
      aside={
        <ul className="mt-5 list-disc space-y-2 border-t border-line ps-5 pt-4 text-sm text-mute">
          {(ur
            ? ["ہمارے ٹرمینلز کے درمیان شیڈول بسوں پر", "ریٹ وزن اور سائز کے حساب سے، فون یا واٹس ایپ پر", "سامان کی درست تفصیل اور کلوگرام میں وزن لکھیں", "بکنگ، وزن اور ادائیگی ٹرمینل پر؛ پارسل نمبر وہیں ملنے والی رسید پر ہو گا"]
            : ["Between our terminals on scheduled buses", "Rate depends on weight and size, quoted by phone or WhatsApp", "Write the exact item and its weight in kg", "Booked, weighed and paid at the terminal; your parcel number is on the slip you get there"]
          ).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      }
      intro={(ur ? "سامان کی درست تفصیل اور وزن لکھیں۔ آپ کو انکوائری نمبر ملے گا۔ پارسل ٹرمینل پر بُک اور ادا ہوتا ہے۔ " : "Tell us exactly what you are sending and its weight. You get an enquiry number. The parcel itself is booked and paid at the terminal. ") + cargoOrCharterNote[lang]}
    />
  );
}

/** Charter a bus: weddings, tours, teams and company trips. */
export function Charter() {
  const lang = useLang();
  const ur = lang === "ur";
  usePageMeta(
    ur ? "بس کرائے پر: چارٹر کی درخواست" : "Charter a bus: send an enquiry",
    ur
      ? `شادی، خاندانی سیر، ٹور، ٹیم یا کمپنی کے سفر کے لیے نیو خان کی اے سی بس کرائے پر لیں۔ آن لائن درخواست بھیجیں یا ${company.helpline} پر کال کریں۔`
      : `Charter a New Khan AC bus for weddings, family trips, tours, teams and company travel. Send an enquiry online or call ${company.helpline}.`,
  );
  return (
    <EnquiryPage
      lang={lang}
      kind="charter"
      navLabel={u("navCharter", lang)}
      banner={{ src: "/images/services/charter-2026.webp", alt: ur ? "مسافر نیو خان کی بس میں سوار ہو رہے ہیں" : "A group boarding a New Khan coach" }}
      title={ur ? "بس کرائے پر لیں" : "Charter a bus"}
      intro={(ur ? "شادی، سیر، ٹیم یا کمپنی کے سفر کی تفصیل بھیجیں۔ " : "Tell us about your wedding, tour, team or company trip. ") + cargoOrCharterNote[lang]}
    />
  );
}
