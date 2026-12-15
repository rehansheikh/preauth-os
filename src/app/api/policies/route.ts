import { listPacks, summarizePack, DEFAULT_PACK_ID } from "@/rules/packs";

/** GET /api/policies — available Policy Packs (static metadata, no PHI). */
export async function GET() {
  return Response.json({
    defaultPackId: DEFAULT_PACK_ID,
    packs: listPacks().map(summarizePack),
  });
}
