import { jsPDF } from "jspdf";
import { ILLUSTRATIVE_FEES_DISCLAIMER, NON_SAMD_DISCLAIMER } from "@/lib/constants";
import { estimateCopay, formatCad, type CopayPercent, type FeeRow } from "@/lib/copay-calculator";
import type { Attachment } from "@/lib/image-sanitizer";
import type { CaseInput, EvaluationResult, PolicyPack } from "@/rules/schema";

/**
 * Client-side PDF generator (jsPDF). Runs entirely in the browser: patient
 * identifiers are re-hydrated locally right before rendering and the bytes
 * never touch the server. Plain-text drawing only — no HTML injection path.
 */

const MARGIN = 48;
const PAGE_W = 612; // US Letter, points
const PAGE_H = 792;
const CONTENT_W = PAGE_W - 2 * MARGIN;
/** Bottom area reserved for the disclaimer footer block + page-number line. */
const FOOTER_RESERVE = 108;
const FOOTER_LINE_H = 8;

interface Doc {
  doc: jsPDF;
  y: number;
}

function newDoc(): Doc {
  const doc = new jsPDF({ unit: "pt", format: "letter", compress: true });
  return { doc, y: MARGIN };
}

function ensureRoom(d: Doc, needed: number) {
  if (d.y + needed > PAGE_H - FOOTER_RESERVE) {
    d.doc.addPage();
    d.y = MARGIN;
  }
}

function text(d: Doc, str: string, opts: { size?: number; bold?: boolean; color?: [number, number, number]; gap?: number } = {}) {
  const { size = 10, bold = false, color = [30, 41, 59], gap = 6 } = opts;
  // Font and size must be set BEFORE measuring, or splitTextToSize wraps
  // with the previous call's metrics.
  d.doc.setFont("helvetica", bold ? "bold" : "normal");
  d.doc.setFontSize(size);
  d.doc.setTextColor(color[0], color[1], color[2]);
  const lines = d.doc.splitTextToSize(str, CONTENT_W) as string[];
  for (const line of lines) {
    // Per-line pagination: long narratives split cleanly onto new pages
    // without running into the footer block.
    ensureRoom(d, size + 3);
    d.doc.text(line, MARGIN, d.y);
    d.y += size + 3;
  }
  d.y += gap;
}

function heading(d: Doc, str: string) {
  d.y += 6;
  text(d, str, { size: 12, bold: true, color: [15, 118, 110], gap: 4 });
  d.doc.setDrawColor(15, 118, 110);
  d.doc.setLineWidth(0.8);
  d.doc.line(MARGIN, d.y, PAGE_W - MARGIN, d.y);
  d.y += 10;
}

/** Persistent footer on every page: non-SaMD + illustrative fees + page no. */
function stampFooters(doc: jsPDF, extra?: string) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(120, 128, 140);
    const footer = `${NON_SAMD_DISCLAIMER} ${ILLUSTRATIVE_FEES_DISCLAIMER}${extra ? ` ${extra}` : ""}`;
    const lines = doc.splitTextToSize(footer, CONTENT_W) as string[];
    // The last disclaimer line sits 9pt above the "Page i of N" baseline —
    // at least 6pt of clearance, computed from the actual line count.
    const lastLineY = PAGE_H - 27;
    let y = lastLineY - (lines.length - 1) * FOOTER_LINE_H;
    for (const line of lines) {
      doc.text(line, MARGIN, y);
      y += FOOTER_LINE_H;
    }
    doc.text(`Page ${i} of ${pages}`, PAGE_W - MARGIN - 40, PAGE_H - 18);
    doc.text("Generated locally by PreAuthOS - Zero-PHI pipeline", MARGIN, PAGE_H - 18);
  }
}

// ---------------------------------------------------------------------------
// PDF 1 — Pre-authorization submission packet
// ---------------------------------------------------------------------------

export interface PacketInput {
  pack: PolicyPack;
  patient: { name: string; dob: string; memberId: string };
  caseInput: CaseInput;
  evaluation: EvaluationResult;
  /** Re-hydrated narrative (PHI restored locally). */
  narrative: string;
  attachments: readonly Attachment[];
}

