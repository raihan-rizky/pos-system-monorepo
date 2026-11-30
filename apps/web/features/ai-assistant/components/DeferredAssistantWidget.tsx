"use client";

import dynamic from "next/dynamic";
import { useState, type ComponentProps } from "react";
import { useFinancialAnalysisAccess } from "@/features/financial-analysis/use-financial-analysis";
import { useMonthlyFinancialAnalysis } from "@/features/financial-analysis/use-monthly-financial-analysis";
import { useNotifications } from "@/features/notifications/components/NotificationProvider";
import { AssistantLauncher } from "./AssistantLauncher";
import launcherStyles from "./assistant-launcher.module.css";

type AssistantStart = "chat" | "weekly";

const AssistantWidget = dynamic(
  () => import("./AssistantWidget").then((module) => module.AssistantWidget),
  {
    ssr: false,
    loading: () => <DormantAssistantLauncher loading />,
  },
);

function WeeklyDormantLauncher(props: ComponentProps<typeof AssistantLauncher>) {
  const monthly = useMonthlyFinancialAnalysis();
  return <AssistantLauncher {...props} weeklyUnread={monthly.unread} />;
}

function DormantAssistantLauncher({ loading = false, onOpen }: {
  loading?: boolean;
  onOpen?: (start: AssistantStart) => void;
}) {
  const { unreadCount } = useNotifications();
  const access = useFinancialAnalysisAccess();
  const Launcher = access.weekly ? WeeklyDormantLauncher : AssistantLauncher;

  return <div className={`fixed bottom-24 right-4 z-50 flex flex-col items-end md:bottom-6 md:right-6 ${launcherStyles.layer}`}>
    <Launcher open={false} loading={loading} generalUnread={unreadCount} weeklyUnread={false}
      onToggle={() => onOpen?.("chat")} onShowWeekly={() => onOpen?.("weekly")} />
  </div>;
}

export function DeferredAssistantWidget({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [start, setStart] = useState<AssistantStart | null>(defaultOpen ? "chat" : null);

  if (start) {
    return <AssistantWidget defaultOpen initialWeeklyFocus={start === "weekly"} animateInitialClick={start === "chat" && !defaultOpen} />;
  }

  return <DormantAssistantLauncher onOpen={setStart} />;
}
