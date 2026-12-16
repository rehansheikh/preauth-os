"use client";

import { useEffect, useState } from "react";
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
  // Front-desk privacy screen (shared monitors): Ctrl/Cmd+Shift+L toggles the
  // PHI blur from anywhere in the app.
  const [phiBlurred, setPhiBlurred] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "l") {
        event.preventDefault();
        setPhiBlurred((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Every tab change — nav click, role-pill shortcut, or tracker hand-off —
  // lands at the top of the new tab's content instead of the old scroll offset.
  const goToTab = (next: TabId) => {
    setTab(next);
    window.scrollTo({ top: 0 });
  };

  // Role pills act as shortcuts: DSO HQ opens the DSO tab; leaving the DSO
  // role while on the DSO tab returns to the studio. Any tab stays freely
  // clickable.
  const handleRoleChange = (role: StudioRole) => {
    studio.setRole(role);
    if (role === "dso-hq") goToTab("dso");
    else if (tab === "dso") goToTab("studio");
  };

  return (
    <AppShell
      packId={studio.state.packId}
      packOptions={studio.packOptions}
      onPackChange={studio.setPack}
      role={studio.role}
      onRoleChange={handleRoleChange}
      activeTab={tab}
      onTabChange={goToTab}
      phiBlurred={phiBlurred}
      onTogglePhiBlur={() => setPhiBlurred((v) => !v)}
    >
      {tab === "studio" ? (
        <ReadinessStudio studio={studio} phiBlurred={phiBlurred} />
      ) : tab === "copay" ? (
        <CopayEstimator />
      ) : tab === "appeals" ? (
        // Keyed on caseKey: switching cases/packs or New Case remounts the
        // builder, clearing stale letters and re-seeding from the demo case.
        <AppealBuilder key={studio.caseKey} studio={studio} />
      ) : tab === "tracker" ? (
        <PipelineTracker studio={studio} onOpenAppeals={() => goToTab("appeals")} />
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
