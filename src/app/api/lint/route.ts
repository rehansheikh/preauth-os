import { guardedPost } from "@/lib/api/guard";
import { LintRequestSchema } from "@/lib/api/schemas";
import { evaluateCase, UnknownPackError } from "@/rules/engine";
import { getPack } from "@/rules/packs";

/** POST /api/lint — deterministic readiness check against a Policy Pack. */
export async function POST(request: Request) {
  return guardedPost(request, LintRequestSchema, { route: "lint" }, ({ case: c }) => {
    const pack = getPack(c.packId);
    if (!pack) throw new UnknownPackError(c.packId);
    return { body: { evaluation: evaluateCase(pack, c) } };
  });
}
