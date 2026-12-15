import { describe, expect, it } from "vitest";
import {
  ALLOWED_IMAGE_MIMES,
  JPEG_MAGIC,
  MAX_IMAGE_BYTES,
  PNG_MAGIC,
  sniffImageType,
  validateImage,
  type ImageValidationInput,
} from "@/lib/image-sanitizer";

const jpegHeader = (extra = 0) => new Uint8Array([...JPEG_MAGIC, 0xe0, ...new Array(extra).fill(0)]);
const pngHeader = (extra = 0) => new Uint8Array([...PNG_MAGIC, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(extra).fill(0)]);

function input(overrides: Partial<ImageValidationInput>): ImageValidationInput {
  return { mime: "image/jpeg", sizeBytes: 1024, header: jpegHeader(), ...overrides };
}

describe("image sanitizer — magic-byte sniffing", () => {
  it("recognizes JPEG (FF D8 FF) and PNG (89 50 4E 47) headers", () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
  });

  it("rejects GIF, BMP, WebP, PDF, EXE and truncated headers", () => {
    expect(sniffImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull(); // GIF
    expect(sniffImageType(new Uint8Array([0x42, 0x4d]))).toBeNull(); // BMP
    expect(sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBeNull(); // RIFF/WebP
    expect(sniffImageType(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBeNull(); // %PDF
    expect(sniffImageType(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))).toBeNull(); // DOS EXE
    expect(sniffImageType(new Uint8Array([0xff, 0xd8]))).toBeNull(); // too short
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });
});

describe("image sanitizer — allowlist validation", () => {
  it("accepts well-formed JPEG and PNG files", () => {
    expect(validateImage(input({}))).toEqual({ ok: true, mime: "image/jpeg" });
    expect(
      validateImage(input({ mime: "image/png", header: pngHeader() })),
    ).toEqual({ ok: true, mime: "image/png" });
  });

  it("rejects non-allowlisted MIME types regardless of bytes", () => {
    for (const mime of ["image/gif", "image/webp", "image/heic", "application/pdf", ""]) {
      expect(validateImage(input({ mime }))).toEqual({ ok: false, reason: "mime_not_allowed" });
    }
    expect(ALLOWED_IMAGE_MIMES).toEqual(["image/jpeg", "image/png"]);
  });

  it("rejects files above the 5 MB limit", () => {
    expect(validateImage(input({ sizeBytes: MAX_IMAGE_BYTES + 1 }))).toEqual({ ok: false, reason: "oversize" });
    expect(validateImage(input({ sizeBytes: MAX_IMAGE_BYTES }))).toEqual({ ok: true, mime: "image/jpeg" });
    expect(validateImage(input({ sizeBytes: 0 }))).toEqual({ ok: false, reason: "oversize" });
  });

  it("rejects header/MIME mismatches (spoofed extensions)", () => {
    // A PNG payload declared as image/jpeg.
    expect(validateImage(input({ mime: "image/jpeg", header: pngHeader() }))).toEqual({
      ok: false,
      reason: "header_mismatch",
    });
    // A JPEG payload declared as image/png.
    expect(validateImage(input({ mime: "image/png", header: jpegHeader() }))).toEqual({
      ok: false,
      reason: "header_mismatch",
    });
    // Arbitrary bytes with an allowlisted MIME type (e.g. an EXE renamed to .jpg).
    expect(validateImage(input({ mime: "image/jpeg", header: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) }))).toEqual({
      ok: false,
      reason: "header_mismatch",
    });
  });
});
