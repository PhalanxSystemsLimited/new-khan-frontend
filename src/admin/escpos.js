/**
 * Counter tickets for small Bluetooth receipt printers (MPT-II and similar: 57/58 mm paper, 48 mm / 384 dots
 * printed, ESC/POS commands), printed from an Android phone through the free RawBT app.
 *
 * A website cannot talk to these printers itself (Chrome's Web Bluetooth does not reach "classic" Bluetooth
 * printers), so the ticket is built here as printer commands and handed to RawBT with an Android "intent" link.
 * RawBT sends it to the paired printer straight away (with "print without preview" switched on in RawBT).
 *
 * The ticket has the same content as the printed ticket page (TicketPrint): heading, PNR, journey, seats, money,
 * status and the check QR code, which the printer draws itself (sharp, and a few bytes instead of a picture).
 * Text is plain ASCII: the printer's own character set has no Urdu, so other letters are simplified or dropped.
 */

const TZ = "Asia/Karachi";
export const LINE = 32; // characters per line, standard font (12 x 24 dots) on 384 dots

/* ------------------------------------------------------------------ the print method of this device */

const MODE_KEY = "nk-print-mode";
/** "screen": the device's own print window (computers; kiosk printing). "rawbt": Bluetooth printer via RawBT. */
export function printMode() {
  try {
    return localStorage.getItem(MODE_KEY) === "rawbt" ? "rawbt" : "screen";
  } catch {
    return "screen";
  }
}
export function setPrintMode(m) {
  try {
    localStorage.setItem(MODE_KEY, m === "rawbt" ? "rawbt" : "screen");
  } catch {
    /* not remembered on this device */
  }
}
export const isAndroid = () => /Android/i.test(navigator.userAgent ?? "");

/* ------------------------------------------------------------------ text helpers */

/** Printable characters only (spacing kept): accents dropped, arrows and dots replaced, anything else removed. */
function printable(s) {
  return String(s ?? "")
    .replace(/→/g, "->")
    .replace(/[·•]/g, "-")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "");
}

/** Plain ASCII text for one value: as printable(), with runs of spaces made single and the ends trimmed. */
export function ascii(s) {
  return printable(s).replace(/\s+/g, " ").trim();
}

/** Splits text into lines of at most `w` characters, at spaces where possible. */
export function wrap(text, w = LINE) {
  const out = [];
  let line = "";
  for (const word of ascii(text).split(" ")) {
    if (!word) continue;
    if (word.length > w) {
      if (line) { out.push(line); line = ""; }
      for (let i = 0; i < word.length; i += w) {
        const part = word.slice(i, i + w);
        if (part.length === w) out.push(part);
        else line = part;
      }
      continue;
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= w) line += ` ${word}`;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

/** "Label" on the left, "value" on the right of one line; a value too long goes on its own line(s), right-aligned. */
export function row(label, value, w = LINE) {
  const l = ascii(label);
  const v = ascii(value);
  if (l.length + 1 + v.length <= w) return [l + " ".repeat(w - l.length - v.length) + v];
  return [l, ...wrap(v, w).map((x) => x.padStart(w))];
}

const money = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
const hm = (v) => (v ? new Date(v).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase() : "-");
const dmy = (v) => new Date(v).toLocaleDateString("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });

/* ------------------------------------------------------------------ ESC/POS */

const ESC = 0x1b;
const GS = 0x1d;
class Bytes {
  constructor() { this.a = []; }
  raw(...b) { this.a.push(...b); return this; }
  text(s) { for (const ch of printable(s)) this.a.push(ch.charCodeAt(0)); return this; } // spacing kept (columns)
  line(s = "") { return this.text(s).raw(0x0a); }
  lines(list) { for (const s of list) this.line(s); return this; }
  align(a) { return this.raw(ESC, 0x61, a === "center" ? 1 : a === "right" ? 2 : 0); }
  bold(on) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  size(w, h) { return this.raw(GS, 0x21, ((w - 1) << 4) | (h - 1)); } // 1..8 times wide / high
  /** The printer's own QR code (model 2, error correction M). */
  qr(data, moduleDots = 6) {
    const d = [...ascii(data)].map((c) => c.charCodeAt(0));
    const len = d.length + 3;
    return this.raw(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00) // model 2
      .raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleDots) // size of a dot square
      .raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31) // error correction M
      .raw(GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30, ...d) // store
      .raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30); // print
  }
  bytes() { return Uint8Array.from(this.a); }
}

/** The counter ticket as printer commands, from the booking details (GET /bookings/:id). */
export function ticketBytes(x) {
  const dash = "-".repeat(LINE);
  const paid = (x.payments ?? []).filter((p) => p.status === "succeeded").reduce((s, p) => s + Number(p.amount), 0);
  const b = new Bytes().raw(ESC, 0x40); // reset the printer
  b.align("center").bold(true).line("NEW KHAN ROAD RUNNERS").line("Bus ticket").bold(false);
  b.size(2, 2).bold(true).line(x.pnr).bold(false).size(1, 1);
  b.align("left").line(dash);
  b.lines(wrap(x.routeName));
  b.lines(row("From", x.boardingTerminal));
  b.bold(true).lines(row("Departs", `${dmy(x.boardingAt)} ${hm(x.boardingAt)}`)).bold(false);
  b.lines(row("To", x.droppingTerminal));
  b.lines(row("Arrives", hm(x.droppingAt)));
  b.line(dash);
  for (const t of x.tickets ?? []) b.lines(row(`Seat ${t.seatNumber}`, `${t.passengerName} (${t.passengerGender === "female" ? "F" : "M"})`));
  b.line(dash);
  b.bold(true).lines(row("Total", `Rs ${money(x.totalAmount)}`)).bold(false);
  b.lines(row("Paid", `Rs ${money(paid)} cash`));
  b.lines(row("Status", x.status));
  b.line(dash);
  if (x.ticketQr?.url) {
    b.align("center").qr(x.ticketQr.url).line().line("Scan to check this ticket");
  }
  b.align("center").lines(wrap("Please be at the terminal 30 minutes before departure. Keep this ticket for the journey."));
  b.raw(ESC, 0x64, 4); // feed 4 lines to tear off by hand
  return b.bytes();
}

/* ------------------------------------------------------------------ hand over to RawBT */

const base64 = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The Android link that opens RawBT with these printer commands (the Play Store page if RawBT is missing). */
export const rawbtLink = (bytes) => `intent:base64,${base64(bytes)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;

/** Prints a ticket on the Bluetooth printer through RawBT. Must run soon after a tap (Android asks for that). */
export function printTicketRawbt(booking) {
  const a = document.createElement("a");
  a.href = rawbtLink(ticketBytes(booking));
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
