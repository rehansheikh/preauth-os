import { z } from "zod";
import { CaseInputSchema } from "@/rules/schema";
import { MAX_NOTES_CHARS } from "@/lib/constants";

const notes = z.string().max(MAX_NOTES_CHARS).default("");

export const LintRequestSchema = z.object({
  case: CaseInputSchema,
});
export type LintRequest = z.infer<typeof LintRequestSchema>;

export const NarrativeRequestSchema = z.object({
  case: CaseInputSchema,
  notes,
  maxTokens: z.number().int().positive().max(4000).optional(),
});
export type NarrativeRequest = z.infer<typeof NarrativeRequestSchema>;

export const AppealRequestSchema = z.object({
  case: CaseInputSchema,
  notes,
  denialReason: z.string().min(3).max(1_000),
  denialCode: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,12}$/)
    .optional(),
  decisionDate: z.iso.date(),
  maxTokens: z.number().int().positive().max(4000).optional(),
});
export type AppealRequest = z.infer<typeof AppealRequestSchema>;
