import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as lint } from "@/app/api/lint/route";
import { POST as narrative } from "@/app/api/narrative/route";
import { POST as appeal } from "@/app/api/appeal/route";
import { GET as policies } from "@/app/api/policies/route";
import { firewallScan } from "@/lib/api/guard";
import { scrubPhi } from "@/lib/phi-scrubber";
import { apiRateLimiter } from "@/lib/security/rate-limit";
import { SEED_CASES } from "@/lib/seed-cases";

type Handler = (req: Request) => Promise<Response>;

function post(handler: Handler, body: unknown, ip = "203.0.113.7", headers: Record<string, string> = {}) {
  return handler(
    new Request("http://localhost/api/x", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

const crown = SEED_CASES[0];
const appealCase = SEED_CASES[2];

beforeEach(() => {
  apiRateLimiter.reset();
  vi.stubEnv("FIREWORKS_API_KEY", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("server-side PHI firewall (422)", () => {
  it("rejects raw notes on /api/narrative with 422 and reports types only", async () => {
    const res = await post(narrative, { case: crown.input, notes: crown.rawNotes });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe("unredacted_phi");
    expect(body.phiTypes).toEqual(expect.arrayContaining(["PATIENT_NAME", "CDCP_ID", "EMAIL"]));
    // The response must never echo the PHI back.
    expect(JSON.stringify(body)).not.toContain("Avery");
    expect(JSON.stringify(body)).not.toContain("12345678901");
  });

  it("rejects raw PHI in the appeal denial reason with 422", async () => {
    const res = await post(appeal, {
      case: appealCase.input,
      notes: "",
      denialReason: "Denied for Mrs. Marguerite Tremblay, call 514-555-0100",
      decisionDate: "2026-11-20",
    });
    expect(res.status).toBe(422);
  });

  it("rejects PHI hidden in nested fields on /api/lint with 422", async () => {
    const res = await post(lint, { case: crown.input, extra: { note: ["contact jane@example.com"] } });
    expect(res.status).toBe(422);
  });

  it("firewallScan walks nested strings", () => {
    expect(firewallScan({ a: [{ b: "DOB: 1990-01-02" }] })).toEqual(["DOB"]);
    expect(firewallScan({ a: [{ b: "tooth 46" }] })).toEqual([]);
  });
});

describe("API routes — happy paths", () => {
  it("GET /api/policies lists the 4 packs with CDCP as default", async () => {
    const res = await policies();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.defaultPackId).toBe("cdcp-2026");
    expect(body.packs).toHaveLength(4);
  });

  it("POST /api/lint returns an evaluation and measured latency", async () => {
    const res = await post(lint, { case: crown.input });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.evaluation.verdict).toBe("needs_attention");
    expect(typeof body.latencyMs).toBe("number");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("POST /api/narrative accepts scrubbed notes and falls back deterministically without a key", async () => {
    const { text } = scrubPhi(crown.rawNotes);
    const res = await post(narrative, { case: crown.input, notes: text });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ai).toMatchObject({ provider: "deterministic", usedFallback: true, fallbackReason: "no_api_key" });
    expect(body.narrative).toContain("[PATIENT_NAME]");
    expect(body.narrative).toMatch(/radiograph is stale/i);
  });

  it("POST /api/appeal returns a letter and the 60-day deadline", async () => {
    const { text } = scrubPhi(appealCase.rawNotes);
    const res = await post(appeal, { case: appealCase.input, notes: text, ...appealCase.appeal });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.appeal).toMatchObject({ deadline: "2027-01-19", windowDays: 60 });
    expect(body.letter).toMatch(/exclusion N05/);
  });
});

describe("API routes — validation & abuse controls", () => {
  it("returns 400 with paths only for schema violations", async () => {
    const res = await post(lint, { case: { ...crown.input, patientAge: -4 } });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("validation_failed");
    expect(body.issues[0].path).toBe("case.patientAge");
  });

  it("returns 400 for malformed JSON", async () => {
    expect((await post(lint, "{not json")).status).toBe(400);
  });

  it("returns 415 for non-JSON content types", async () => {
    const res = await post(lint, "x", undefined, { "content-type": "text/plain" });
    expect(res.status).toBe(415);
  });

  it("returns 413 for oversized bodies", async () => {
    const res = await post(lint, { case: crown.input, pad: "x".repeat(70_000) });
    expect(res.status).toBe(413);
  });

  it("returns 404 for an unknown policy pack", async () => {
    const res = await post(lint, { case: { ...crown.input, packId: "no-such-pack" } });
    expect(res.status).toBe(404);
  });

  it("rate-limits per IP with 429 and Retry-After", async () => {
    let last: Response | undefined;
    for (let i = 0; i < 31; i++) last = await post(lint, { case: crown.input }, "198.51.100.1");
    expect(last?.status).toBe(429);
    expect(Number(last?.headers.get("retry-after"))).toBeGreaterThan(0);
    // A different IP is unaffected.
    expect((await post(lint, { case: crown.input }, "198.51.100.2")).status).toBe(200);
  });
});