const STATUS_LABEL: Record<string, string> = { pass: "PASS", warn: "WARN", fail: "FAIL", info: "INFO" };
const STATUS_RGB: Record<string, [number, number, number]> = {
  pass: [22, 133, 84],
  warn: [194, 120, 3],
  fail: [190, 24, 47],
  info: [100, 116, 139],
};

export function generateSubmissionPacketPdf(input: PacketInput): jsPDF {
  const d = newDoc();

  // Header
  text(d, "PRE-AUTHORIZATION SUBMISSION PACKET", { size: 16, bold: true, color: [15, 23, 42], gap: 2 });
  text(d, `${input.pack.payer.name} - ${input.pack.payer.program} (${input.pack.codeSystem}, pack ${input.pack.id} v${input.pack.version})`, { size: 9, color: [100, 116, 139] });
  text(d, `Prepared: ${new Date().toLocaleDateString("en-CA")} - Readiness ${input.evaluation.readinessScore}/100 (${input.evaluation.verdict.replace(/_/g, " ")})`, { size: 9, color: [100, 116, 139] });

  heading(d, "Patient (re-hydrated locally - never transmitted)");
  text(d, `Name: ${input.patient.name || "-"}`);
  text(d, `DOB: ${input.patient.dob || "-"}    Member ID: ${input.patient.memberId || "-"}`);

  heading(d, "Requested procedures");
  for (const p of input.caseInput.procedures) {
    const rule = input.pack.procedures.find((r) => r.code === p.code);
    text(d, `${p.code}  ${rule?.description ?? ""}  ${p.site ? `- site ${p.site} (FDI)` : ""}  x${p.quantity}`, { size: 9.5, gap: 2 });
  }

  heading(d, "Readiness checklist (deterministic audit)");
  for (const item of input.evaluation.items) {
    const color = STATUS_RGB[item.status] ?? STATUS_RGB.info;
    const label = STATUS_LABEL[item.status] ?? item.status;
    text(d, `[${label}] ${item.procedureCode}${item.site ? ` (${item.site})` : ""}: ${item.message}${item.citation ? ` - ${item.citation.ref}` : ""}`, { size: 8.5, color, gap: 1 });
  }
  if (input.evaluation.frequencyViolations.length > 0) {
    text(d, `Frequency violations: ${input.evaluation.frequencyViolations.length}`, { size: 9, bold: true, color: STATUS_RGB.fail, gap: 1 });
  }
  if (input.evaluation.exclusionAlerts.length > 0) {
    text(d, `Exclusion alerts: ${input.evaluation.exclusionAlerts.map((a) => a.exclusionId).join(", ")}`, { size: 9, bold: true, color: STATUS_RGB.fail, gap: 1 });
  }

  heading(d, "Clinical narrative");
  if (input.narrative.trim() !== "") {
    text(d, input.narrative, { size: 9.5, gap: 2 });
  } else {
    text(d, "(No narrative generated - attach the narrative from the AI Copilot before submission.)", { size: 9, color: [120, 128, 140] });
  }

  heading(d, "Timeline");
  text(d, `If approved, approval is valid ${input.evaluation.approvalValidityMonths} months. Reconsideration window: ${input.evaluation.appealWindowDays} days from decision.`, { size: 9 });

  // Attachments — each on a dedicated labeled page.
  for (const att of input.attachments) {
    d.doc.addPage();
    d.y = MARGIN;
    text(d, `ATTACHMENT: ${att.name}`, { size: 12, bold: true, gap: 2 });
    text(d, `${att.width}x${att.height} - re-encoded client-side (EXIF/metadata stripped, Zero-PHI pipeline)`, { size: 8.5, color: [100, 116, 139] });
    const maxW = CONTENT_W;
    const maxH = PAGE_H - MARGIN * 2 - 90;
    const scale = Math.min(maxW / att.width, maxH / att.height);
    const w = att.width * scale;
    const h = att.height * scale;
    d.doc.addImage(att.dataUrl, "JPEG", MARGIN + (maxW - w) / 2, d.y + 6, w, h);
  }

  stampFooters(d.doc, "PHI re-hydrated locally immediately before rendering; this document was never server-side.");
  return d.doc;
}

// ---------------------------------------------------------------------------
// PDF 2 — Bilingual patient financial consent sheet (1 page)
// ---------------------------------------------------------------------------

