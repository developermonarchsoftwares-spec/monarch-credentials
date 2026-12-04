import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { TemplateKey } from "../../shared/types";
import { FONT_DATA } from "../assets/fonts-data";
import { qrMatrix } from "./qr";

export type PdfCertificate = {
  certificateId: string;
  studentName: string;
  title: string;
  programme: string;
  description: string | null;
  startDate: string | null;
  completionDate: string | null;
  issueDate: string;
  issuerName: string;
  issuerSlug: string;
  signatoryName: string;
  signatoryDesignation: string;
  template: TemplateKey;
  verifyUrl: string;
};

// ---------------------------------------------------------------------------
// Layout is transcribed from the reference design (1600 x 1130 px artboard,
// A4 landscape). All positions below are in reference pixels and converted to
// PDF points by X() / Y(), so the proportions match the reference exactly.
// ---------------------------------------------------------------------------
const PAGE_W = 841.89;
const PAGE_H = 595.28;
const K = PAGE_W / 1600;
const X = (px: number) => px * K;
const Y = (px: number) => PAGE_H - px * K;
const S = (px: number) => px * K;

const INK = rgb(0, 0, 0);
const ORNAMENT = rgb(0.3, 0.3, 0.3);
const GOLD = rgb(0.8, 0.64, 0.33);
const GOLD_SHADOW = rgb(0.89, 0.86, 0.79);
const LABEL = rgb(0.29, 0.275, 0.22);
const MUTED = rgb(0.6, 0.6, 0.6);
const FOOTER = rgb(0.47, 0.47, 0.47);
const WHITE = rgb(1, 1, 1);

const TEMPLATES: Record<TemplateKey, { subtitle: string; lead: string }> = {
  training: { subtitle: "OF COMPLETION", lead: "has successfully completed the Professional Training Programme" },
  competency: { subtitle: "OF COMPETENCY", lead: "has demonstrated competency in" },
  internship: { subtitle: "OF INTERNSHIP COMPLETION", lead: "has successfully completed an internship in" },
  project_internship: { subtitle: "OF PROJECT INTERNSHIP", lead: "has successfully completed a project internship on" },
};

/** Fonts only contain Basic Latin: fold diacritics and replace anything else. */
export const pdfSafe = (s: string): string =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E]/g, "?");

