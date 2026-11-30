import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KpiCard } from "../KpiCard";

describe("financial KPI card details action", () => {
  it("links each KPI card to its matching numeric breakdown", () => {
    const html = renderToStaticMarkup(
      <KpiCard
        label="Omzet"
        value="Rp340.004.314"
        icon={<span aria-hidden="true">Rp</span>}
        detailKey="revenue"
        onShowDetails={() => undefined}
      />,
    );

    expect(html).toContain('aria-label="Lihat rincian angka Omzet"');
    expect(html).toContain('aria-controls="financial-report-detail-revenue"');
    expect(html).toContain("Lihat rincian angka");
  });
});