export interface ConsentInput {
  lang: "en" | "fr";
  clinicName?: string;
  rows: readonly FeeRow[];
  copayPercent: CopayPercent;
}

const CONSENT_LABELS = {
  en: {
    title: "PATIENT FINANCIAL CONSENT",
    subtitle: "Pre-authorization estimate - illustrative fees",
    clinic: "Clinic",
    procedure: "Procedure",
    payerFee: "Payer grid fee",
    clinicFee: "Clinic fee",
    payerPays: "Payer pays",
    copay: "Patient co-pay",
    balance: "Balance-billing difference",
    oop: "TOTAL PATIENT OUT-OF-POCKET",
    tierNote: (p: CopayPercent) => `CDCP co-pay tier: ${p}% of the payer grid amount.`,
    sigPatient: "Patient signature",
    sigProvider: "Provider signature",
    date: "Date",
    note: "I understand the amounts above are an estimate based on illustrative fees and my plan's co-pay tier, and that the final adjudicated amounts may differ.",
  },
  fr: {
    title: "CONSENTEMENT FINANCIER DU PATIENT",
    subtitle: "Estimation de préautorisation - frais illustratifs",
    clinic: "Clinique",
    procedure: "Intervention",
    payerFee: "Frais selon la grille de l'assureur",
    clinicFee: "Frais de la clinique",
    payerPays: "Montant payé par l'assureur",
    copay: "Co-paiement du patient",
    balance: "Écart de facturation",
    oop: "TOTAL À LA CHARGE DU PATIENT",
    tierNote: (p: CopayPercent) => `Palier de co-paiement CDCP : ${p}% du montant de la grille de l'assureur.`,
    sigPatient: "Signature du patient",
    sigProvider: "Signature du fournisseur",
    date: "Date",
    note: "Je comprends que les montants ci-dessus sont une estimation fondée sur des frais illustratifs et le palier de co-paiement de mon régime, et que les montants adjugés définitifs peuvent différer.",
  },
} as const;

export function generateConsentSheetPdf(input: ConsentInput): jsPDF {
  const d = newDoc();
  const t = CONSENT_LABELS[input.lang];
  const estimate = estimateCopay(input.rows, input.copayPercent);

  text(d, t.title, { size: 15, bold: true, color: [15, 23, 42], gap: 2 });
  text(d, t.subtitle, { size: 9, color: [100, 116, 139] });
  text(d, `${t.clinic}: ${input.clinicName?.trim() || "____________________"}    ${t.date}: ${new Date().toLocaleDateString("en-CA")}`, { size: 9 });

  heading(d, t.tierNote(input.copayPercent));

  // Fixed-column table. Every column (including the procedure name) wraps to
  // its own column width, and the row advances by the tallest cell so rows
  // can never overlap.
  const colX = [MARGIN, 260, 340, 410, 480];
  const colWidths = [
    colX[1] - colX[0] - 8,
    colX[2] - colX[1] - 6,
    colX[3] - colX[2] - 6,
    colX[4] - colX[3] - 6,
    PAGE_W - MARGIN - colX[4] - 6,
  ];
  const drawRow = (cells: string[], bold = false, size = 8) => {
    d.doc.setFont("helvetica", bold ? "bold" : "normal");
    d.doc.setFontSize(size);
    d.doc.setTextColor(30, 41, 59);
    const wrapped = cells.map((c, i) => d.doc.splitTextToSize(c, colWidths[i]) as string[]);
    const maxLines = Math.max(1, ...wrapped.map((w) => w.length));
    ensureRoom(d, maxLines * (size + 2) + 6);
    wrapped.forEach((w, i) => {
      w.forEach((line, j) => d.doc.text(line, colX[i], d.y + j * (size + 2)));
    });
    d.y += maxLines * (size + 2) + 6;
  };
  drawRow([t.procedure, t.payerFee, t.clinicFee, t.payerPays, t.copay], true);
  for (const l of estimate.lines) {
    drawRow([`${l.code} ${l.description}`, formatCad(l.payerGridFee), formatCad(l.clinicFee), formatCad(l.payerPays), formatCad(l.patientCopay)]);
  }
  // Teal rule sits in the gap between the last procedure row and the
  // balance-billing row: draw it above the row's ascenders and push the row
  // down so the line never strikes through its text.
  d.doc.setDrawColor(15, 118, 110);
  d.doc.line(MARGIN, d.y - 8, PAGE_W - MARGIN, d.y - 8);
  d.y += 6;

  const totals = estimate.totals;
  drawRow([t.balance, "", "", "", formatCad(totals.balanceBillingDifference)], true);
  d.y += 4;
  text(d, `${t.oop}: ${formatCad(totals.patientOutOfPocket)}  (${t.copay} ${formatCad(totals.patientCopay)} + ${t.balance} ${formatCad(totals.balanceBillingDifference)})`, { size: 11, bold: true, color: [190, 24, 47] });

  // Push the note + signature block toward the bottom of page 1 only when
  // there is room left; otherwise flow onto a fresh page.
  if (d.y < PAGE_H - 190) d.y = PAGE_H - 190;
  else ensureRoom(d, 150);
  text(d, t.note, { size: 8, color: [100, 116, 139] });

  // Signature lines (kept above the FOOTER_RESERVE band: labels end at 680).
  d.doc.setDrawColor(120, 128, 140);
  d.doc.setLineWidth(0.7);
  d.doc.line(MARGIN, 636, MARGIN + 240, 636);
  d.doc.line(PAGE_W - MARGIN - 200, 636, PAGE_W - MARGIN, 636);
  d.doc.line(MARGIN, 666, MARGIN + 240, 666);
  d.doc.setFont("helvetica", "normal");
  d.doc.setFontSize(8);
  d.doc.setTextColor(100, 116, 139);
  d.doc.text(t.sigPatient, MARGIN, 650);
  d.doc.text(`${t.date}:`, PAGE_W - MARGIN - 200, 650);
  d.doc.text(t.sigProvider, MARGIN, 680);

  stampFooters(d.doc);
  return d.doc;
}