const formatDate = (iso: string): string =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const decodeFont = (name: string): Uint8Array => {
  const bin = atob(FONT_DATA[name]!);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

type Fonts = { medium: PDFFont; semi: PDFFont; bold: PDFFont; script: PDFFont; sans: PDFFont; sansBold: PDFFont };

const loadFonts = async (pdf: PDFDocument): Promise<Fonts> => {
  pdf.registerFontkit(fontkit);
  // A fixed customName keeps the output byte-for-byte reproducible (pdf-lib otherwise adds a random subset tag).
  const embed = (name: string) => pdf.embedFont(decodeFont(name), { subset: true, customName: name });
  return {
    medium: await embed("CormorantGaramond-Medium"),
    semi: await embed("CormorantGaramond-SemiBold"),
    bold: await embed("CormorantGaramond-Bold"),
    script: await embed("GreatVibes-Regular"),
    sans: await pdf.embedFont(StandardFonts.Helvetica),
    sansBold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
};

const drawSpaced = (page: PDFPage, text: string, x: number, y: number, font: PDFFont, size: number, spacing: number, color = INK) => {
  let cx = x;
  for (const ch of text) {
    page.drawText(ch, { x: cx, y, size, font, color });
    cx += font.widthOfTextAtSize(ch, size) + spacing;
  }
};

/** Draws `text` centred on `cx`, tracked out so it spans exactly `targetWidth` points. */
const drawTracked = (page: PDFPage, text: string, cx: number, y: number, font: PDFFont, size: number, targetWidth: number, color = INK) => {
  const spacing = (targetWidth - font.widthOfTextAtSize(text, size)) / Math.max(1, text.length - 1);
  drawSpaced(page, text, cx - targetWidth / 2, y, font, size, spacing, color);
};

const drawCentered = (page: PDFPage, text: string, cx: number, y: number, font: PDFFont, size: number, color = INK) => {
  page.drawText(text, { x: cx - font.widthOfTextAtSize(text, size) / 2, y, size, font, color });
};

const wrap = (text: string, font: PDFFont, size: number, maxWidth: number): string[] => {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const test = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(test, size) > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
};

const fitSize = (text: string, font: PDFFont, max: number, min: number, width: number): number => {
  let size = max;
  while (size > min && font.widthOfTextAtSize(text, size) > width) size -= 1;
  return size;
};

/** Monarch bow-tie "M" mark path, 64x64 box, y-down (same path as /public/logos/*.svg). */
const MONARCH_MARK_PATH =
  "M14.76 14 L32 29.28 L32 35.35 L19.81 25.12 L19.81 40.15 L27.14 34.08 L30.55 36.74 L14.76 50 Z " +
  "M49.24 14 L32 29.28 L32 35.35 L44.19 25.12 L44.19 40.15 L36.86 34.08 L33.45 36.74 L49.24 50 Z";

const drawFrame = (page: PDFPage) => {
  // Thick black outer border.
  page.drawRectangle({ x: X(32.5), y: Y(1095), width: X(1567) - X(32.5), height: S(1095 - 35), borderColor: INK, borderWidth: S(11) });

  // Brush-stroke corner ornaments (top-left, mirrored to top-right): four nested L shapes.
  const stroke = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({ start: { x: X(x1), y: Y(y1) }, end: { x: X(x2), y: Y(y2) }, thickness: S(3.4), color: ORNAMENT });
  for (let i = 0; i < 4; i++) {
    const o = 48 + 15 * i;
    const hEnd = 272 - 24 * i;
    const vEnd = 268 - 20 * i;
    for (const mirror of [false, true]) {
      const m = (px: number) => (mirror ? 1600 - px : px);
      stroke(m(o), o, m(hEnd), o);
      stroke(m(o), o, m(o), vEnd);
    }
  }
};

const drawLogoLockup = (page: PDFPage, f: Fonts, issuerSlug: string) => {
  // Mark: occupies x 127-232, y 118-227 in the reference.
  const unit = 105 / 34.48; // reference px per path unit
  page.drawSvgPath(MONARCH_MARK_PATH, { x: X(127 - 14.76 * unit), y: Y(118 - 14 * unit), scale: S(unit), color: INK, borderWidth: 0 });
  drawTracked(page, "MONARCH", X(253) + S(179) / 2, Y(172), f.sansBold, S(36), S(179));
  const word = issuerSlug === "softwares" ? "SOFTWARES" : "PLACEMENTS";
  drawTracked(page, word, X(253) + S(202) / 2, Y(198), f.sans, S(24), S(202));
};

export const generateCertificatePdf = async (cert: PdfCertificate): Promise<Uint8Array> => {
  const tpl = TEMPLATES[cert.template];
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfSafe(`${cert.title} - ${cert.studentName}`));
  pdf.setAuthor(pdfSafe(cert.issuerName));
  pdf.setSubject(`Credential ${cert.certificateId}`);
  pdf.setCreator("Monarch Credentials");
  pdf.setProducer("Monarch Credentials");
  // Fixed timestamps keep the output deterministic for a given certificate.
  const stamp = new Date(`${cert.issueDate}T00:00:00Z`);
  pdf.setCreationDate(stamp);
  pdf.setModificationDate(stamp);

  const page = pdf.addPage([PAGE_W, PAGE_H]); // A4 landscape
  page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: WHITE });
  const f = await loadFonts(pdf);
  const cx = X(800);

  drawFrame(page);
  drawLogoLockup(page, f, cert.issuerSlug);

  // Heading
  drawTracked(page, "CERTIFICATE", cx, Y(328), f.bold, S(112), S(738));
  // Same letter-spacing for every subtitle, taken from the reference "OF COMPLETION" (418 px wide).
  const subSize = S(52);
  const subSpacing = (S(418) - f.medium.widthOfTextAtSize("OF COMPLETION", subSize)) / ("OF COMPLETION".length - 1);
  const subW = f.medium.widthOfTextAtSize(tpl.subtitle, subSize) + subSpacing * (tpl.subtitle.length - 1);
  drawSpaced(page, tpl.subtitle, cx - subW / 2, Y(378), f.medium, subSize, subSpacing);
  drawTracked(page, "THIS IS TO CERTIFY THAT", cx, Y(467), f.semi, S(33), S(402), LABEL);

  // Recipient: gold script with soft shadow and underline
  const name = pdfSafe(cert.studentName);
  const nameSize = fitSize(name, f.script, S(134), S(48), X(1300) - X(300));
  const nameW = f.script.widthOfTextAtSize(name, nameSize);
  page.drawText(name, { x: cx - nameW / 2 + S(3), y: Y(590) - S(3), size: nameSize, font: f.script, color: GOLD_SHADOW });
  page.drawText(name, { x: cx - nameW / 2, y: Y(590), size: nameSize, font: f.script, color: GOLD });
  const ruleW = Math.min(Math.max(S(688), nameW + S(40)), PAGE_W - 120);
  page.drawLine({ start: { x: cx - ruleW / 2, y: Y(624) }, end: { x: cx + ruleW / 2, y: Y(624) }, thickness: S(4.5), color: GOLD });

  // Lead line, programme, duration
  const LEAD_SIZE = S(41);
  const programme = pdfSafe(cert.programme);
  // Prefer one line (shrinking down to 29 px); otherwise two smaller lines and lift the block so it clears the date row.
  const oneLineSize = fitSize(programme, f.bold, S(40), S(29), S(1100));
  const fitsOneLine = f.bold.widthOfTextAtSize(programme, oneLineSize) <= S(1100);
  const progSize = fitsOneLine ? oneLineSize : S(32);
  const progLines = fitsOneLine ? [programme] : wrap(programme, f.bold, progSize, S(1100)).slice(0, 2);
  let y = progLines.length > 1 ? 660 : 690;
  for (const line of wrap(tpl.lead, f.medium, LEAD_SIZE, S(1100))) {
    drawCentered(page, line, cx, Y(y), f.medium, LEAD_SIZE);
    y += 40;
  }
  for (const line of progLines) {
    drawCentered(page, line, cx, Y(y), f.bold, progSize);
    y += progLines.length > 1 ? 36 : 44;
  }
  const duration =
    cert.startDate && cert.completionDate
      ? `${formatDate(cert.startDate)} to ${formatDate(cert.completionDate)}`
      : cert.completionDate
        ? `Completed on ${formatDate(cert.completionDate)}`
        : "";
  if (duration) drawCentered(page, `Duration : ${duration}`, cx, Y(progLines.length > 1 ? 784 : 788), f.medium, S(41), MUTED);

  // Signature block (left)
  page.drawLine({ start: { x: X(236), y: Y(866) }, end: { x: X(618), y: Y(866) }, thickness: S(3.4), color: INK });
  const sigName = pdfSafe(cert.signatoryName);
  page.drawText(sigName, { x: X(236), y: Y(906), size: fitSize(sigName, f.bold, S(34), S(24), S(382)), font: f.bold, color: INK });
  page.drawText(pdfSafe(cert.signatoryDesignation), { x: X(236), y: Y(934), size: S(23), font: f.sans, color: INK });
  page.drawText(pdfSafe(cert.issuerName), { x: X(236), y: Y(962), size: S(23), font: f.sans, color: INK });

  // Date + credential ID (centre)
  const dateCx = X(842);
  page.drawLine({ start: { x: X(652), y: Y(866) }, end: { x: X(1033), y: Y(866) }, thickness: S(3.4), color: INK });
  drawCentered(page, formatDate(cert.issueDate), dateCx, Y(850), f.bold, S(34));
  drawCentered(page, "Date of Issue", X(835), Y(902), f.medium, S(30), rgb(0.4, 0.4, 0.4));
  drawCentered(page, `Credential ID : ${cert.certificateId}`, X(835), Y(926), f.sansBold, S(16), INK);

  // QR code: verification URL only, no personal data. Black modules, no frame.
  const matrix = qrMatrix(cert.verifyUrl);
  const qrSize = S(120);
  const cell = qrSize / matrix.length;
  const qx = X(1347);
  const qy = Y(1040);
  matrix.forEach((row, r) =>
    row.forEach((dark, col) => {
      if (dark) page.drawRectangle({ x: qx + col * cell, y: qy + qrSize - (r + 1) * cell, width: cell + 0.15, height: cell + 0.15, color: INK });
    }),
  );
  drawCentered(page, "SCAN TO VERIFY", qx + qrSize / 2, Y(912), f.sansBold, S(14), INK);

  // Footer
  const urlText = cert.verifyUrl.replace(/^https?:\/\//, "");
  // Keep the line clear of the QR code: shrink long URLs to fit the space left of it.
  const footer = `Verify the Credential at ${urlText}`;
  const footerMax = 2 * (qx - S(40) - cx);
  drawCentered(page, footer, cx, Y(1036), f.sansBold, fitSize(footer, f.sansBold, S(20), S(11), footerMax), FOOTER);

  return pdf.save();
};
