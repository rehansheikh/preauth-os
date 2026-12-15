"use client";

import { useState } from "react";
import { AppShell, type TabId } from "@/components/AppShell";
import { ReadinessStudio } from "@/components/ReadinessStudio";
import { CopayEstimator } from "@/components/CopayEstimator";
import { AppealBuilder } from "@/components/AppealBuilder";
import { PipelineTracker } from "@/components/PipelineTracker";
import { AnalyticsDashboard } from "@/components/AnalyticsDashboard";
import { useStudio, type StudioRole } from "@/lib/ui/use-studio";

export default function Home() {
  const studio = useStudio();
  const [tab, setTab] = useState<TabId>("studio");

  // Role pills act as shortcuts: DSO HQ opens the DSO tab; leaving the DSO
  // role while on the DSO tab returns to the studio. Any tab stays freely
  // clickable.
  const handleRoleChange = (role: StudioRole) => {
    studio.setRole(role);
    if (role === "dso-hq") setTab("dso");
    else if (tab === "dso") setTab("studio");
  };

  return (
    <AppShell
      packId={studio.state.packId}
      packOptions={studio.packOptions}
      onPackChange={studio.setPack}
      role={studio.role}
      onRoleChange={handleRoleChange}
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
      ) : tab === "tracker" ? (
        <PipelineTracker studio={studio} onOpenAppeals={() => setTab("appeals")} />
      ) : (
        // Keyed on role so the default analytics mode follows the role pill:
        // Dentist / Front Desk → My Clinic (Live); DSO HQ → DSO Network (Demo).
        <AnalyticsDashboard
          key={studio.role}
          initialMode={studio.role === "dso-hq" ? "network" : "live"}
        />
      )}
    </AppShell>
  );
}
