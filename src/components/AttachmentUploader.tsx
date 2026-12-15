"use client";

import { useRef, useState } from "react";
import { FileWarning, ImagePlus, Loader2, ScanLine, XCircle } from "lucide-react";
import {
  generateSampleRadiograph,
  MAX_IMAGE_BYTES,
  readFileHeader,
  sanitizeImageFile,
  validateImage,
  type Attachment,
} from "@/lib/image-sanitizer";

const REJECTION_TEXT: Record<string, string> = {
  mime_not_allowed: "Only JPEG and PNG images are accepted.",
  oversize: `File exceeds the ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB limit.`,
  header_mismatch: "File contents do not match its image type (magic-byte check failed).",
};

interface AttachmentUploaderProps {
  attachments: Attachment[];
  onAdd: (attachment: Attachment) => void;
  onRemove: (id: string) => void;
  /** Tooth stamped on the generated sample radiograph. */
  defaultTooth?: string;
}

export function AttachmentUploader({ attachments, onAdd, onRemove, defaultTooth = "46" }: AttachmentUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        // Cheap pre-checks before the expensive decode, then the full
        // magic-byte + re-encode pass in sanitizeImageFile.
        const header = await readFileHeader(file);
        const validation = validateImage({ mime: file.type, sizeBytes: file.size, header });
        if (!validation.ok) {
          setError(`${file.name}: ${REJECTION_TEXT[validation.reason]}`);
          continue;
        }
        const sanitized = await sanitizeImageFile(file);
        onAdd(sanitized);
      }
    } catch {
      setError("Could not process the image. Try a different file.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const attachSample = () => {
    setError(null);
    onAdd(generateSampleRadiograph(defaultTooth));
  };

  return (
    <div>
      <p className="text-xs font-medium text-slate-600">
        Radiographs / photos (JPEG/PNG, max 5 MB, EXIF stripped in-browser)
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png"
          multiple
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-500 hover:bg-teal-50 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <ImagePlus className="h-3.5 w-3.5" aria-hidden />}
          Upload Attachment
        </button>
        <button
          type="button"
          onClick={attachSample}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-500 hover:bg-teal-50"
        >
          <ScanLine className="h-3.5 w-3.5" aria-hidden />
          Attach Sample Synthetic X-Ray
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs text-rose-700">
          <FileWarning className="h-3.5 w-3.5" aria-hidden />
          {error}
        </p>
      )}

      {attachments.length > 0 && (
        <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {attachments.map((att) => (
            <li key={att.id} className="group relative overflow-hidden rounded-lg border border-slate-200 bg-white">
              {/* Sanitized re-encode (EXIF stripped) — safe to preview. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- local data URL, not a remote image */}
              <img src={att.dataUrl} alt={`${att.name} preview (sanitized)`} className="h-24 w-full object-cover" />
              <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                <span className="truncate text-[11px] font-medium text-slate-600">{att.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${att.name}`}
                  onClick={() => onRemove(att.id)}
                  className="rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
