import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  HELP_ROLE_CONTENT,
  resolveHelpStepVisual,
} from "../components/HelpContent";
import {
  VisualGuideMockup,
  isKnownHelpVisualTarget,
} from "../components/VisualGuideMockup";
import HelpDiagramStepper from "../components/HelpDiagramStepper";
import { HELP_VISUAL_PAGE_CONFIG } from "../components/help-visual-registry";
import { AUDITED_HELP_STEP_TARGETS } from "../components/audited-help-step-targets";

describe("visual help guides", () => {
  it("shows receipt versions in the owner comparison guide", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{ page: "history", target: "history-receipt-comparison", callout: "Bandingkan perubahan nota." }}
        stepNumber={2}
        stepTitle="Bandingkan versi"
      />,
    );
    const visibleText = html.replace(/<[^>]*>/g, "");

    for (const label of ["Jejak perubahan", "Yang berubah", "Sebelum", "Sesudah", "Nota asli", "Versi lengkap"]) {
      expect(visibleText).toContain(label);
    }
    expect(html).toContain('data-help-target-active="true"');
    expect(html).toContain("lg:grid-cols-[200px_minmax(0,1fr)]");
  });

  it("shows direct Edit and Harga actions in the POS cart preview", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{ page: "pos", target: "pos-cart", callout: "Gunakan aksi pada kartu." }}
        stepNumber={1}
        stepTitle="Periksa keranjang"
      />,
    );
    const visibleText = html.replace(/<[^>]*>/g, "");

    expect(visibleText).toContain("Edit");
    expect(visibleText).toContain("Harga");
    expect(visibleText).toContain("Satuan dipilih");
    expect(visibleText).toContain("Rim");
    expect(html).not.toContain('title="Edit Cepat"');
  });

  it("shows the linked catalog group and subcategory controls in the POS preview", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{ page: "pos", target: "pos-catalog-filter", callout: "Pilih grup lalu subkategori produk." }}
        stepNumber={2}
        stepTitle="Saring kategori produk"
      />,
    );
    const visibleText = html.replace(/<[^>]*>/g, "");

    expect(visibleText).toContain("Kategori produk");
    expect(visibleText).toContain("Subkategori");
    expect(visibleText).toContain("PERCETAKAN");
    expect(visibleText).toContain("CETAK");
    expect(visibleText).toContain("SPANDUK");
    expect(visibleText).toContain("PLAT");
    expect(visibleText).toContain("PRINT");
    expect(visibleText).toContain("STEMPEL");
    expect(html).toContain('aria-pressed="true"');
    expect(html).not.toContain("<select");
  });

  it("renders the selected visual target as a read-only fake page", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "settings",
          target: "settings-rbac-tab",
          callout: "Klik tab RBAC di panel pengaturan.",
        }}
        stepNumber={2}
        stepTitle="Buka Tab RBAC"
      />,
    );

    expect(html).toContain('data-help-visual-mock="settings"');
    expect(html).toContain('aria-label="Mock halaman Pengaturan"');
    expect(html).toContain('data-help-target-active="true"');
    expect(html).toContain('data-help-callout-number="2"');
    expect(html).toContain("Klik tab RBAC di panel pengaturan.");
  });

  it("resolves a valid visual target for every existing guide step", () => {
    for (const [role, guides] of Object.entries(HELP_ROLE_CONTENT)) {
      for (const guide of guides) {
        guide.steps.forEach((step, index) => {
          const visual = resolveHelpStepVisual({
            role,
            guideId: guide.id,
            guideTitle: guide.title,
            step,
            stepIndex: index,
          });

          expect(visual, `${role}/${guide.id}/${step.title}`).toBeDefined();
          expect(isKnownHelpVisualTarget(visual), `${role}/${guide.id}/${visual.page}.${visual.target}`)
            .toBe(true);
        });
      }
    }
  });

  it("uses modal visual triggers for AI Assistant guide steps", () => {
    const aiGuide = HELP_ROLE_CONTENT.AI_ASSISTANT[0];
    const html = renderToStaticMarkup(
      <HelpDiagramStepper
        guideId={aiGuide.id}
        guideTitle={aiGuide.title}
        role="AI_ASSISTANT"
        steps={aiGuide.steps}
      />,
    );

    expect(html).toContain('data-help-visual-mode="modal"');
    expect(html).toContain('data-help-visual-modal-trigger="true"');
    expect(html).not.toContain('data-help-visual-mock="assistant"');
  });

  it("renders screenshot-like static page templates instead of generic target cards", () => {
    const settingsHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "settings",
          target: "settings-rbac-tab",
          callout: "Klik tab RBAC di panel pengaturan.",
        }}
        stepNumber={2}
        stepTitle="Buka Tab RBAC"
      />,
    );
    const historyHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "history",
          target: "history-action-menu",
          callout: "Klik menu titik tiga pada transaksi target.",
        }}
        stepNumber={3}
        stepTitle="Pilih Aksi"
      />,
    );
    const posHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "pos",
          target: "pos-cart",
          callout: "Periksa item di keranjang sebelum bayar.",
        }}
        stepNumber={3}
        stepTitle="Periksa Keranjang"
      />,
    );

    expect(settingsHtml).toContain("Pengaturan");
    expect(settingsHtml).toContain("RBAC");
    expect(settingsHtml).toContain("Matrix Modul");
    expect(settingsHtml).not.toContain("Data Contoh 1");

    expect(historyHtml).toContain("Riwayat Transaksi");
    expect(historyHtml).toContain("Cari invoice, pelanggan, nama produk, atau sales...");
    expect(historyHtml).toContain("No. Invoice");
    expect(historyHtml).toContain("Pembayaran");
    expect(historyHtml).not.toContain("Total Belanja");
    expect(historyHtml).not.toContain("Data Contoh 1");

    expect(posHtml).toContain("ATK");
    expect(posHtml).toContain("PERCETAKAN");
    expect(posHtml).toContain("Cari produk");
    expect(posHtml).toContain("Keranjang");
    expect(posHtml).not.toContain("Data Contoh 1");
  });

  it("renders the production AppShell navigation with matching active icons", () => {
    const settingsHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "settings",
          target: "settings-rbac-tab",
          callout: "Klik tab RBAC di panel pengaturan.",
        }}
        stepNumber={2}
        stepTitle="Buka Tab RBAC"
      />,
    );
    const historyHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "history",
          target: "history-action-menu",
          callout: "Klik menu titik tiga pada transaksi target.",
        }}
        stepNumber={3}
        stepTitle="Pilih Aksi"
      />,
    );
    const posHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "pos",
          target: "pos-cart",
          callout: "Periksa item di keranjang sebelum bayar.",
        }}
        stepNumber={3}
        stepTitle="Periksa Keranjang"
      />,
    );

    expect(settingsHtml).toContain('data-help-preview-sidebar="true"');
    expect(settingsHtml).toContain('data-help-preview-nav-active="settings"');
    expect(settingsHtml).toContain('data-help-preview-assistant-button="true"');
    expect(settingsHtml).toContain("Kasir");
    expect(settingsHtml).toContain("Riwayat");
    expect(settingsHtml).toContain("Pengaturan");
    expect(settingsHtml).toContain("lucide-settings");
    expect(settingsHtml).toContain("lucide-calculator");

    expect(historyHtml).toContain('data-help-preview-nav-active="history"');
    expect(historyHtml).toContain("lucide-wallet-cards");

    expect(posHtml).toContain('data-help-preview-nav-active="pos"');
    expect(posHtml).toContain("lucide-shopping-cart");
  });

  it("uses responsive shell modes and keeps scrolling inside the page viewport", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "inventory",
          target: "inventory-primary",
          callout: "Buka workspace inventaris.",
        }}
        stepNumber={1}
        stepTitle="Buka Inventaris"
      />,
    );

    expect(html).toContain('data-help-preview-sidebar-mode="collapsed"');
    expect(html).toContain('data-help-responsive-source="device-viewport"');
    expect(html).toContain('data-help-shell-mode="mobile"');
    expect(html).toContain('data-help-page-scroll="both"');
    expect(html).toContain("min-w-0");
    expect(html).toContain("min-h-0");
    expect(html).toContain("overflow-auto");
    expect(html).not.toContain("Toko Teladan");
    expect(html).not.toContain("Read-only");
  });

  it.each([
      {
        page: "settings" as const,
        target: "settings-primary",
        sources: [
          new URL("../../../app/(main)/settings/page.tsx", import.meta.url),
          new URL("../../../components/settings/StoreInfoTab.tsx", import.meta.url),
        ],
        markers: ["Pengaturan", "Info Toko", "Informasi Toko"],
      },
      {
        page: "history" as const,
        target: "history-primary",
        sources: [
          new URL(
            "../../../app/(main)/history/HistoryClientPage.tsx",
            import.meta.url,
          ),
        ],
        markers: ["Riwayat Transaksi", "Daftar seluruh transaksi dan invoice toko", "No. Invoice"],
      },
      {
        page: "pos" as const,
        target: "pos-primary",
        sources: [
          new URL("../../../app/(main)/pos/POSClientPage.tsx", import.meta.url),
          new URL("../../../components/CartSidebar.tsx", import.meta.url),
          new URL("../../product-classification/components/CatalogClassificationFilter.tsx", import.meta.url),
          new URL("../../../../../packages/db/src/catalog-seed.ts", import.meta.url),
        ],
        markers: ["ATK", "PERCETAKAN", "CETAK", "SPANDUK", "aria-pressed", "Satuan dipilih", "Cari produk, SKU, atau barcode...", "Keranjang"],
      },
      {
        page: "products" as const,
        target: "products-primary",
        sources: [
          new URL(
            "../../../app/(main)/products/ProductsClientPage.tsx",
            import.meta.url,
          ),
        ],
        markers: ["INVENTARIS LIVE", "Pusat Produk", "Total Produk", "Aktivitas Grup"],
      },
      {
        page: "inventory" as const,
        target: "inventory-primary",
        sources: [
          new URL("../../inventory-management/components/InventoryWorkspace.tsx", import.meta.url),
        ],
        markers: ["Manajemen Inventaris", "Tugas", "Transaksi", "Riwayat", "Tindak Lanjut Operasional"],
      },
      {
        page: "suppliers" as const,
        target: "suppliers-primary",
        sources: [new URL("../../suppliers/components/SupplierPageShell.tsx", import.meta.url)],
        markers: [
          "Manajemen Supplier",
          "Kelola supplier dan pantau rekap stock in dari pembelian.",
          "Rekap Stock In",
        ],
      },
      {
        page: "customers" as const,
        target: "customers-primary",
        sources: [
          new URL(
            "../../../app/(main)/customers/CustomersClientPage.tsx",
            import.meta.url,
          ),
        ],
        markers: [
          "Customer Workspace",
          "Semua Pelanggan",
          "Cari nama pelanggan, nomor HP, email, atau perusahaan...",
        ],
      },
      {
        page: "finance" as const,
        target: "finance-primary",
        sources: [new URL("../../../app/(main)/keuangan/page.tsx", import.meta.url)],
        markers: ["Net Cash Flow", "Arus Kas Harian", "Pemasukan", "Pengeluaran"],
      },
      {
        page: "shift" as const,
        target: "shift-primary",
        sources: [
          new URL("../../../app/(main)/shift/page.tsx", import.meta.url),
          new URL("../../../components/CloseShiftModal.tsx", import.meta.url),
        ],
        markers: [
          "Riwayat Shift Kasir",
          "Tutup Shift",
          "Total Shift",
          "Total Selisih",
          "Rata-rata Durasi",
          "Waktu Mulai",
          "Waktu Selesai",
          "Modal awal",
          "Kas bersih masuk",
          "Saldo perkiraan",
          "Uang fisik",
          "Selisih",
          "Durasi",
        ],
      },
      {
        page: "production" as const,
        target: "production-primary",
        sources: [new URL("../../../app/(main)/production/page.tsx", import.meta.url)],
        markers: ["Papan Produksi", "Pantau job order dari struk sampai diserahkan.", "Aktivitas Produksi"],
      },
      {
        page: "salespersons" as const,
        target: "salespersons-primary",
        sources: [new URL("../../../app/(main)/salespersons/page.tsx", import.meta.url)],
        markers: ["Manajemen sales", "Tim Sales", "Cari nama sales...", "Top Performer"],
      },
      {
        page: "assistant" as const,
        target: "assistant-primary",
        sources: [
          new URL("../../ai-assistant/components/AssistantWidget.tsx", import.meta.url),
        ],
        markers: ["Pak Teladan", "Asisten", "Tanya AI, share ide, atau minta bantuan..."],
      },
    ])("keeps semantic fidelity contracts in sync for $page", (contract) => {
      const productionSource = contract.sources
        .map((source) => readFileSync(source, "utf8"))
        .join("\n");
      const html = renderToStaticMarkup(
        <VisualGuideMockup
          visual={{
            page: contract.page,
            target: contract.target,
            callout: `Panduan ${contract.page}`,
          }}
          stepNumber={1}
          stepTitle={contract.page}
        />,
      );

      expect(html, `${contract.page}.fidelity`).toContain(
        `data-help-fidelity-page="${contract.page}"`,
      );
      for (const marker of contract.markers) {
        expect(productionSource, `${contract.page}.source.${marker}`).toContain(marker);
        expect(html, `${contract.page}.preview.${marker}`).toContain(marker);
      }
    });

  it("renders each guide target in an explicit page state instead of one composite screen", () => {
    for (const [page, config] of Object.entries(HELP_VISUAL_PAGE_CONFIG)) {
      for (const group of config.groups) {
        for (const target of group.targets) {
          const html = renderToStaticMarkup(
            <VisualGuideMockup
              visual={{
                page: page as keyof typeof HELP_VISUAL_PAGE_CONFIG,
                target: target.key,
                callout: `Panduan ${target.label}`,
              }}
              stepNumber={1}
              stepTitle={target.label}
            />,
          );

          expect(html, `${page}.${target.key}.state`).toContain("data-help-preview-state=");
          expect(html, `${page}.${target.key}.active`).toContain(
            `data-help-target="${target.key}"`,
          );
        }
      }
    }
  }, 60000);

  it.each([
      ["settings", "settings-info-store", "settings-store", "Info Toko"],
      ["settings", "settings-whatsapp-tab", "settings-whatsapp", "Integrasi WhatsApp"],
      ["settings", "settings-rbac-tab", "settings-rbac", "Permission RBAC"],
      ["products", "products-special-price-tab", "products-special-prices", "Harga Khusus"],
      ["products", "products-stock-group-tab", "products-group-activity", "Aktivitas Grup"],
      ["inventory", "inventory-inbound", "inventory-inbound", "Penerimaan Barang"],
      ["inventory", "inventory-stock-log-tab", "inventory-stock-log", "Log Stok"],
      ["inventory", "inventory-matching", "inventory-matching-modal", "Matching Stok Harian"],
      ["suppliers", "suppliers-add", "suppliers-form-open", "Tambah Supplier"],
      ["suppliers", "suppliers-create-request", "suppliers-request-open", "Buat Daftar Belanja"],
      ["suppliers", "suppliers-goods-purchase-create", "suppliers-goods-purchase-create-open", "Buat Pembelian Barang"],
      ["suppliers", "suppliers-goods-purchase-approve", "suppliers-goods-purchase-approve-open", "Belum Ada Aksi"],
      ["customers", "customers-debt-tab", "customers-debt", "Piutang"],
      ["customers", "customers-pay-debt", "customers-payment-open", "Bayar Piutang"],
      ["finance", "finance-expense-form", "finance-expense-form-open", "Form Pengeluaran"],
      ["shift", "shift-opening-cash", "shift-open-modal", "Modal Laci"],
      ["shift", "shift-closing-cash", "shift-close-modal", "Uang Tutup Laci"],
      ["shift", "shift-edit", "shift-edit-modal", "Ubah Shift"],
      ["production", "production-whatsapp", "production-whatsapp-confirm", "WhatsApp"],
      ["salespersons", "salespersons-add", "salespersons-add-modal", "Tambah Sales"],
      ["salespersons", "salespersons-detail", "salespersons-detail-open", "Detail Sales"],
      ["assistant", "assistant-button", "assistant-closed", "Pak Teladan"],
      ["assistant", "assistant-input", "assistant-open", "Tanya AI, share ide, atau minta bantuan..."],
    ] as const)("selects the real state for %s target %s", (page, target, state, marker) => {
      const html = renderToStaticMarkup(
        <VisualGuideMockup
          visual={{ page, target, callout: marker }}
          stepNumber={1}
          stepTitle={marker}
        />,
      );

      expect(html, `${page}.${target}.state`).toContain(
        `data-help-preview-state="${state}"`,
      );
      expect(html, `${page}.${target}.marker`).toContain(marker);
    }, 15000);

  it("activates the financial-report icon for report targets and keeps page headers non-sticky", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "finance",
          target: "finance-export",
          callout: "Buka menu ekspor laporan.",
        }}
        stepNumber={1}
        stepTitle="Ekspor Laporan"
      />,
    );

    expect(html).toContain('data-help-preview-nav-active="financial-report"');
    expect(html).not.toContain('data-help-preview-nav-active="finance"');
    expect(html).not.toContain("sticky top-0");
  });

  it("marks the active target for automatic internal scrolling when a step changes", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "salespersons",
          target: "salespersons-detail",
          callout: "Buka detail sales.",
        }}
        stepNumber={4}
        stepTitle="Detail Sales"
      />,
    );

    expect(html).toContain('data-help-auto-scroll-target="salespersons-detail"');
    expect(html).toContain('data-help-page-scroll="both"');
  });

  it("keeps the app-shell page clipped and aligned with actual page layouts", () => {
    const settingsHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "settings",
          target: "settings-rbac-tab",
          callout: "Klik tab RBAC di panel pengaturan.",
        }}
        stepNumber={2}
        stepTitle="Buka Tab RBAC"
      />,
    );
    const historyHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "history",
          target: "history-filter",
          callout: "Gunakan filter untuk mencari transaksi.",
        }}
        stepNumber={1}
        stepTitle="Filter Riwayat"
      />,
    );
    const posHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "pos",
          target: "pos-products",
          callout: "Cari dan pilih produk.",
        }}
        stepNumber={1}
        stepTitle="Pilih Produk"
      />,
    );

    expect(settingsHtml).toContain('data-help-appshell-overflow-guard="true"');
    expect(settingsHtml).toContain('data-help-page-viewport="clipped"');
    expect(settingsHtml).toContain("max-w-full");

    expect(settingsHtml).toContain('data-help-actual-page="settings"');
    expect(settingsHtml).toContain('data-help-fidelity-page="settings"');
    expect(settingsHtml).toContain('data-help-preview-state="settings-rbac"');
    expect(settingsHtml).toContain("Permission RBAC");
    expect(settingsHtml).toContain('data-help-responsive-page="true"');
    expect(settingsHtml).toContain("text-brand-600");

    expect(historyHtml).toContain('data-help-actual-page="history"');
    expect(historyHtml).toContain("Daftar seluruh transaksi dan invoice toko");
    expect(historyHtml).toContain("Cari invoice, pelanggan, nama produk, atau sales...");
    expect(historyHtml).toContain("Semua Kategori");
    expect(historyHtml).toContain("Filter cepat");
    expect(historyHtml).toContain("Harian");
    expect(historyHtml).toContain("Mingguan");
    expect(historyHtml).toContain("Bulanan");
    expect(historyHtml).toContain("Surat Jalan saja");
    expect(historyHtml).toContain('data-help-fidelity-page="history"');
    expect(historyHtml).toContain('data-help-responsive-page="true"');
    expect(historyHtml).toContain("Tanggal");
    expect(historyHtml).toContain("Sales");
    expect(historyHtml).toContain("Item");
    expect(historyHtml).toContain("lucide-search");
    expect(historyHtml).toContain("lucide-calendar-days");
    expect(historyHtml).toContain("lucide-truck");
    expect(historyHtml).not.toContain("Read-only");

    expect(posHtml).toContain('data-help-actual-page="pos"');
    expect(posHtml).toContain('data-help-fidelity-page="pos"');
    expect(posHtml).toContain("ATK");
    expect(posHtml).toContain("PERCETAKAN");
    expect(posHtml).toContain("Cari produk, SKU, atau barcode...");
    expect(posHtml).toContain("Stok tersedia");
    expect(posHtml).toContain("w-[340px]");
    expect(posHtml).toContain("lucide-search");
    expect(posHtml).toContain("lucide-check");
    expect(posHtml).toContain("lucide-shopping-cart");
    expect(posHtml).not.toContain("Pilih produk, cek keranjang");
    expect(posHtml).not.toContain("Read-only");
  });

  it("renders an inline overlay on the active guide target without a separate focus panel", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "settings",
          target: "settings-rbac-tab",
          callout: "Klik tab RBAC di panel pengaturan.",
        }}
        stepNumber={2}
        stepTitle="Buka Tab RBAC"
      />,
    );

    expect(html).not.toContain("data-help-focus-panel");
    expect(html).not.toContain("data-help-focus-target");
    expect(html).toContain('data-help-overlay-target="settings-rbac-tab"');
    expect(html).toContain('data-help-callout-number="2"');
    expect(html).toContain("Tab RBAC");
    expect(html).toContain("Klik tab RBAC di panel pengaturan.");
  });

  it("adds smooth motion hooks to the page preview and active target callout", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "settings",
          target: "settings-rbac-tab",
          callout: "Klik tab RBAC di panel pengaturan.",
        }}
        stepNumber={2}
        stepTitle="Buka Tab RBAC"
      />,
    );

    expect(html).toContain('data-help-animation="page-preview"');
    expect(html).toContain('data-help-animation="active-target"');
    expect(html).toContain('data-help-overlay-animation="target-callout"');
    expect(html).toContain("transition-all");
    expect(html).toContain("duration-500");
    expect(html).toContain("motion-safe:animate-pulse");
  });

  it("renders every registered visual target in its resolved page state", () => {
    for (const [page, config] of Object.entries(HELP_VISUAL_PAGE_CONFIG)) {
      for (const group of config.groups) {
        for (const target of group.targets) {
          const html = renderToStaticMarkup(
            <VisualGuideMockup
              visual={{
                page: page as keyof typeof HELP_VISUAL_PAGE_CONFIG,
                target: target.key,
                callout: `Panduan ${target.label}`,
              }}
              stepNumber={1}
              stepTitle={target.label}
            />,
          );
          expect(html, `${page}.${target.key}`).toContain(`data-help-target="${target.key}"`);
        }
      }
    }
  }, 60000);

  it("renders an inline overlay for every registered visual target", () => {
    for (const [page, config] of Object.entries(HELP_VISUAL_PAGE_CONFIG)) {
      for (const group of config.groups) {
        for (const target of group.targets) {
          const html = renderToStaticMarkup(
            <VisualGuideMockup
              visual={{
                page: page as keyof typeof HELP_VISUAL_PAGE_CONFIG,
                target: target.key,
                callout: `Panduan ${target.label}`,
              }}
              stepNumber={1}
              stepTitle={target.label}
            />,
          );

          expect(html, `${page}.${target.key}`).toContain(`data-help-overlay-target="${target.key}"`);
        }
      }
    }
  }, 60000);

  it("renders exactly one active highlight for every resolved target state", () => {
    for (const [page, config] of Object.entries(HELP_VISUAL_PAGE_CONFIG)) {
      for (const group of config.groups) {
        for (const target of group.targets) {
          const html = renderToStaticMarkup(
            <VisualGuideMockup
              visual={{
                page: page as keyof typeof HELP_VISUAL_PAGE_CONFIG,
                target: target.key,
                callout: `Panduan ${target.label}`,
              }}
              stepNumber={1}
              stepTitle={target.label}
            />,
          );

          const activeTargets = html.match(/data-help-target-active="true"/g) ?? [];
          expect(activeTargets, `${page}.${target.key}`).toHaveLength(1);
        }
      }
    }
  }, 60000);

  it("adds glow effects to every active right-side visual step target", () => {
    for (const [page, config] of Object.entries(HELP_VISUAL_PAGE_CONFIG)) {
      for (const group of config.groups) {
        for (const target of group.targets) {
          const html = renderToStaticMarkup(
            <VisualGuideMockup
              visual={{
                page: page as keyof typeof HELP_VISUAL_PAGE_CONFIG,
                target: target.key,
                callout: `Panduan ${target.label}`,
              }}
              stepNumber={1}
              stepTitle={target.label}
            />,
          );

          expect(html, `${page}.${target.key}`).toContain('data-help-glow="step-target"');
          expect(html, `${page}.${target.key}`).toContain('data-help-overlay-glow="step-callout"');
          expect(html, `${page}.${target.key}`).toContain('data-help-callout-glow="step-number"');
          expect(html, `${page}.${target.key}`).toContain('data-help-glow-animation="pulse"');
          expect(html, `${page}.${target.key}`).toContain('data-help-overlay-glow-animation="pulse"');
          expect(html, `${page}.${target.key}`).toContain('data-help-callout-glow-animation="pulse"');
          expect(html, `${page}.${target.key}`).toContain("help-step-glow-animated");
          expect(html, `${page}.${target.key}`).toContain("help-step-callout-glow-animated");
        }
      }
    }
  }, 60000);

  it("defines reduced-motion-safe CSS for animated help glow", () => {
    const css = readFileSync(new URL("../../../app/globals.css", import.meta.url), "utf8");

    expect(css).toContain("@keyframes help-step-glow");
    expect(css).toContain("@keyframes help-step-callout-glow");
    expect(css).toContain(".help-step-glow-animated");
    expect(css).toContain(".help-step-callout-glow-animated");
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.help-step-glow-animated[\s\S]*\.help-step-callout-glow-animated[\s\S]*animation: none/,
    );
  });

  it("shows the updated shift balance panel and close reconciliation in their preview states", () => {
    const overviewHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{ page: "shift", target: "shift-primary", callout: "Panduan shift kasir." }}
        stepNumber={1}
        stepTitle="Ringkasan shift"
      />,
    );

    for (const marker of [
      "Riwayat Shift Kasir",
      "Saldo perkiraan",
      "Modal awal",
      "Kas bersih masuk",
      "Tutup Shift",
      "Total Shift",
      "Total Selisih",
      "Rata-rata Durasi",
      "Waktu Mulai",
      "Waktu Selesai",
      "Uang fisik",
      "Selisih",
      "6j 24m",
    ]) {
      expect(overviewHtml, `shift overview preview: ${marker}`).toContain(marker);
    }
    expect(overviewHtml).toContain("bg-surface-900");
    expect(overviewHtml).toContain("border-brand-400");
    expect(overviewHtml).toContain("sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]");
    expect(overviewHtml).toContain("border-surface-200 bg-surface-100");
    expect(overviewHtml).toContain("text-surface-800");
    expect(overviewHtml).toContain("hidden overflow-x-auto md:block");
    expect(overviewHtml).toContain("space-y-3 p-4 md:hidden");

    const closeModalHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{ page: "shift", target: "shift-closing-cash", callout: "Panduan tutup shift." }}
        stepNumber={1}
        stepTitle="Tutup shift"
      />,
    );

    for (const marker of [
      "Tutup Shift Kasir",
      "Saldo perkiraan",
      "Uang fisik di laci",
      "Selisih",
    ]) {
      expect(closeModalHtml, `shift close preview: ${marker}`).toContain(marker);
    }

    const editModalHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{ page: "shift", target: "shift-edit", callout: "Panduan ubah shift." }}
        stepNumber={1}
        stepTitle="Ubah shift"
      />,
    );
    expect(editModalHtml.match(/id="help-callout-shift-edit"/g) ?? []).toHaveLength(1);
  });

  it("renders representative full-page states for active guide targets", () => {
    const settingsHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "settings",
          target: "settings-rbac-tab",
          callout: "Klik tab RBAC di panel pengaturan.",
        }}
        stepNumber={2}
        stepTitle="Buka Tab RBAC"
      />,
    );
    const historyHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "history",
          target: "history-action-menu",
          callout: "Klik menu titik tiga pada transaksi target.",
        }}
        stepNumber={3}
        stepTitle="Pilih Aksi"
      />,
    );
    const posHtml = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "pos",
          target: "pos-payment-modal",
          callout: "Konfirmasi pembayaran di modal.",
        }}
        stepNumber={4}
        stepTitle="Konfirmasi Pembayaran"
      />,
    );

    expect(settingsHtml).toContain('data-help-step-state="settings-rbac-active"');
    expect(settingsHtml).toContain("RBAC");

    expect(historyHtml).toContain('data-help-step-state="history-action-menu-open"');
    expect(historyHtml).toContain("Menu Aksi Transaksi");
    expect(historyHtml).toContain("Ubah Tanggal Invoice");

    expect(posHtml).toContain('data-help-step-state="pos-payment-modal-open"');
    expect(posHtml).toContain("Modal Pembayaran");
    expect(posHtml).toContain("Metode Bayar");
  });

  it("publishes an explicit audited visual contract for every help step", () => {
    for (const [role, guides] of Object.entries(HELP_ROLE_CONTENT)) {
      for (const guide of guides) {
        guide.steps.forEach((step, index) => {
          expect(step.visual, `${role}/${guide.id}/${index + 1}/${step.title}`).toBeDefined();
          expect(
            isKnownHelpVisualTarget(step.visual!),
            `${role}/${guide.id}/${index + 1}/${step.title}`,
          ).toBe(true);
        });
      }
    }
  });

  it("requires an audited catalog entry for every role guide and step", () => {
    for (const guides of Object.values(HELP_ROLE_CONTENT)) {
      for (const guide of guides) {
        expect(AUDITED_HELP_STEP_TARGETS[guide.id], guide.id).toBeDefined();
        expect(AUDITED_HELP_STEP_TARGETS[guide.id], guide.id).toHaveLength(guide.steps.length);
      }
    }
  });

  it("uses audited targets for workflows that keyword inference previously mapped incorrectly", () => {
    const expected: Record<string, string[]> = {
      "owner-rbac": [
        "settings.settings-sidebar",
        "settings.settings-rbac-tab",
        "settings.settings-rbac-summary",
        "settings.settings-rbac-matrix",
        "settings.settings-permission-checkbox",
        "settings.settings-review-save",
      ],
      "owner-reports": [
        "finance.finance-primary",
        "finance.finance-date-filter",
        "finance.finance-summary",
        "finance.finance-export",
      ],
      "owner-performance": [
        "salespersons.salespersons-primary",
        "salespersons.salespersons-summary",
        "salespersons.salespersons-detail",
      ],
      "owner-approval-stock": [
        "inventory.inventory-primary",
        "inventory.inventory-stock-log-tab",
        "inventory.inventory-approval-actions",
        "inventory.inventory-approval-actions",
      ],
      "cashier-shift": [
        "shift.shift-primary",
        "shift.shift-open",
        "shift.shift-close",
      ],
      "cashier-pos": [
        "pos.pos-primary",
        "pos.pos-catalog-filter",
        "pos.pos-cart",
        "pos.pos-payment-modal",
      ],
      "inventory-production": [
        "production.production-primary",
        "production.production-status-column",
        "production.production-whatsapp",
        "production.production-kanban",
      ],
    };

    const guides = Object.values(HELP_ROLE_CONTENT).flat();
    for (const [guideId, mappings] of Object.entries(expected)) {
      const guide = guides.find((candidate) => candidate.id === guideId);
      expect(guide, guideId).toBeDefined();
      expect(guide!.steps.map((step) => `${step.visual!.page}.${step.visual!.target}`)).toEqual(mappings);
    }
  });

  it("shares the production AppShell navigation contract instead of duplicating preview navigation", () => {
    const sidebarSource = readFileSync(
      new URL("../../../components/Sidebar.tsx", import.meta.url),
      "utf8",
    );
    const previewShellSource = readFileSync(
      new URL("../components/app-shell-preview/AppShellPreview.tsx", import.meta.url),
      "utf8",
    );

    expect(sidebarSource).toContain("APP_SHELL_NAV_GROUPS");
    expect(previewShellSource).toContain("APP_SHELL_NAV_GROUPS");
    expect(previewShellSource).not.toContain("const NAV_ITEMS");
  });

  it("renders responsive production shell modes based on the device viewport", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "inventory",
          target: "inventory-primary",
          callout: "Buka workspace inventaris di aplikasi.",
        }}
        stepNumber={1}
        stepTitle="Buka Inventaris"
      />,
    );

    expect(html).toContain('data-help-responsive-source="device-viewport"');
    expect(html).toContain('data-help-shell-mode="desktop"');
    expect(html).toContain('data-help-shell-mode="mobile"');
    expect(html).toContain('data-help-preview-navigation-contract="production"');
    expect(html).not.toContain('data-help-preview-canvas="1366x768"');
  });

  it("renders a semantic spotlight, arrow, and concise in-app callout for the active step", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "history",
          target: "history-action-menu",
          callout: "Pilih ikon tiga titik pada transaksi INV-202607-0042.",
        }}
        stepNumber={2}
        stepTitle="Buka Menu Tindakan"
      />,
    );

    expect(html).toContain('data-help-overlay-spotlight="history-action-menu"');
    expect(html).toContain('data-help-overlay-arrow="history-action-menu"');
    expect(html).toContain('aria-describedby="help-callout-history-action-menu"');
    expect(html).toContain('id="help-callout-history-action-menu"');
    expect(html).toContain("Di aplikasi:");
  });

  it("shows an actionable unavailable state for an explicit target that no longer exists", () => {
    const html = renderToStaticMarkup(
      <VisualGuideMockup
        visual={{
          page: "history",
          target: "history-obsolete-action",
          callout: "Pilih aksi lama.",
        }}
        stepNumber={3}
        stepTitle="Aksi Lama"
      />,
    );

    expect(html).toContain('data-help-guide-unavailable="true"');
    expect(html).toContain("Panduan ini sedang disesuaikan dengan tampilan terbaru");
    expect(html).toContain("Aksi Lama");
    expect(html).not.toContain('data-help-target-active="true"');
  });
});
