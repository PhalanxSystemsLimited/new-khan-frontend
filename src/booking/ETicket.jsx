import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { company, legalLine } from "../data/site";
import { bt } from "./strings";
import { TZ } from "./time";

/**
 * The e-ticket as an A4 document (English only): what "Download PDF" captures and what "Print ticket" prints.
 * The booking page itself is not printed any more. It sits outside the page (off screen, hidden from screen readers)
 * and only exists for a confirmed booking. Drawn by the browser, so passenger names typed in Urdu come out right.
 *
 * Pages: everything fits on one A4 for up to FIRST_WITH_END passengers; more go on further pages (no row is ever
 * cut), with the fare, QR code and terms on the last one. After drawing, a page that still runs over (very long
 * names on two lines) makes the counts smaller and the pages are drawn again, so nothing is ever cut off.
 */
export const ETICKET_ID = "nk-eticket";
const FIRST_WITH_END = 6; // rows on page 1 when the fare and terms also go there (a booking has at most 6 seats today)
const FIRST_ALONE = 10; // rows on page 1 when they go on a later page
const NEXT_WITH_END = 13;
const NEXT_ALONE = 19;

const CLASS = { economy: "Economy", executive: "Executive", business: "Business", sleeper: "Sleeper", ac: "AC" };
const BOOKED_BY = {
  web: ["New Khan Web", "New Khan Website"],
  mobile_app: ["New Khan App", "New Khan mobile app"],
  counter: ["New Khan Counter", "Booked at a New Khan terminal"],
  phone: ["New Khan Helpline", "Booked by phone"],
  agent: ["New Khan Agent", "Booked through an agent"],
  on_road: ["New Khan Conductor", "Booked on the bus"],
};

