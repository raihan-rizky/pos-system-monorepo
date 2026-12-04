import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import { FAQ_WORKFLOWS } from "../workflow-catalog";

describe("FAQ workflow catalog", () => {
  it("guides scoped invoice activity from the matching FAQ", () => {
    const activity = FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 61);
    expect(activity).toMatchObject({
      id: "faq-q61-transaction-activity",
      route: "/history?tab=aktivitas",
      requiredPages: ["/history"],
      requiredCapabilities: [{ resource: "transaction.activity", action: "read" }],
    });
    expect(activity?.steps).toHaveLength(3);
    expect(activity?.steps[2].title).toBe("Buka Timeline invoice");
    const faq = readFileSync(new URL("../../docs/help/faq.md", import.meta.url), "utf8");
    expect(faq).toContain("### Q61: Bagaimana cara melihat aktivitas transaksi dan timeline invoice?");
  });

  it("guides operators through confirmed and uncertain WhatsApp replies", () => {
    const reply = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 58);
    expect(reply).toMatchObject({
      faqNumber: 58,
      route: "/wa",
      requiredCapabilities: [
        { resource: "whatsapp", action: "read" },
        { resource: "whatsapp", action: "create" },
      ],
    });
    expect(reply?.steps.map((step) => step.description).join(" ")).toContain("Periksa percakapan");
    const faq = readFileSync(new URL("../../docs/help/faq.md", import.meta.url), "utf8");
    expect(faq).toContain("### Q58: Bagaimana cara memeriksa status balasan WhatsApp?");
  });

  it("guides owners to reset only price history without deleting the product catalog", () => {
    const reset = FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 46);
    expect(reset).toMatchObject({ route: "/settings", allowedRoles: ["OWNER"] });
    const text = JSON.stringify(reset);
    for (const phrase of ["Riwayat Harga", "Hapus Semua Pilihan", "RESET DATABASE", "harga saat ini", "Lihat Dampak Reset"]) expect(text).toContain(phrase);
    expect(text).toContain("pilih juga Penjualan & Keuangan > Nota Percetakan");
    expect(text).toContain("Memilih Nota Percetakan saja mempertahankan transaksi");
    expect(text).toContain("giro atau belanja terdahulu");
    expect(text).toContain("giro yang belum memiliki catatan hutang");
    expect(text).toContain("catatan hutang yang dilindungi");
    const faq = readFileSync(new URL("../../docs/help/faq.md", import.meta.url), "utf8");
    expect(faq).toContain("giro atau belanja terdahulu");
    expect(faq).toContain("giro yang belum memiliki catatan hutang");
    expect(faq).toContain("Nota Percetakan");
  });
  it("mempertahankan urutan nomor FAQ saat panduan perubahan nota ditambahkan", () => {
    expect(FAQ_WORKFLOWS.map(workflow => workflow.faqNumber)).toEqual(
      Array.from({ length: 61 }, (_, index) => index + 1),
    );
  });

  it("menautkan panduan koreksi daftar belanja ke FAQ dan izin koreksi", () => {
    const correction = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 53);
    expect(correction).toMatchObject({
      route: "/suppliers",
      requiredCapabilities: [{ resource: "supplier.shopping_request.correct_processed", action: "update" }],
    });
    const faq = readFileSync(new URL("../../docs/help/faq.md", import.meta.url), "utf8");
    expect(faq).toContain("### Q53: Bagaimana cara mengoreksi daftar belanja yang sudah diproses?");
    expect(faq).toContain("Kelebihan pembayaran");
  });

  it("guides manual receivables separately from invoice payments", () => {
    const manual = FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 41);
    expect(manual).toMatchObject({
      route: "/customers",
      requiredCapabilities: [
        { resource: "customer", action: "read" },
        { resource: "customer.receivable", action: "read" },
        { resource: "customer.receivable", action: "create" },
      ],
    });
    const text = JSON.stringify(manual);
    for (const phrase of ["Piutang manual", "Tambah Piutang", "WIB", "jatuh tempo", "tanpa membuat transaksi", "stok"]) expect(text).toContain(phrase);
    const payment = JSON.stringify(FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 15));
    expect(payment).toContain("satu metode");
    expect(payment).toContain("Riwayat pembayaran");
    expect(payment).toContain("beberapa metode");
    expect(payment).toContain("Semua piutang");
    expect(payment).not.toContain("filter Lunas atau Semua");
    expect(text).toContain("tidak dapat dihapus");
    expect(text).toContain("termasuk yang sudah lunas");
    const faq = readFileSync(new URL("../../docs/help/faq.md", import.meta.url), "utf8");
    expect(faq).toContain("### Q41: Bagaimana cara mencatat piutang manual pelanggan?");
  });
  it("directs catalog sales to ATK and printing orders to the receipt workflow", () => {
    const pos = FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 6)!;
    const instructions = pos.steps.map(step => `${step.title} ${step.description}`).join(" ");
    expect(instructions).toContain("tab ATK");
    expect(instructions).toContain("Percetakan");
    expect(instructions).toContain("Membuat Nota Percetakan");
    expect(instructions).not.toContain("Cari produk atau layanan");
  });

  it("keeps processed printing receipts immutable in approval and invoice-date guides", () => {
    const approval = FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 7)!;
    const invoiceDate = FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 10)!;
    expect(JSON.stringify(approval.steps)).toContain("Nota Percetakan disetujui sesuai isi tersimpan");
    expect(JSON.stringify(invoiceDate.steps)).toContain("Nota Percetakan yang sudah diproses");
  });

  it("explains custom draft numbers and prefilled WIB inputs in the POS workflow", () => {
    const pos = FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 6)!;
    const text = JSON.stringify(pos.steps);
    expect(text).toContain("No. Faktur");
    expect(text).toContain("Gunakan otomatis");
    expect(text).toContain("langsung terisi");
    expect(text).toContain("modal Cetak Nota Penawaran");
    expect(text).toContain("disimpan ke transaksi sebelum dicetak");
  });
  it("guides stock-group creation and direct updates separately from inventory approval", () => {
    const group = FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 5)!;
    const instructions = group.steps.map(step => `${step.title} ${step.description}`).join(" ");
    expect(group.requiredCapabilities).toEqual(expect.arrayContaining([
      { resource: "product", action: "update" },
      { resource: "inventory", action: "update" },
    ]));
    for (const label of ["Buat atau gabungkan grup stok", "Tujuan grup", "Satuan dan stok", "Tinjau dan simpan", "Tetapkan stok akhir", "langsung", "persetujuan", "HPP belum diisi", "Tambah satuan", "Riwayat"]) {
      expect(instructions).toContain(label);
    }
    expect(instructions).toContain("tidak dijumlahkan");
    expect(instructions).toContain("satuan acuan grup tujuan tetap");
    expect(instructions).not.toContain("menu import");
  });
  it("guides inventory work directly to tasks and check-out without check-in", () => {
    const daySession = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 28);
    expect(daySession?.id).toBe("faq-q28-inventory-day-session");
    expect(daySession?.title).toBe("Bagaimana cara melakukan Check Out bagi staf gudang?");
    expect(JSON.stringify(daySession?.steps)).toContain("Tugas");
    expect(JSON.stringify(daySession?.steps)).toContain("alasan pengecualian");
    expect(JSON.stringify(daySession?.steps)).toContain("Riwayat Tugas Harian");
    for (const workflow of FAQ_WORKFLOWS.filter((entry) => entry.route === "/inventory")) {
      expect(JSON.stringify(workflow.steps)).not.toMatch(/check\s*in|morning check/i);
    }
  });

  it("guides one approval from Daftar Belanja and keeps the old purchase route within it", () => {
    const shopping = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 19);
    const purchase = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 38);
    expect(JSON.stringify(shopping)).toContain("Setujui dan Catat Pembelian");
    expect(JSON.stringify(shopping)).toContain("12 pcs menjadi 12 dus");
    expect(JSON.stringify(shopping)).toContain("supplier.goods_purchase.approve:update");
    expect(purchase?.route).toBe("/suppliers?tab=shopping-requests");
  });

  it("places shopping approval before payment at receipt", () => {
    const titles = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 19)?.steps.map((step) => step.title) ?? [];
    expect(titles.indexOf("Setujui sekaligus")).toBeGreaterThanOrEqual(0);
    expect(titles.indexOf("Pilih pembayaran saat menerima")).toBeGreaterThan(titles.indexOf("Setujui sekaligus"));
  });
  it("keeps Surat Jalan creation aligned with transaction-owned stock", () => {
    const deliveryOrder = FAQ_WORKFLOWS.find(
      (workflow) => workflow.faqNumber === 8,
    );
    const serialized = JSON.stringify(deliveryOrder);

    expect(serialized).toContain(
      "Approval Surat Jalan hanya mengonfirmasi dokumen dan tidak mengurangi stok transaksi baru",
    );
    expect(serialized).toContain("surat_jalan.auto_approve");
  });

  it("defines one serializable guided workflow for each numbered FAQ", () => {
    expect(FAQ_WORKFLOWS).toHaveLength(61);
    expect(FAQ_WORKFLOWS.map((workflow) => workflow.faqNumber).sort((a, b) => a - b))
      .toEqual(Array.from({ length: 61 }, (_, index) => index + 1));

    for (const workflow of FAQ_WORKFLOWS) {
      expect(workflow.id).toMatch(/^faq-q\d{2}-[a-z0-9-]+$/);
      expect(workflow.title).toMatch(/[A-Za-zÀ-ž]/);
      expect(workflow.aliases.length).toBeGreaterThanOrEqual(2);
      expect(workflow.requiredPages.length + workflow.requiredCapabilities.length)
        .toBeGreaterThan(0);
      expect(workflow.route).toMatch(/^\//);
      expect(workflow.actionLabel).toMatch(/^Buka /);
      expect(workflow.sourceRef).toMatch(/^docs\/help\/faq\.md#q\d+/);
      expect(workflow.iconKey).toMatch(/^[a-z-]+$/);
      expect(workflow.steps.length).toBeGreaterThanOrEqual(2);

      for (const step of workflow.steps) {
        expect(step.id).toMatch(new RegExp(`^${workflow.id}-step-\\d+$`));
        expect(step.title).not.toContain("TODO");
        expect(step.description).not.toContain("TODO");
        expect(step.route).toBe(workflow.route);
        expect(step.actionLabel).toBe(workflow.actionLabel);
        expect(step.iconKey).toBe(workflow.iconKey);
      }

      expect(() => JSON.stringify(workflow)).not.toThrow();
    }
  });

  it("keeps inbound receipt guidance aligned with goods purchases, per-item approval, and granular RBAC", () => {
    const inbound = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 18);

    expect(inbound).toBeDefined();
    const serializedInbound = JSON.stringify(inbound);
    expect(serializedInbound).toContain("Ajukan ke Owner");
    expect(serializedInbound).toContain("Pilih Pembelian Barang");
    expect(serializedInbound).toContain("BARANG DITERIMA SEBAGIAN");
    expect(serializedInbound).toContain("Sesuai atau Tidak Sesuai");
    expect(serializedInbound).toContain("Barang Sudah Diterima?");
    expect(serializedInbound).toContain("Lihat Riwayat Penerimaan Barang");
    expect(serializedInbound).toContain("inventory.inbound_receipt.approve");
    expect(serializedInbound).toContain("inventory.inbound_receipt.reject");
    expect(serializedInbound).toContain("inventory.inbound_receipt.edit");
    expect(serializedInbound).not.toContain("inventory.inbound_receipt.revise");
    expect(serializedInbound).not.toContain("Perlu Revisi");
    expect(JSON.stringify(inbound)).not.toContain("admin dengan izin `inventory.approve`");
  });

  it("documents required inbound prices and the optional mismatch exception in the FAQ source", () => {
    const faq = readFileSync(new URL("../../docs/help/faq.md", import.meta.url), "utf8");
    const inbound = faq.split("### Q18:")[1]?.split("### Q19:")[0];
    expect(inbound).toBeDefined();
    for (const label of ["HPP Unit", "Harga Jual", "Harga Jual Agen", "Harga Jual Dinas"]) {
      expect(inbound).toContain(label);
    }
    expect(inbound).toContain("harga bersifat opsional");
    expect(inbound).toContain("memperbarui HPP dan harga jual produk");
    expect(inbound).toContain("HPP satuan acuan");
  });

  it("documents the custom invoice date guide in the workflow catalog and FAQ source", () => {
    const customInvoiceDateWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 10);
    const faqSource = readFileSync(new URL("../../docs/help/faq.md", import.meta.url), "utf8");

    expect(customInvoiceDateWorkflow).toMatchObject({
      id: "faq-q10-custom-invoice-date",
      route: "/history",
      actionLabel: "Buka Riwayat",
      sourceRef: "docs/help/faq.md#q10-bagaimana-cara-mengubah-tanggal-invoice-transaksi",
      allowedRoles: ["OWNER", "ADMIN"],
    });
    expect(JSON.stringify(customInvoiceDateWorkflow)).toContain("Tanggal Invoice");
    expect(JSON.stringify(customInvoiceDateWorkflow)).toContain("alasan perubahan");
    expect(JSON.stringify(customInvoiceDateWorkflow)).toContain("cetak ulang");
    expect(faqSource).toContain("### Q10: Bagaimana cara mengubah tanggal invoice transaksi?");
    expect(faqSource).toContain("**Ubah Tanggal Invoice**");
    expect(faqSource).toContain("cetak ulang invoice final");
  });

  it("keeps inventory daily workflow aligned with Log OUT verification RBAC and correction flow", () => {
    const inventoryWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 31);

    expect(inventoryWorkflow).toBeDefined();
    const serializedWorkflow = JSON.stringify(inventoryWorkflow);
    expect(serializedWorkflow).toContain("Log OUT Belum Diverifikasi");
    expect(serializedWorkflow).toContain("Setujui");
    expect(serializedWorkflow).toContain("Perlu Koreksi");
    expect(serializedWorkflow).toContain("tombol Koreksi");
    expect(serializedWorkflow).toContain("inventory.out_log.verify");
  });

  it("documents product-first Update Stok single and massal paths with duplicate safeguards", () => {
    const massStockWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 35);

    expect(massStockWorkflow).toBeDefined();
    const serializedWorkflow = JSON.stringify(massStockWorkflow);
    expect(serializedWorkflow).toContain("Update Stok");
    expect(serializedWorkflow).toContain("Satu Produk (Single)");
    expect(serializedWorkflow).toContain("Banyak Produk (Massal)");
    expect(serializedWorkflow).toContain("Update Stok Massal");
    expect(serializedWorkflow).not.toContain("Buka Update Stok Massal");
    expect(serializedWorkflow).not.toContain("buka tab Transaksi");
    expect(serializedWorkflow).toContain("Stok Bersama");
    expect(serializedWorkflow).toContain("Stok Produk Ini");
    expect(serializedWorkflow).toContain("Thumbnail/foto produk");
    expect(serializedWorkflow).toContain("foto produk/varian");
    expect(serializedWorkflow).toContain("Pilih satu produk saja per grup stok");
    expect(serializedWorkflow).toContain("approval");
  });

  it("documents customer recap export by type and AI summary", () => {
    const customerExportWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 36);

    expect(customerExportWorkflow).toMatchObject({
      id: "faq-q36-export-customer-recap",
      route: "/customers",
      actionLabel: "Buka Pelanggan",
    });
    const serializedWorkflow = JSON.stringify(customerExportWorkflow);
    expect(serializedWorkflow).toContain("Agen");
    expect(serializedWorkflow).toContain("Pemerintah");
    expect(serializedWorkflow).toContain("Top 10 Produk");
    expect(serializedWorkflow).toContain("Analisis AI");
  });

  it("documents the persistent notification center and Pak Teladan alert flow", () => {
    const notifications = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 37);

    expect(notifications).toMatchObject({
      id: "faq-q37-notification-center",
      route: "/dashboard",
      actionLabel: "Buka Dashboard",
    });
    const serialized = JSON.stringify(notifications);
    expect(serialized).toContain("badge merah");
    expect(serialized).toContain("Tandai semua dibaca");
    expect(serialized).toContain("Pak Teladan");
    expect(serialized).toContain("Pembelian Barang");
  });

  it("documents AI-driven defaults, full financial analysis, and modal shortcuts", () => {
    const productWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 1);
    const financialWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 21);
    const customerWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 36);

    expect(JSON.stringify(productWorkflow)).toContain("Pak Tel");
    expect(JSON.stringify(productWorkflow)).toContain("modal Tambah Produk");
    expect(JSON.stringify(financialWorkflow)).toContain("30 hari terakhir");
    expect(JSON.stringify(financialWorkflow)).toContain("PDF");
    expect(JSON.stringify(financialWorkflow)).toContain("seluruh metrik");
    expect(JSON.stringify(financialWorkflow)).toContain("Download ulang");
    expect(JSON.stringify(financialWorkflow)).toContain("saran");
    expect(JSON.stringify(customerWorkflow)).toContain("30 hari terakhir");
    expect(JSON.stringify(customerWorkflow)).toContain("PDF");
    expect(JSON.stringify(customerWorkflow)).toContain("Download ulang");
    expect(JSON.stringify(customerWorkflow)).toContain("saran");
  });

  it("explains optional units, both conversion directions, and stock entered once", () => {
    const productWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 1);
    const text = JSON.stringify(productWorkflow);
    expect(text).toContain("Tambah unit lain (opsional)");
    expect(text).toContain("lebih besar atau lebih kecil");
    expect(text).toContain("Unit kecil");
    expect(text).toContain("Unit besar");
    expect(text).toContain("stok awal sekali");
    expect(text).toContain("otomatis dikelompokkan");
  });

  it("documents proof compression and delegated deletion", () => {
    const proof = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 11);
    const serialized = JSON.stringify(proof);
    expect(serialized).toContain("dikompresi");
    expect(serialized).toContain("Hapus foto");
    expect(serialized).toContain("proof_upload:delete");
    expect(serialized).toContain("Putar kiri");
    expect(serialized).toContain("Unggah foto");
  });

  it("keeps proof guidance R2-first with prnt.sc limited to upload failure fallback", () => {
    const uploadWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 11);
    const expenseWorkflow = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 20);
    const faqSource = readFileSync(new URL("../../docs/help/faq.md", import.meta.url), "utf8");

    for (const workflow of [uploadWorkflow, expenseWorkflow]) {
      const serialized = JSON.stringify(workflow);
      expect(serialized).toContain("Pilih gambar bukti");
      expect(serialized).toContain("R2");
      expect(serialized).toContain("prnt.sc");
      expect(serialized).toContain("gagal");
    }
    expect(faqSource).toContain("penyimpanan R2 gagal");
  });

  it("documents automatic goods-purchase expenses and the report breakdown", () => {
    const shopping = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 19);
    const expense = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 20);
    const report = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 21);
    const purchase = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 38);

    expect(JSON.stringify(shopping)).toContain("Harga Beli aktual");
    expect(JSON.stringify(shopping)).toContain("satu Pengeluaran kategori Bahan");
    expect(JSON.stringify(expense)).toContain("Badge Pembelian Barang");
    expect(JSON.stringify(expense)).toContain("memilih tindakan pembelian atau pembayaran sesuai izin");
    expect(JSON.stringify(report)).toContain("Lihat rincian angka");
    expect(JSON.stringify(report)).toContain("kategori dan tanggal pencatatan Keuangan");
    expect(JSON.stringify(report)).toContain("giro mengikuti tanggal jatuh tempo");
    expect(JSON.stringify(purchase)).toContain("Pengeluaran kategori Bahan");
  });

  it("documents the complete goods-purchase submission and individual approval flow", () => {
    const purchase = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 38);

    expect(purchase).toMatchObject({
      id: "faq-q38-goods-purchase",
      route: "/suppliers?tab=shopping-requests",
      actionLabel: "Buka Daftar Belanja",
    });
    const serialized = JSON.stringify(purchase);
    expect(serialized).toContain("Daftar Belanja yang sudah disetujui");
    expect(serialized).toContain("harga pembelian memakai referensi modal produk");
    expect(serialized).toContain("Harga modal aktual supplier dapat dicatat saat Penerimaan Barang");
    expect(serialized).toContain("update HPP");
    expect(serialized).toContain("modal pada penerimaan dicatat terpisah");
    expect(serialized).toContain("PENDING");
    expect(serialized).toContain("Belum Ada Aksi");
    expect(serialized).toContain("unit besar");
    expect(serialized).toContain("supplier.goods_purchase.approve");
    expect(serialized).toContain("supplier.goods_purchase.reject");
    expect(serialized).toContain("tidak mengubah stok");
  });

  it("documents unit prices, optional mismatch pricing, and purchase approval", () => {
    const receipt = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 18);
    const serialized = JSON.stringify(receipt);

    expect(serialized).toContain("Gudang atau Owner");
    expect(serialized).toContain("disetujui Owner/Admin");
    expect(serialized).toContain("HPP Unit");
    expect(serialized).toContain("Harga Jual Agen");
    expect(serialized).toContain("Harga Jual Dinas");
    expect(serialized).toContain("harga bersifat opsional");
    expect(serialized).toContain("Harga disimpan sebagai snapshot");
    expect(serialized).toContain("stok dan harga satuan pada barang Sesuai diperbarui bersama");
  });

  it("documents editable units and one final approval", () => {
    const shopping = FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 19);
    const serialized = JSON.stringify(shopping);

    expect(serialized).toContain("12 pcs menjadi 12 dus");
    expect(serialized).toContain("Setujui dan Catat Pembelian");
    expect(serialized).toContain("supplier.shopping_request.edit:update");
    expect(serialized).toContain("supplier.goods_purchase.approve:update");
  });

  it("guides payment and all unit prices through receipt approval", () => {
    const shopping = JSON.stringify(FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 19));
    const inbound = JSON.stringify(FAQ_WORKFLOWS.find((workflow) => workflow.faqNumber === 18));
    expect(shopping).toContain("tercentang secara default");
    expect(shopping).toContain("penerimaan pertama yang berisi barang disetujui");
    expect(inbound).toContain("seluruh satuan");
    expect(inbound).toContain("jumlah 0");
    expect(inbound).toContain("Transfer atau Giro");
    expect(inbound).toContain("total pembelian penuh");
  });

  it("explains the Piutang KPI without combining DP", () => {
    const report = FAQ_WORKFLOWS.find(workflow => workflow.faqNumber === 52)!;
    const text = JSON.stringify(report.steps);

    expect(text).toContain("Piutang merangkum sisa nota Tempo dan Piutang Manual");
    expect(text).toContain("pembayaran yang bertanggal hingga akhir tanggal pilihan");
    expect(text).toContain("tanggal pilihan");
    expect(text).toContain("Lihat piutang (customer.receivable:read)");
    expect(text).toContain("role yang digunakan");
    expect(text).toContain("sisa pembayaran nota DP non-Tempo hingga tanggal pilihan");
    expect(text).toContain("Klik baris nota untuk membuka popup nota");
  });
});
