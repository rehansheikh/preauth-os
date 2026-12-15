import type { Verdict } from "@/rules/schema";

/** Latency pill text, e.g. "240ms · Fireworks" or "12ms · Deterministic Fallback". */
export function latencyPill(ai: { provider: string; latencyMs: number }): string {
  const provider = ai.provider === "fireworks" ? "Fireworks" : "Deterministic Fallback";
  return `${ai.latencyMs}ms · ${provider}`;
}

export const VERDICT_META: Record<
  Verdict,
  { label: string; tone: "green" | "amber" | "red" | "teal"; hint: string }
> = {
  ready: { label: "Ready to submit", tone: "green", hint: "All checks pass with current documentation." },
  needs_attention: { label: "Needs attention", tone: "amber", hint: "Resolve warnings or failures before submitting." },
  blocked: { label: "Blocked", tone: "red", hint: "A hard exclusion or frequency limit blocks this request." },
  no_preauth_needed: { label: "No pre-auth needed", tone: "teal", hint: "Submit as a regular claim." },
};

export function verdictMeta(v: Verdict) {
  return VERDICT_META[v];
}
