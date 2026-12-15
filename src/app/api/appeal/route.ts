import { guardedPost } from "@/lib/api/guard";
import { AppealRequestSchema } from "@/lib/api/schemas";
import { getAIClient } from "@/lib/ai/client";
import { APPEAL_SYSTEM_PROMPT, appealFallback, policyContext } from "@/lib/ai/templates";
import { appealDeadline, evaluateCase, UnknownPackError } from "@/rules/engine";
import { getPack } from "@/rules/packs";

/** POST /api/appeal — reconsideration letter + appeal deadline. */
export async function POST(request: Request) {
  return guardedPost(request, AppealRequestSchema, { route: "appeal" }, async (input) => {
    const pack = getPack(input.case.packId);
    if (!pack) throw new UnknownPackError(input.case.packId);
    const evaluation = evaluateCase(pack, input.case);
    const deadline = appealDeadline(pack, input.decisionDate);
    // Trusted context only. The payer-supplied denial reason is untrusted
    // free text, so it is passed separately and wrapped in its own
    // sanitized <denial_reason> block — never merged into <policy_context>.
    const context = [
      policyContext(pack, evaluation),
      input.denialCode ? `Denial code: ${input.denialCode}` : "",
      `Decision date: ${input.decisionDate}; reconsideration deadline: ${deadline} (${pack.appeal.citation.ref})`,
    ]
      .filter(Boolean)
      .join("\n");
    const ai = await getAIClient().generate({
      task: "appeal",
      system: APPEAL_SYSTEM_PROMPT,
      context,
      clinicalNotes: input.notes,
      denialReason: input.denialReason,
      fallbackText: appealFallback(pack, evaluation, {
        denialReason: input.denialReason,
        denialCode: input.denialCode,
        decisionDate: input.decisionDate,
        deadline,
        notes: input.notes,
      }),
      maxTokens: input.maxTokens,
    });
    return {
      body: {
        letter: ai.text,
        appeal: {
          decisionDate: input.decisionDate,
          deadline,
          windowDays: pack.appeal.windowDays,
          citation: pack.appeal.citation,
        },
        ai: {
          provider: ai.provider,
          model: ai.model,
          latencyMs: ai.latencyMs,
          usedFallback: ai.usedFallback,
          fallbackReason: ai.fallbackReason,
        },
        evaluation,
      },
    };
  });
}
