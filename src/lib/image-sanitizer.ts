/**
 * Safe attachment handling for clinical images.
 *
 * Validation is allowlist-only: a file must be image/jpeg or image/png by
 * BOTH its MIME type AND its magic-byte header (FF D8 FF / 89 50 4E 47), and
 * under 5 MB. Accepted files are re-encoded through an HTML canvas, which
 * strips EXIF metadata and any embedded payloads and clamps dimensions to
 * payer-friendly sizes. Everything stays in the browser.
 */

export type AllowedImageMime = "image/jpeg" | "image/png";

export const ALLOWED_IMAGE_MIMES: readonly AllowedImageMime[] = ["image/jpeg", "image/png"];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Longest edge after re-encode — comfortably within payer submission limits. */
export const MAX_IMAGE_DIMENSION = 1600;
export const REENCODE_QUALITY = 0.85;

export const JPEG_MAGIC: readonly number[] = [0xff, 0xd8, 0xff];
export const PNG_MAGIC: readonly number[] = [0x89, 0x50, 0x4e, 0x47];

/** Detects the image type from magic bytes. Unknown → null. */
export function sniffImageType(header: Uint8Array): AllowedImageMime | null {
  const startsWith = (magic: readonly number[]) =>
    header.length >= magic.length && magic.every((b, i) => header[i] === b);
  if (startsWith(JPEG_MAGIC)) return "image/jpeg";
  if (startsWith(PNG_MAGIC)) return "image/png";
  return null;
}

export interface ImageValidationInput {
  mime: string;
  sizeBytes: number;
  /** First bytes of the file (>= 4 bytes). */
  header: Uint8Array;
}

export type ImageValidation =
  | { ok: true; mime: AllowedImageMime }
  | { ok: false; reason: "mime_not_allowed" | "oversize" | "header_mismatch" };

/**
 * Full allowlist validation: MIME type, size, and magic bytes must all agree.
 * A mismatch between the declared MIME type and the actual header is rejected
 * (e.g. a .exe renamed to .jpg).
 */
export function validateImage(input: ImageValidationInput): ImageValidation {
  if (!ALLOWED_IMAGE_MIMES.includes(input.mime as AllowedImageMime)) {
    return { ok: false, reason: "mime_not_allowed" };
  }
  if (input.sizeBytes <= 0 || input.sizeBytes > MAX_IMAGE_BYTES) {
    return { ok: false, reason: "oversize" };
  }
  const sniffed = sniffImageType(input.header);
  if (sniffed === null || sniffed !== input.mime) {
    return { ok: false, reason: "header_mismatch" };
  }
  return { ok: true, mime: sniffed };
}

/** A sanitized attachment held in browser state for PDF bundling. */
export interface Attachment {
  id: string;
  name: string;
  mime: AllowedImageMime;
  /** JPEG re-encode data URL (EXIF stripped). Never leaves the browser. */
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
}

export interface SanitizeOptions {
  maxDimension?: number;
  quality?: number;
}

/** Reads the first bytes of a file for magic-byte sniffing. */
export async function readFileHeader(file: File, count = 8): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, count).arrayBuffer());
}

/**
 * Re-encodes an accepted image through a canvas: strips EXIF/embedded
 * payloads, resizes to `maxDimension` on the longest edge, and returns a
 * JPEG data URL plus dimensions. Browser-only (throws outside a DOM).
 */
export async function sanitizeImageFile(
  file: File,
  opts: SanitizeOptions = {},
): Promise<Attachment> {
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") {
    throw new Error("sanitizeImageFile requires a browser environment");
  }
  const maxDimension = opts.maxDimension ?? MAX_IMAGE_DIMENSION;
  const quality = opts.quality ?? REENCODE_QUALITY;

  const header = await readFileHeader(file);
  const validation = validateImage({ mime: file.type, sizeBytes: file.size, header });
  if (!validation.ok) throw new Error(`Rejected: ${validation.reason}`);

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.drawImage(bitmap, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);

    return {
      id: crypto.randomUUID(),
      name: file.name.replace(/\.[^.]+$/, "") + ".jpg",
      mime: "image/jpeg",
      dataUrl,
      width,
      height,
      bytes: Math.round((dataUrl.length * 3) / 4),
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Generates a clean, clearly-labeled synthetic dental radiograph on a canvas
 * so the PDF bundling flow can be demoed without any real patient image.
 */
export function generateSampleRadiograph(toothLabel = "46"): Attachment {
  if (typeof document === "undefined") {
    throw new Error("generateSampleRadiograph requires a browser environment");
  }
  const w = 1000;
  const h = 620;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // Radiograph-like dark background with soft gradient.
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#101418");
  bg.addColorStop(0.5, "#1c2127");
  bg.addColorStop(1, "#0c0f13");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Alveolar bone bands.
  ctx.fillStyle = "#2a3138";
  ctx.fillRect(0, h * 0.12, w, h * 0.1);
  ctx.fillRect(0, h * 0.78, w, h * 0.1);

  // A row of molar-ish tooth shapes with roots and restorations.
  for (let i = 0; i < 5; i++) {
    const x = 130 + i * 185;
    const isTarget = i === 3;
    ctx.fillStyle = isTarget ? "#c8ccd2" : "#9aa0a8";
    ctx.beginPath();
    ctx.roundRect(x, h * 0.2, 90, 120, 14);
    ctx.fill();
    // Roots
    ctx.beginPath();
    ctx.moveTo(x + 18, h * 0.32);
    ctx.quadraticCurveTo(x + 8, h * 0.55, x + 24, h * 0.72);
    ctx.quadraticCurveTo(x + 40, h * 0.55, x + 44, h * 0.32);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 48, h * 0.32);
    ctx.quadraticCurveTo(x + 40, h * 0.55, x + 58, h * 0.74);
    ctx.quadraticCurveTo(x + 76, h * 0.55, x + 74, h * 0.32);
    ctx.fill();
    if (isTarget) {
      // Existing restoration margin (brighter band).
      ctx.strokeStyle = "#e8ebee";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(x + 10, h * 0.22, 70, 26, 6);
      ctx.stroke();
      // Recurrent decay spot (dark).
      ctx.fillStyle = "#3a3f46";
      ctx.beginPath();
      ctx.arc(x + 70, h * 0.24, 9, 0, Math.PI * 2);
      ctx.fill();
      // Target callout.
      ctx.strokeStyle = "#7dd3fc";
      ctx.lineWidth = 3;
      ctx.strokeRect(x - 12, h * 0.17, 114, h * 0.62);
      ctx.fillStyle = "#7dd3fc";
      ctx.font = "bold 26px sans-serif";
      ctx.fillText(`Tooth ${toothLabel}`, x + 2, h * 0.16 - 8);
    }
  }

  // Clear synthetic labeling.
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText("SYNTHETIC DEMO RADIOGRAPH - NOT A REAL PATIENT", 20, h - 46);
  ctx.font = "16px sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("PreAuthOS sample attachment - generated locally, zero PHI", 20, h - 20);

  const dataUrl = canvas.toDataURL("image/jpeg", REENCODE_QUALITY);
  return {
    id: crypto.randomUUID(),
    name: `sample-synthetic-xray-${toothLabel}.jpg`,
    mime: "image/jpeg",
    dataUrl,
    width: w,
    height: h,
    bytes: Math.round((dataUrl.length * 3) / 4),
  };
}
