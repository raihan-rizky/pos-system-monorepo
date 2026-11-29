import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/features/financial-analysis/use-financial-analysis", () => ({
  useFinancialAnalysisAccess: () => ({ weekly: true }),
  useWeeklyFinancialAnalysis: () => ({ unread: true }),
}));
vi.mock("@/features/notifications/components/NotificationProvider", () => ({
  useNotifications: () => ({ unreadCount: 32 }),
}));

import { DeferredAssistantWidget } from "../DeferredAssistantWidget";

it("surfaces both unread counts on the shared launcher before the assistant loads", () => {
  const html = renderToStaticMarkup(<DeferredAssistantWidget />);

  expect(html).toContain('aria-label="32 notifikasi belum dibaca"');
  expect(html).toContain('aria-label="Buka ringkasan keuangan, 1 belum dibaca"');
  expect(html).toContain('width="78" height="78"');
});
