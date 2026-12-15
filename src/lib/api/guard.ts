import "server-only";
import type { z } from "zod";
import { MAX_BODY_BYTES } from "@/lib/constants";
import { rawPhiTypes, type PhiType } from "@/lib/phi-scrubber";
import { apiRateLimiter, clientIp, type SlidingWindowRateLimiter } from "@/lib/security/rate-limit";

/**
 * Shared hardening for mutating API routes:
 *   rate limit → body size → JSON parse → Zod → PHI firewall → handler.
 *
 * Logging policy: only route, status, latency and error class. Never bodies.
 */

export interface GuardOptions {
  route: string;
  limiter?: SlidingWindowRateLimiter;
}

type HandlerResult = { status?: number; body: Record<string, unknown> };

export function collectStrings(value: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 8) return out;
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out, depth + 1);
  else if (value && typeof value === "object")
    for (const v of Object.values(value as Record<string, unknown>)) collectStrings(v, out, depth + 1);
  return out;
}

/** Returns the distinct PHI types found in any string field of the payload. */
export function firewallScan(payload: unknown): PhiType[] {
  const found = new Set<PhiType>();
  for (const s of collectStrings(payload)) for (const t of rawPhiTypes(s)) found.add(t);
  return [...found];
}

function json(status: number, body: Record<string, unknown>, extraHeaders?: Record<string, string>) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}

function logEvent(route: string, status: number, latencyMs: number, errorClass?: string) {
  // Metadata only. Never log request or response bodies.
  if (process.env.NODE_ENV === "test") return;
  console.info(JSON.stringify({ route, status, latencyMs, ...(errorClass ? { errorClass } : {}) }));
}

export async function guardedPost<S extends z.ZodType>(
  request: Request,
  schema: S,
  opts: GuardOptions,
  handler: (input: z.infer<S>) => Promise<HandlerResult> | HandlerResult,
): Promise<Response> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const done = (status: number, body: Record<string, unknown>, headers?: Record<string, string>, err?: string) => {
    const latencyMs = ms();
    logEvent(opts.route, status, latencyMs, err);
    return json(status, { ...body, latencyMs }, headers);
  };

  const limiter = opts.limiter ?? apiRateLimiter;
  const rl = limiter.check(`${opts.route}:${clientIp(request.headers)}`);
  const rlHeaders = { "X-RateLimit-Limit": String(rl.limit), "X-RateLimit-Remaining": String(rl.remaining) };
  if (!rl.allowed) {
    return done(
      429,
      { error: "rate_limited", message: "Too many requests. Please retry shortly." },
      { ...rlHeaders, "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) },
      "RateLimited",
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return done(415, { error: "unsupported_media_type", message: "Expected application/json." }, rlHeaders, "MediaType");
  }

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) {
    return done(413, { error: "payload_too_large" }, rlHeaders, "TooLarge");
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return done(400, { error: "invalid_body" }, rlHeaders, "ReadError");
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return done(413, { error: "payload_too_large" }, rlHeaders, "TooLarge");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return done(400, { error: "invalid_json" }, rlHeaders, "InvalidJson");
  }

  // PHI firewall runs before schema validation so that rejected payloads are
  // never echoed back in validation errors.
  const phiTypes = firewallScan(payload);
  if (phiTypes.length > 0) {
    return done(
      422,
      {
        error: "unredacted_phi",
        message: "Request rejected: unredacted PHI detected. Run the client-side scrubber before submitting.",
        phiTypes,
      },
      rlHeaders,
      "PhiFirewall",
    );
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return done(
      400,
      {
        error: "validation_failed",
        // Paths + messages only, never input values.
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      rlHeaders,
      "Validation",
    );
  }

  try {
    const result = await handler(parsed.data);
    return done(result.status ?? 200, result.body, rlHeaders);
  } catch (err) {
    const name = err instanceof Error ? err.name : "UnknownError";
    if (name === "UnknownPackError") {
      return done(404, { error: "unknown_policy_pack" }, rlHeaders, name);
    }
    return done(500, { error: "internal_error" }, rlHeaders, name);
  }
}
