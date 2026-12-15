import { guardedPost } from "@/lib/api/guard";
import { NarrativeRequestSchema } from "@/lib/api/schemas";
import { getAIClient } from "@/lib/ai/client";
import { NARRATIVE_SYSTEM_PROMPT, narrativeFallback, policyContext } from "@/lib/ai/templates";
import { evaluateCase, UnknownPackError } from "@/rules/engine";
import { getPack } from "@/rules/packs";

/** POST /api/narrative — pre-auth narrative grounded in rule-engine output. */
export async function POST(request: Request) {
  return guardedPost(request, NarrativeRequestSchema, { route: "narrative" }, async (input) => {
    const pack = getPack(input.case.packId);
    if (!pack) throw new UnknownPackError(input.case.packId);
    const evaluation = evaluateCase(pack, input.case);
    const ai = await getAIClient().generate({
      task: "narrative",
      system: NARRATIVE_SYSTEM_PROMPT,
      context: policyContext(pack, evaluation),
      clinicalNotes: input.notes,
      fallbackText: narrativeFallback(pack, evaluation, input.notes),
      maxTokens: input.maxTokens,
    });
    return {
      body: {
        narrative: ai.text,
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
