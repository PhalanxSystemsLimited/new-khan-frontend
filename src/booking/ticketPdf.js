import { ETICKET_ID } from "./ETicket";

/**
 * "Download PDF" on a confirmed booking: each A4 page of the e-ticket document (ETicket.jsx, kept off screen) is
 * drawn by the browser and put on its own PDF page, so Urdu names come out exactly as typed. Everything happens in
 * the browser; the two libraries load only when the button is pressed.
 */
export async function downloadTicketPdf(fileName) {
  const root = document.getElementById(ETICKET_ID);
  const pages = root ? [...root.querySelectorAll(".etk-page")] : [];
  if (!pages.length) throw new Error("The e-ticket is not ready");

  const [h2cMod, pdfMod] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);
  const html2canvas = h2cMod.default ?? h2cMod;
  const jsPDF = pdfMod.jsPDF ?? pdfMod.default?.jsPDF ?? pdfMod.default;

  // The logo must have loaded before it is drawn.
  await Promise.all([...root.querySelectorAll("img")].map((img) => (img.complete ? null : img.decode().catch(() => null))));
  if (document.fonts?.ready) await document.fonts.ready;

  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const w = pdf.internal.pageSize.getWidth();
  const h = pdf.internal.pageSize.getHeight();
  for (let i = 0; i < pages.length; i += 1) {
    const canvas = await html2canvas(pages[i], { scale: 2.5, backgroundColor: "#ffffff", useCORS: true, logging: false });
    if (i > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, w, h);
  }
  pdf.save(fileName);
}