const part = (iso, o) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...o }).format(new Date(iso));
const time = (iso) => part(iso, { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase().replace(/\s/g, " ");
const dayMon = (iso) => `${part(iso, { day: "2-digit" })}-${part(iso, { month: "short" }).toUpperCase().slice(0, 3)}`;
const fullDate = (iso) => `${dayMon(iso)}-${part(iso, { year: "numeric" })}`;
const at = (iso) => `${time(iso)} on ${part(iso, { day: "2-digit" })}-${part(iso, { month: "short" }).slice(0, 3)}-${part(iso, { year: "numeric" })}`;
const money = (n) => `Rs ${Number(n || 0).toLocaleString("en-US")}`;
const city = (trip, side) => (side === "from" ? trip.fromCity ?? trip.fromName?.en : trip.toCity ?? trip.toName?.en) ?? "";
// Long city names (Dera Ismail Khan) get smaller type so the journey line never runs over.
const citySize = (name) => (name.length > 14 ? 20 : name.length > 10 ? 24 : 30);

/** The rows of the table: every passenger on every bus of the booking. */
function rowsOf(b) {
  return b.legs.flatMap((l, li) =>
    b.passengers.map((p, pi) => ({
      key: `${li}-${pi}`,
      name: p.name,
      coupon: p.ticketNo ?? `${b.ref} / ${li + 1} / ${pi + 1}`,
      routeCode: l.trip.routeCode ?? "",
      route: `${city(l.trip, "from")} to ${city(l.trip, "to")}`,
      date: fullDate(l.trip.departAt),
      fareType: CLASS[l.trip.busClass ?? l.trip.busType] ?? "AC",
      seat: l.seats[pi] ?? "",
    })),
  );
}

/** Splits the rows over pages; the last page also carries the fare, QR code and terms. */
function paginate(rows, squeeze) {
  const cap = (n) => Math.max(1, n - squeeze);
  if (rows.length <= cap(FIRST_WITH_END)) return [rows];
  const pages = [rows.slice(0, cap(FIRST_ALONE))];
  let rest = rows.slice(cap(FIRST_ALONE));
  while (rest.length > cap(NEXT_WITH_END)) {
    pages.push(rest.slice(0, cap(NEXT_ALONE)));
    rest = rest.slice(cap(NEXT_ALONE));
  }
  pages.push(rest); // may be empty: then the last page holds only the fare and terms
  return pages;
}

const CSS = `
#${ETICKET_ID} { position: fixed; left: -12000px; top: 0; width: 794px; pointer-events: none; }
#${ETICKET_ID} .etk-page { box-sizing: border-box; width: 794px; height: 1123px; padding: 36px 46px 30px; background: #fff; color: #111;
  font-family: Arial, Helvetica, sans-serif; font-size: 12px; line-height: 1.4; display: flex; flex-direction: column; position: relative; overflow: hidden; }
#${ETICKET_ID} .etk-page + .etk-page { margin-top: 24px; }
#${ETICKET_ID} * { box-sizing: border-box; }
#${ETICKET_ID} .etk-top { display: grid; grid-template-columns: 1fr 1fr auto; align-items: end; gap: 16px; padding-bottom: 10px; border-bottom: 2px solid #111; }
#${ETICKET_ID} .etk-title { font-size: 34px; font-weight: 700; letter-spacing: -.5px; line-height: 1; }
#${ETICKET_ID} .etk-brand { font-size: 15px; letter-spacing: .5px; }
#${ETICKET_ID} .etk-ref-k { font-size: 10px; letter-spacing: 1px; color: #555; text-transform: uppercase; }
#${ETICKET_ID} .etk-ref { font-family: "Courier New", Courier, monospace; font-weight: 700; font-size: 21px; color: #8b1a1a; letter-spacing: 1px; }
#${ETICKET_ID} .etk-stamps { display: flex; gap: 120px; margin-top: 10px; font-size: 11.5px; }
#${ETICKET_ID} .etk-stamps span::before { content: ""; display: inline-block; width: 11px; height: 11px; border: 1.2px solid #333; vertical-align: -2px; margin-right: 6px; }
#${ETICKET_ID} .etk-who { display: grid; grid-template-columns: 210px 1fr 250px; gap: 24px; align-items: center; margin-top: 10px; padding-bottom: 12px; border-bottom: 2px solid #111; }
#${ETICKET_ID} .etk-logo { width: 165px; height: auto; display: block; }
#${ETICKET_ID} .etk-muted { color: #666; }
#${ETICKET_ID} .etk-by-name { font-size: 15px; font-weight: 700; margin-top: 4px; }
#${ETICKET_ID} .etk-contact { border: 1.5px dotted #888; padding: 12px 14px; }
#${ETICKET_ID} .etk-contact b { display: block; font-size: 19px; margin-top: 4px; }
#${ETICKET_ID} .etk-pax { display: grid; grid-template-columns: minmax(0, 1fr) 200px; gap: 16px; padding: 10px 0 10px; border-bottom: 1px solid #bbb; }
#${ETICKET_ID} .etk-pax-line { display: flex; align-items: baseline; gap: 10px; min-width: 0; white-space: nowrap; }
#${ETICKET_ID} .etk-pax-name { font-size: 15px; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
#${ETICKET_ID} .etk-notice { display: grid; grid-template-columns: 28px 1fr; gap: 16px; align-items: center; margin: 10px 0 12px; font-size: 11.5px; }
#${ETICKET_ID} .etk-bang { width: 28px; height: 28px; border-radius: 50%; background: #111; color: #fff; font-weight: 700; display: flex; align-items: center; justify-content: center; font-size: 15px; }
#${ETICKET_ID} .etk-journey { border-top: 2px solid #111; border-bottom: 2px solid #111; padding: 10px 0 10px; }
#${ETICKET_ID} .etk-jrow { display: grid; grid-template-columns: 120px 1fr 150px; gap: 16px; align-items: start; }
#${ETICKET_ID} .etk-day { font-size: 14px; }
#${ETICKET_ID} .etk-date { font-family: Georgia, "Times New Roman", serif; font-size: 24px; color: #8a6d1c; margin-top: 4px; }
#${ETICKET_ID} .etk-line { display: grid; grid-template-columns: auto 1fr auto; gap: 14px; align-items: start; }
#${ETICKET_ID} .etk-city { font-weight: 700; color: #8a6d1c; line-height: 1.05; text-transform: uppercase; }
#${ETICKET_ID} .etk-time { font-weight: 700; font-size: 13px; margin-top: 6px; }
#${ETICKET_ID} .etk-mid { text-align: center; padding-top: 4px; font-size: 13px; }
#${ETICKET_ID} .etk-rule { position: relative; height: 1px; background: #999; margin: 14px 4px 0; }
#${ETICKET_ID} .etk-rule::before, #${ETICKET_ID} .etk-rule::after { content: ""; position: absolute; top: -3px; width: 7px; height: 7px; border-radius: 50%; background: #999; }
#${ETICKET_ID} .etk-rule::before { left: -3px; } #${ETICKET_ID} .etk-rule::after { right: -3px; }
#${ETICKET_ID} .etk-svc { font-size: 13px; line-height: 1.9; padding-top: 4px; }
#${ETICKET_ID} .etk-board { margin: 8px 0 0 136px; font-size: 10.5px; color: #555; }
#${ETICKET_ID} table { width: 100%; border-collapse: collapse; margin-top: 14px; }
#${ETICKET_ID} th { text-align: left; font-size: 11.5px; font-weight: 700; padding: 0 6px 8px 0; border-bottom: 1.5px solid #111; }
#${ETICKET_ID} td { padding: 6px 6px 6px 0; vertical-align: top; font-size: 11.5px; border-bottom: 1px solid #e3e3e3; }
#${ETICKET_ID} td .etk-coupon { font-family: "Courier New", Courier, monospace; font-size: 11px; color: #444; margin-top: 2px; }
#${ETICKET_ID} .etk-n { overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
#${ETICKET_ID} .etk-r { text-align: right; padding-right: 0; }
#${ETICKET_ID} .etk-end { display: grid; grid-template-columns: 1fr 150px; gap: 24px; margin-top: 16px; padding-top: 12px; border-top: 2px solid #111; }
#${ETICKET_ID} .etk-paid { font-size: 26px; font-weight: 700; margin: 6px 0 8px; }
#${ETICKET_ID} .etk-qr { width: 108px; height: 108px; margin-left: auto; }
#${ETICKET_ID} .etk-qr svg { display: block; width: 100%; height: 100%; }
#${ETICKET_ID} .etk-qr-k { font-size: 10px; color: #555; text-align: right; margin-top: 4px; }
#${ETICKET_ID} .etk-terms { margin-top: 10px; font-size: 10.5px; color: #444; }
#${ETICKET_ID} .etk-terms b { color: #111; font-size: 11.5px; }
#${ETICKET_ID} .etk-terms ol { margin: 6px 0 0; padding-left: 16px; list-style: decimal; }
#${ETICKET_ID} .etk-terms li { margin: 2px 0; }
#${ETICKET_ID} .etk-cont { display: flex; justify-content: space-between; align-items: end; padding-bottom: 10px; border-bottom: 2px solid #111; }
#${ETICKET_ID} .etk-cont + .etk-end { border-top: 0; margin-top: 8px; }
#${ETICKET_ID} .etk-foot { margin-top: auto; padding-top: 12px; display: flex; justify-content: space-between; gap: 16px; font-size: 10px; color: #666; }
@media print {
  @page { size: A4 portrait; margin: 0; }
  body > *:not(#${ETICKET_ID}) { display: none !important; }
  html, body { background: #fff !important; }
  #${ETICKET_ID} { position: static; left: auto; width: auto; }
  #${ETICKET_ID} .etk-page + .etk-page { margin-top: 0; }
  #${ETICKET_ID} .etk-page { break-after: page; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  #${ETICKET_ID} .etk-page:last-child { break-after: auto; }
}`;

function Footer({ page, pages, made }) {
  return (
    <div className="etk-foot">
      <span>{page} of {pages}</span>
      <span>{legalLine("en")}</span>
      <span>{made} PKT</span>
    </div>
  );
}

/** One confirmed booking (BookingView's `b`) as the A4 e-ticket. Renders into document.body. */
export function ETicket({ b }) {
  const [squeeze, setSqueeze] = useState(0);
  const root = useRef(null);
  const show = typeof document !== "undefined" && b?.status === "CONFIRMED";
  // A page whose content runs past the A4 height: fewer rows per page, and draw again.
  useLayoutEffect(() => {
    if (!show || !root.current) return;
    const over = [...root.current.querySelectorAll(".etk-page")].some((pg) => pg.scrollHeight > pg.clientHeight + 1);
    if (over && squeeze < 12) setSqueeze((s) => s + 1);
  });
  if (!show) return null;
  const leg = b.legs[0];
  const rows = rowsOf(b);
  const pages = paginate(rows, squeeze);
  const by = BOOKED_BY[b.channel ?? "web"] ?? BOOKED_BY.web;
  const made = part(new Date().toISOString(), { day: "2-digit", month: "2-digit", year: "numeric" }) + ", " + part(new Date().toISOString(), { hour: "2-digit", minute: "2-digit", hour12: false });
  const ticketed = b.payment?.paidAt ?? b.confirmedAt;
  const discount = Number(b.discount) || 0;
  const paid = b.payment?.amount ?? b.total;
  const seats = b.legs.map((l) => l.seats.join(", ")).join(" | ");

  const head = (
    <>
      <div className="etk-top">
        <div className="etk-title">e-ticket</div>
        <div className="etk-brand">NEW KHAN</div>
        <div>
          <div className="etk-ref-k">Booking reference</div>
          <div className="etk-ref">{b.ref}</div>
        </div>
      </div>
      {(b.createdAt || ticketed) && (
        <div className="etk-stamps">
          {b.createdAt && <span>Reserved at {at(b.createdAt)}</span>}
          {ticketed && <span>Ticketed at {at(ticketed)}</span>}
        </div>
      )}
      <div className="etk-who">
        <img className="etk-logo" src="/new-khan-logo-2026.png" alt="New Khan" />
        <div>
          <div className="etk-muted">Booked by:</div>
          <div className="etk-by-name">{by[0]}</div>
          <div className="etk-muted" style={{ fontWeight: 700 }}>{by[1]}</div>
        </div>
        <div className="etk-contact">
          <span className="etk-muted">www.newkhan.pk</span>
          <b>{company.helpline}</b>
        </div>
      </div>
      <div className="etk-pax">
        <div>
          {/* One line: a very long name ends in "…" here; the table below has every name in full. */}
          <div className="etk-pax-line">
            <span className="etk-pax-name">{b.passengers[0]?.name}</span>
            {b.passengers.length > 1 && <span className="etk-muted">+ {b.passengers.length - 1} more</span>}
            <span>{b.ref}</span>
          </div>
          {b.contactPhone && <div className="etk-muted" style={{ marginTop: 4, paddingLeft: 16 }}>Tel {b.contactPhone}</div>}
        </div>
        <div>
          <b>{leg.trip.routeCode ?? `${city(leg.trip, "from")} to ${city(leg.trip, "to")}`}</b>
          <div style={{ marginTop: 4 }}>Seat{rows.length > 1 ? "s" : ""}: {seats}</div>
        </div>
      </div>
      <div className="etk-notice">
        <div className="etk-bang">!</div>
        <div>
          NOTICE: Reach the departure terminal at least 30 minutes before departure with this e-ticket or the booking reference.
          <br />
          Carry your CNIC (or B-form for children). Seats are not held after the bus leaves.
        </div>
      </div>
      {b.legs.map((l, i) => {
        const from = city(l.trip, "from");
        const to = city(l.trip, "to");
        return (
          <div key={i} className="etk-journey" style={i ? { borderTop: 0 } : undefined}>
            <div className="etk-jrow">
              <div>
                <div className="etk-day">{part(l.trip.departAt, { weekday: "long" })}</div>
                <div className="etk-date">{dayMon(l.trip.departAt)}</div>
              </div>
              <div className="etk-line">
                <div>
                  <div className="etk-city" style={{ fontSize: citySize(from) }}>{from}</div>
                  <div className="etk-time">{time(l.trip.departAt)}</div>
                </div>
                <div className="etk-mid">
                  {l.trip.routeName ?? `${from} to ${to}`}
                  <div className="etk-rule" />
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className="etk-city" style={{ fontSize: citySize(to) }}>{to}</div>
                  {l.trip.arriveAt && l.trip.arriveAt !== l.trip.departAt && <div className="etk-time">{time(l.trip.arriveAt)}</div>}
                </div>
              </div>
              <div className="etk-svc">
                {l.trip.routeCode && <div>{l.trip.routeCode}</div>}
                <div>{CLASS[l.trip.busClass ?? l.trip.busType] ?? "AC"}</div>
              </div>
            </div>
            <div className="etk-board">
              Boarding: {l.trip.boardingTerminal ?? from}
              {l.trip.boardingAddress ? `, ${l.trip.boardingAddress}` : ""}
            </div>
          </div>
        );
      })}
    </>
  );

  const table = (list) =>
    list.length > 0 && (
      <table>
        <thead>
          <tr>
            <th style={{ width: "34%" }}>ticket / coupon</th>
            <th>route</th>
            <th>date</th>
            <th>fare type</th>
            <th className="etk-r">seat</th>
            <th className="etk-r">status</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.key}>
              <td>
                <div className="etk-n">{r.name}</div>
                <div className="etk-coupon">{r.coupon}</div>
              </td>
              <td>{r.routeCode || r.route}</td>
              <td style={{ fontFamily: "Georgia, serif" }}>{r.date}</td>
              <td>{r.fareType}</td>
              <td className="etk-r">{r.seat}</td>
              <td className="etk-r" style={{ fontWeight: 700 }}>OK</td>
            </tr>
          ))}
        </tbody>
      </table>
    );

  const end = (
    <>
      <div className="etk-end">
        <div>
          <div className="etk-muted">Fare paid</div>
          <div className="etk-paid">{money(paid)}</div>
          {discount > 0 && <div className="etk-muted">Fare {money(Number(b.total) + discount)}, promo code −{money(discount)}</div>}
          {b.payment ? (
            <div className="etk-muted" style={{ marginTop: 4 }}>
              Paid by {bt(b.payment.method, "en")} | transaction {b.payment.txnId}
              {b.payment.paidAt ? ` | ${at(b.payment.paidAt)}` : ""}
            </div>
          ) : (
            Number(paid) === 0 && <div className="etk-muted" style={{ marginTop: 4 }}>Covered in full by a promo code</div>
          )}
        </div>
        {b.ticketQr?.svg && (
          <div>
            {/* SVG made by the server's QR library from the ticket's check link (/t/<code>). */}
            <div className="etk-qr" dangerouslySetInnerHTML={{ __html: b.ticketQr.svg }} />
            <div className="etk-qr-k">Scan to check this ticket</div>
          </div>
        )}
      </div>
      <div className="etk-terms">
        <b>Terms</b>
        <ol>
          <li>The seats are allotted as shown and may be changed only by New Khan staff.</li>
          <li>Each passenger may carry one suitcase up to 20 kg in the hold and one small hand bag free of charge.</li>
          <li>Cancellations, refunds and date changes follow the Refund and cancellation policy at www.newkhan.pk/en/policies.</li>
          <li>Helpline {company.helpline} | {company.email}</li>
        </ol>
      </div>
    </>
  );

  return createPortal(
    <div id={ETICKET_ID} ref={root} aria-hidden="true" inert="">
      <style>{CSS}</style>
      {pages.map((list, i) => (
        <div key={i} className="etk-page">
          {i === 0 ? (
            head
          ) : (
            <div className="etk-cont">
              <div className="etk-title" style={{ fontSize: 26 }}>e-ticket <span style={{ fontSize: 14, fontWeight: 400 }}>continued</span></div>
              <div>
                <div className="etk-ref-k">Booking reference</div>
                <div className="etk-ref">{b.ref}</div>
              </div>
            </div>
          )}
          {table(list)}
          {i === pages.length - 1 && end}
          <Footer page={i + 1} pages={pages.length} made={made} />
        </div>
      ))}
    </div>,
    document.body,
  );
}