// ---------------------------------------------------------------------------
// PDF 3 — Reconsideration (appeal) letter
// ---------------------------------------------------------------------------

export interface AppealLetterInput {
  pack: PolicyPack;
  patient: { name: string; memberId: string };
  /** Re-hydrated letter body. */
  letter: string;
  decisionDate: string;
  deadline: string;
}

export function generateAppealLetterPdf(input: AppealLetterInput): jsPDF {
  const d = newDoc();
  text(d, "RE: REQUEST FOR RECONSIDERATION", { size: 15, bold: true, color: [15, 23, 42], gap: 2 });
  text(d, `${input.pack.payer.name} - ${input.pack.payer.program}`, { size: 9.5, color: [100, 116, 139] });
  text(d, `Date: ${new Date().toLocaleDateString("en-CA")}`, { size: 9.5, color: [100, 116, 139] });
  text(d, `Patient: ${input.patient.name || "[PATIENT_NAME]"}    Member ID: ${input.patient.memberId || "[CDCP_ID]"}`, { size: 9.5 });
  text(d, `Decision date: ${input.decisionDate}    Reconsideration deadline: ${input.deadline} (${input.pack.appeal.windowDays}-day window)`, { size: 9.5, color: [190, 24, 47] });

  heading(d, "Reconsideration request");
  text(d, input.letter, { size: 9.5 });

  stampFooters(d.doc, "PHI re-hydrated locally immediately before rendering; this document was never server-side.");
  return d.doc;
}

// ---------------------------------------------------------------------------
// PDF 4 — 1-page Executive Summary (Analytics & DSO HQ)
// ---------------------------------------------------------------------------

export interface ExecutiveReportInput {
  mode: "live" | "network";
  generatedAt: string;
  /** Provenance banner — e.g. "MY CLINIC (LIVE) ..." or "DSO NETWORK (ILLUSTRATIVE DEMO)". */
  provenance: string;
  kpis: { label: string; value: string }[];
  /** Live mode: outcome funnel entries, pre-formatted (counts and the first-pass rate as "NN%"). */
  funnel?: { label: string; value: string }[];
  /** Live mode: side-by-side benchmark rows (never blended). */
  comparison?: { metric: string; mine: string; network: string }[];
  denialDrivers: { label: string; display: string }[];
  actions: string[];
}

/**
 * Clean 1-page Zero-PHI Executive Summary for either mode. Built from
 * aggregate numbers only (no patient-level data) and rendered locally.
 */
