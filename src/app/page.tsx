"use client";

import { useState } from "react";
import { AppShell, TABS, TabPlaceholder, type TabId } from "@/components/AppShell";
import { ReadinessStudio } from "@/components/ReadinessStudio";
import { CopayEstimator } from "@/components/CopayEstimator";
import { AppealBuilder } from "@/components/AppealBuilder";
import { useStudio } from "@/lib/ui/use-studio";

export default function Home() {
  const studio = useStudio();
  const [tab, setTab] = useState<TabId>("studio");

  return (
    <AppShell
      packId={studio.state.packId}
      packOptions={studio.packOptions}
      onPackChange={studio.setPack}
      role={studio.role}
      onRoleChange={studio.setRole}
      activeTab={tab}
      onTabChange={setTab}
    >
      {tab === "studio" ? (
        <ReadinessStudio studio={studio} />
      ) : tab === "copay" ? (
        <CopayEstimator />
      ) : tab === "appeals" ? (
        // Keyed on caseKey: switching cases/packs or New Case remounts the
        // builder, clearing stale letters and re-seeding from the demo case.
        <AppealBuilder key={studio.caseKey} studio={studio} />
      ) : (
        <TabPlaceholder tab={TABS.find((t) => t.id === tab) as (typeof TABS)[number]} />
      )}
    </AppShell>
  );
}
