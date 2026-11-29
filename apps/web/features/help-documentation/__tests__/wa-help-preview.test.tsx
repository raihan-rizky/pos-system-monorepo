import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AUDITED_HELP_STEP_TARGETS } from "../components/audited-help-step-targets";
import { VisualGuideMockup, isKnownHelpVisualTarget } from "../components/VisualGuideMockup";
import { HELP_VISUAL_PAGE_CONFIG } from "../components/help-visual-registry";

const expectedTargets = [
  ["whatsapp", "wa-inbox"],
  ["whatsapp", "wa-send"],
  ["whatsapp", "wa-unknown-status"],
] as const;

describe("WhatsApp help preview", () => {
  it("audits and renders the three manual-reply steps with a sanitized conversation", async () => {
    expect(AUDITED_HELP_STEP_TARGETS["wa-manual-reply"]).toEqual(expectedTargets);
    expect(HELP_VISUAL_PAGE_CONFIG.whatsapp).toBeDefined();

    for (const [page, target] of expectedTargets) {
      expect(isKnownHelpVisualTarget({ page, target })).toBe(true);
    }

    const { HELP_ROLE_CONTENT } = await import("../components/HelpContent");
    for (const role of ["OWNER", "ADMIN"]) {
      const guide = HELP_ROLE_CONTENT[role].find((item) => item.id === "wa-manual-reply");
      expect(guide, `${role} WhatsApp guide`).toBeDefined();
      expect(guide!.steps.map((step) => [step.visual?.page, step.visual?.target])).toEqual(
        expectedTargets,
      );
    }

    const previewCases = [
      { target: "wa-inbox", title: "Buka percakapan", labels: ["WA Live Chat"] },
      { target: "wa-send", title: "Kirim balasan", labels: ["Kirim balasan"] },
      {
        target: "wa-unknown-status",
        title: "Periksa status",
        labels: ["Belum terkonfirmasi", "Periksa percakapan"],
      },
    ];

    for (const [index, previewCase] of previewCases.entries()) {
      const html = renderToStaticMarkup(
        <VisualGuideMockup
          visual={{
            page: "whatsapp",
            target: previewCase.target,
            callout: previewCase.title,
          }}
          stepNumber={index + 1}
          stepTitle={previewCase.title}
        />,
      );
      const visibleText = html.replace(/<[^>]*>/g, "");

      expect(html).toContain(`data-help-target="${previewCase.target}"`);
      expect(visibleText).toContain("Pelanggan Contoh");
      expect(visibleText).not.toMatch(/\b(?:\+?62|0)8\d{7,}\b/);
      for (const label of previewCase.labels) {
        expect(visibleText, `${previewCase.target}: ${label}`).toContain(label);
      }
    }
  });
});