export function generateExecutiveReportPdf(input: ExecutiveReportInput): jsPDF {
  const d = newDoc();
  const title =
    input.mode === "live"
      ? "PREAUTHOS EXECUTIVE SUMMARY - MY CLINIC (LIVE)"
      : "PREAUTHOS EXECUTIVE SUMMARY - DSO NETWORK (ILLUSTRATIVE DEMO)";

  text(d, title, { size: 15, bold: true, color: [15, 23, 42], gap: 2 });
  text(d, `Generated ${input.generatedAt} - Zero-PHI: aggregate, de-identified metrics only`, {
    size: 8.5,
    color: [100, 116, 139],
    gap: 4,
  });

  // Provenance banner (Rule 8: the report states exactly which dataset it is).
  // Wrapped to the content width with a dynamically sized box so long
  // provenance strings never overflow the right edge.
  const bannerColor: [number, number, number] =
    input.mode === "live" ? [15, 118, 110] : [180, 83, 9];
  d.doc.setFont("helvetica", "bold");
  d.doc.setFontSize(8.5);
  const bannerLines = d.doc.splitTextToSize(input.provenance, CONTENT_W - 12) as string[];
  const bannerLineH = 11;
  const bannerH = bannerLines.length * bannerLineH + 10;
  d.doc.setFillColor(input.mode === "live" ? 240 : 255, input.mode === "live" ? 253 : 251, input.mode === "live" ? 250 : 235);
  d.doc.rect(MARGIN, d.y - 2, CONTENT_W, bannerH, "F");
  d.doc.setTextColor(bannerColor[0], bannerColor[1], bannerColor[2]);
  bannerLines.forEach((line, i) => d.doc.text(line, MARGIN + 6, d.y + 12 + i * bannerLineH));
  d.y += bannerH + 8;

  // KPI row (4 across).
  const kpiW = (CONTENT_W - 18) / 4;
  input.kpis.slice(0, 4).forEach((k, i) => {
    const x = MARGIN + i * (kpiW + 6);
    d.doc.setFillColor(248, 250, 252);
    d.doc.rect(x, d.y, kpiW, 44, "F");
    d.doc.setFont("helvetica", "normal");
    d.doc.setFontSize(6.8);
    d.doc.setTextColor(100, 116, 139);
    d.doc.text(d.doc.splitTextToSize(k.label, kpiW - 8).slice(0, 2), x + 4, d.y + 11);
    d.doc.setFont("helvetica", "bold");
    d.doc.setFontSize(11.5);
    d.doc.setTextColor(15, 23, 42);
    d.doc.text(k.value, x + 4, d.y + 34);
  });
  d.y += 58;

  if (input.funnel && input.funnel.length > 0) {
    heading(d, "Outcome funnel");
    text(d, input.funnel.map((f) => `${f.label}: ${f.value}`).join("   |   "), { size: 9.5 });
  }

  if (input.comparison && input.comparison.length > 0) {
    heading(d, "My clinic vs illustrative network (side by side - never blended)");
    for (const row of input.comparison) {
      text(d, `${row.metric}   -   My clinic: ${row.mine}   |   Illustrative network: ${row.network}`, {
        size: 9,
        gap: 2,
      });
    }
    d.y += 2;
  }

  heading(d, "Top denial drivers");
  if (input.denialDrivers.length === 0) {
    text(d, "No denial drivers recorded yet.", { size: 9, color: [100, 116, 139] });
  } else {
    input.denialDrivers.slice(0, 5).forEach((drv, i) => {
      text(d, `${i + 1}. ${drv.label}  (${drv.display})`, { size: 9.5, gap: 1.5 });
    });
    d.y += 2;
  }

  heading(d, "Recommended actions");
  if (input.actions.length === 0) {
    text(d, "No blocking patterns detected - keep submitting through the Readiness Studio.", { size: 9 });
  } else {
    input.actions.slice(0, 4).forEach((a) => text(d, `- ${a}`, { size: 9.5, gap: 1.5 }));
  }

  stampFooters(
    d.doc,
    input.mode === "live"
      ? "LIVE local browser pipeline data (de-identified)."
      : "Illustrative fictional 15-clinic dataset - not real clinic or patient data.",
  );
  return d.doc;
}

/** Triggers the browser download. */
export function downloadPdf(doc: jsPDF, filename: string): void {
  doc.save(filename);
}
