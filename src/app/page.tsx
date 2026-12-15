import { FileCheck2, Lock, Scale, ShieldCheck } from "lucide-react";
import { APP_NAME, APP_TAGLINE, ZERO_PHI_NOTICE } from "@/lib/constants";
import { listPacks } from "@/rules/packs";

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Zero-PHI by design",
    body: ZERO_PHI_NOTICE,
  },
  {
    icon: Scale,
    title: "Rule-backed, deterministic",
    body: "Every pass, warn and fail cites the exact policy clause it came from. Same input, same answer.",
  },
  {
    icon: FileCheck2,
    title: "Narratives & appeals",
    body: "Grounded pre-auth narratives and reconsideration letters, with appeal deadlines tracked automatically.",
  },
  {
    icon: Lock,
    title: "Hardened API",
    body: "Zod validation, per-IP rate limits, strict CSP and a server-side PHI firewall on every request.",
  },
];

export default function Home() {
  const packs = listPacks();
  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-wider text-teal-700 dark:text-teal-400">
        Nexus Hackathon · Sprint 1
      </p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">{APP_NAME}</h1>
      <p className="mt-3 max-w-2xl text-lg text-zinc-600 dark:text-zinc-400">{APP_TAGLINE}.</p>

      <section className="mt-10 grid gap-4 sm:grid-cols-2">
        {FEATURES.map(({ icon: Icon, title, body }) => (
          <div key={title} className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
            <Icon className="h-5 w-5 text-teal-700 dark:text-teal-400" aria-hidden />
            <h2 className="mt-3 font-medium">{title}</h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{body}</p>
          </div>
        ))}
      </section>

      <section className="mt-12">
        <h2 className="text-lg font-semibold">Policy Packs</h2>
        <ul className="mt-4 divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {packs.map((p) => (
            <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3">
              <span className="font-medium">{p.name}</span>
              <span className="font-mono text-xs text-zinc-500">
                {p.codeSystem} · {p.version} · {p.status}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
