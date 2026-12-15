import { z } from "zod";
import { CaseInputSchema } from "@/rules/schema";

/**
 * Swappable persistence for de-identified case drafts.
 *
 * The default adapter keeps data in the user's own browser (localStorage), so
 * nothing is stored server-side. The PHI token vault is deliberately NOT part
 * of a stored case: it lives only in memory for the active session.
 */

export const StoredCaseSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(120),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  input: CaseInputSchema,
  /** De-identified (tokenized) notes only — never raw PHI. */
  notes: z.string().max(8_000).default(""),
  // --- Pipeline tracking (backward-compatible: all optional with defaults) ---
  status: z.enum(["draft", "ready", "submitted", "approved", "denied"]).default("draft"),
  /** Append-only lifecycle trail (de-identified: status + timestamp only). */
  statusHistory: z
    .array(
      z.object({
        status: z.enum(["draft", "ready", "submitted", "approved", "denied"]),
        at: z.iso.datetime(),
      }),
    )
    .default([]),
  estimatedValueCad: z.number().nonnegative().default(0),
  submittedAt: z.iso.date().optional(),
  decisionDate: z.iso.date().optional(),
  denialCode: z.string().max(12).optional(),
  payerRef: z.string().max(40).optional(),
  packId: z.string().regex(/^[a-z0-9-]+$/).optional(),
});
export type StoredCase = z.infer<typeof StoredCaseSchema>;
export type PipelineStatus = StoredCase["status"];

export interface StorageAdapter {
  list(): Promise<StoredCase[]>;
  get(id: string): Promise<StoredCase | undefined>;
  save(record: StoredCase): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

/** Minimal Storage surface so tests can inject an in-memory implementation. */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const STORAGE_KEY = "preauthos:cases:v1";

export class LocalBrowserStorageAdapter implements StorageAdapter {
  constructor(
    private readonly store: KeyValueStore | undefined = typeof window !== "undefined"
      ? window.localStorage
      : undefined,
    private readonly key: string = STORAGE_KEY,
  ) {}

  private read(): StoredCase[] {
    if (!this.store) return [];
    const raw = this.store.getItem(this.key);
    if (!raw) return [];
    try {
      const parsed = z.array(z.unknown()).parse(JSON.parse(raw));
      // Drop records that no longer match the schema instead of crashing.
      return parsed.flatMap((r) => {
        const res = StoredCaseSchema.safeParse(r);
        return res.success ? [res.data] : [];
      });
    } catch {
      return [];
    }
  }

  private write(records: StoredCase[]): void {
    this.store?.setItem(this.key, JSON.stringify(records));
  }

  async list(): Promise<StoredCase[]> {
    return this.read().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string): Promise<StoredCase | undefined> {
    return this.read().find((r) => r.id === id);
  }

  async save(record: StoredCase): Promise<void> {
    const valid = StoredCaseSchema.parse(record);
    const records = this.read().filter((r) => r.id !== valid.id);
    records.push(valid);
    this.write(records);
  }

  async remove(id: string): Promise<void> {
    this.write(this.read().filter((r) => r.id !== id));
  }

  async clear(): Promise<void> {
    this.store?.removeItem(this.key);
  }
}

/** In-memory adapter for tests and server-side rendering. */
export class MemoryStorageAdapter implements StorageAdapter {
  private readonly records = new Map<string, StoredCase>();
  async list() {
    return [...this.records.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async get(id: string) {
    return this.records.get(id);
  }
  async save(record: StoredCase) {
    this.records.set(record.id, StoredCaseSchema.parse(record));
  }
  async remove(id: string) {
    this.records.delete(id);
  }
  async clear() {
    this.records.clear();
  }
}
