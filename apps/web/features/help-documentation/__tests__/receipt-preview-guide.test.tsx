import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AUDITED_HELP_STEP_TARGETS } from "../components/audited-help-step-targets";
import { VisualGuideMockup, isKnownHelpVisualTarget } from "../components/VisualGuideMockup";

describe("Panduan perubahan nota", () => {
  it("menghubungkan filter, pratinjau struk, dan perbandingan ke panduan Owner", async () => {
    expect(AUDITED_HELP_STEP_TARGETS["owner-receipt-changes"]).toEqual([
      ["history", "history-activity-filters"],
      ["history", "history-receipt-preview"],
      ["history", "history-receipt-comparison"],
    ]);
    expect(isKnownHelpVisualTarget({ page: "history", target: "history-receipt-preview" })).toBe(true);
    const { HELP_ROLE_CONTENT } = await import("../components/HelpContent");
    expect(HELP_ROLE_CONTENT.OWNER.find(guide => guide.id === "owner-receipt-changes")?.steps).toHaveLength(3);
    const html = renderToStaticMarkup(<VisualGuideMockup visual={{ page: "history", target: "history-receipt-preview", callout: "Pratinjau struk" }} stepNumber={2} stepTitle="Periksa struk" />);
    expect(html).toContain('data-help-target="history-receipt-preview"');
    expect(html).toContain('/images/changelog/pratinjau-perubahan-nota.png');
    expect(html).toContain('width="1380"');
    expect(html).toContain('height="868"');
    expect(html).toContain('Data contoh');
  });
});
