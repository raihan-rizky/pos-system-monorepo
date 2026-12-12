# Integrasi Aktivitas dan Pratinjau Perubahan Nota Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hubungkan Aktivitas dengan revisi nota, sediakan filter perubahan dan pratinjau struk berpenanda, lalu rilis ke dev dan main serta verifikasi deployment Coolify.

**Architecture:** Snapshot TransactionReceiptChange tetap menjadi sumber audit. Metadata ringkas menghubungkan aktivitas ke revisi; pembaca audit tetap Owner. Pratinjau historis memakai komponen presentasi tanpa hook mutasi, dengan penanda yang berasal dari pasangan snapshot yang sama dengan halaman perbandingan.

**Tech Stack:** Next.js 15, TypeScript, React 19, Prisma/PostgreSQL, React Query, Vitest, komponen UI dan renderer nota yang sudah ada.

**Spec:** integrasi-aktivitas-perubahan-nota-design-2026-12-12.md dalam direktori ini; salinan utama di D:/main_project/pos-system-monorepo/markdown-files.

## Global Constraints

- Pengguna sudah memerintahkan implementasi penuh, push ke dev dan main, serta pemantauan Coolify. Jalankan terus tanpa meminta izin ulang untuk langkah tersebut.
- UI berbahasa Indonesia dan mengikuti bentuk faktur yang dipilih pada mockup. Antislop diterapkan sesuai pilihan mode pengguna; pertanyaan mode sedang menunggu jawaban saat plan dibuat.
- Audit mencakup pengguna terautentikasi yang lolos izin edit endpoint asal dengan status sebelum perubahan COMPLETED atau DP. Pembaca audit tetap Owner pada toko yang sama.
- Notifikasi perubahan Sales tetap khusus Sales. Jangan mengirim notifikasi ulang saat backfill.
- Retensi aktivitas dua bulan kalender WIB; waktu backfill berasal dari createdAt audit asli. Snapshot audit tidak dihapus oleh cleanup aktivitas.
- Hindari penyalinan snapshot audit ke event aktivitas, fallback historis dari transaksi terkini, dan hook penyimpanan/cetak pada pratinjau historis.
- Tidak menjalankan pnpm build secara lokal. Verifikasi lewat test, lint/type-check, server development, dan hasil pipeline deployment.
- Headroom MCP tidak tersedia. Gunakan output terbatas; GitNexus CLI dipakai untuk query, impact sebelum perubahan simbol, dan detect-changes sebelum commit.
- Worktree C:/Users/rioju/.codex/worktrees/receipt-preview/pos-system-monorepo, branch codex/receipt-preview, base 1f6736b7. Pertahankan perubahan milik pekerjaan lain.
- Dokumentasi utama di D:/main_project/pos-system-monorepo/markdown-files; mirror di checkout. Bantuan, workflow AI, dan Catatan Perubahan harus ikut diperbarui.

## Review Focus

- Akun non-Owner mencoba sumber, kategori, cursor, atau ID audit: tidak mendapat isi, metadata, facet, atau hitungan revisi.
- Nomor nota berubah dan transaksi sumber terhapus: pencarian nomor lama/baru dan tautan ID audit tetap menunjuk rekaman yang tepat.
- Barang duplikat, urutan berubah, serta tambah/hapus: penanda tidak berpindah ke item lain hanya karena nominal/nama sama.
- Snapshot lama tidak lengkap atau branding toko berubah: tidak mengarang nilai historis dari transaksi live dan tidak mengklaim salinan cetak historis persis.
- Deploy dengan skema baru: migrasi tambahan, backfill idempoten, serta pemeriksaan schema fingerprint harus selesai sebelum promosi dianggap berhasil.

## Task 1: Metadata revisi dan penulis audit

**Files:**
- Create: apps/web/features/receipt-changes/lib/receipt-change-description.ts
- Modify: apps/web/features/receipt-changes/server/receipt-change-audit.ts
- Modify: apps/web/features/transaction-activity/types.ts, server/record.ts
- Modify: packages/db/prisma/schema.prisma
- Create: packages/db/prisma/migrations/20261212000000_receipt_change_activity/migration.sql
- Test: receipt-changes/__tests__/receipt-change-description.test.ts, receipt-change-audit.test.ts; transaction-activity/__tests__/record.test.ts

**Interfaces:**
- Consumes: ReceiptChangeSnapshot; compareReceiptSnapshots(before, after): ReceiptDifferenceGroup[].
- Produces: ReceiptChangeSection = products | pricing | payments | customer | note | tax | document; describeReceiptChange(before, after): { sections: ReceiptChangeSection[]; summary: string; totalBefore: number; totalAfter: number }.
- Activity input/event gains receiptChangeId, receiptChangeSections, receiptTotalBefore, receiptTotalAfter. Writer input optionally accepts occurredAt to preserve original audit time.

- [x] Write failing tests for quantity-only => products (not pricing), price-only => pricing, compound changes, printing, technical-only changes, and unknown meaningful differences => document.
- [x] Run `pnpm --filter @pos/web test features/receipt-changes/__tests__/receipt-change-description.test.ts`; verify expected failures.
- [x] Implement the pure descriptor using canonical comparison rules; add nullable metadata columns, array default, and indexes without changing existing event constraints.
- [x] Write and run failing audit tests: Owner/Admin/Cashier edits recorded; missing actor/status/no-op ignored; Sales-only notifications; activity uses audit ID and exact createdAt; activity failure aborts caller transaction.
- [x] Implement audit write and event in the supplied Prisma transaction. Keep permission enforcement at original endpoints; actor fallback is Pengguna. Use eventKey receipt-change:<id>.
- [x] Regenerate Prisma client, run all receipt-changes and transaction-activity unit tests, resolve fixture changes at database boundaries.
- [x] GitNexus detect-changes, inspect staged scope, commit task.

## Task 2: Authorized filtering and historical activity

**Files:**
- Modify: apps/web/features/transaction-activity/server/read.ts
- Modify: apps/web/app/api/transactions/activity/route.ts, apps/web/app/api/transactions/[id]/activity/route.ts
- Create: apps/web/features/receipt-changes/server/backfill-activity.ts
- Create: packages/db/scripts/backfill-receipt-change-activity.ts
- Test: transaction-activity/__tests__/read.test.ts, activity-routes.test.ts, permissions.test.ts; receipt-changes/__tests__/backfill-activity.test.ts

**Interfaces:**
- Consumes Task 1 descriptor and event metadata.
- Produces: parseActivityQuery accepts section; listTransactionActivities options include allowReceiptChanges default false. Server routes derive it from authenticated Owner role.
- Backfill consumes bounded audit batches and now; writes metadata events with original timestamps and existing eventKey deduplication, with dry-run default and explicit apply option.

- [x] Add failing tests for source receipt_change, all seven sections, incompatible source/section, filtering before take/cursor, old/new invoice search, and decimal DTO serialization.
- [x] Add failing tests that non-Owners cannot request audit filters and cannot obtain events/day counts/kind facets in unfiltered feed or timeline; Owner still requires Activity and History permissions.
- [x] Implement scoped database filters and response metadata. Keep stream payload empty and reauthorization behavior intact.
- [x] Add backfill failing tests for expired events, WIB boundary, original actor/time, no notifications, batch retries, and dry-run with no writes.
- [x] Implement bounded backfill with stable dedupe, validating snapshots and reporting skipped invalid historical records rather than fabricating data.
- [x] Run `pnpm --filter @pos/web test features/transaction-activity features/receipt-changes/__tests__/backfill-activity.test.ts`.
- [x] GitNexus detect-changes, inspect staged scope, commit task.

## Task 3: Historical receipt model and read-only preview

**Files:**
- Create: apps/web/features/receipt-changes/lib/receipt-preview-model.ts
- Create: apps/web/features/receipt-changes/components/ReceiptRevisionPreview.tsx and ReceiptRevisionPreview.module.css
- Modify as needed: apps/web/components/RegularReceiptPreview.tsx; apps/web/features/printing-receipts/components/PrintingReceiptView.tsx; receipt-changes/lib/receipt-comparison.ts
- Test: receipt-changes/__tests__/receipt-preview-model.test.ts, receipt-revision-preview.test.tsx; existing regular/printing receipt tests.

**Interfaces:**
- Consumes ReceiptChangeRecord and the chosen before/after snapshot.
- Produces pure presentation adapter and annotations keyed by section/field plus matched before/after item identity. Preview accepts selected revision, onClose, and optional full-revision link.

- [x] Write failing tests for exact snapshot values, duplicate/reordered items, price versus derived total, printing fields, added/removed items, and missing historical values.
- [x] Implement presentation adapters that do not fetch the current transaction or mount tax/edit hooks. Reuse existing receipt appearance and saved printing document.
- [x] Write failing render/interaction tests for before/after, revision selection, marks toggle, zoom, summary-to-field mapping, unsupported printed fields, and no mutation request on open.
- [x] Implement dialog and responsive annotation sidebar using the approved mockup; Escape/focus restoration and only one active modal on mobile.
- [x] Run targeted preview tests plus regular receipt/printing renderer regression tests.
- [ ] GitNexus detect-changes, inspect staged scope, commit task.

## Task 4: Activity and receipt entry points with return context

**Files:**
- Modify: transaction-activity/components/ActivityFilterBar.tsx, ActivityTimeline.tsx, TransactionActivityView.tsx, useTransactionActivity.ts, activity-display.ts and module CSS.
- Create: transaction-activity/lib/activity-navigation.ts and tests.
- Modify: receipt-changes/components/ReceiptChangesPage.tsx, ReceiptChangeComparison.tsx; apps/web/components/ReceiptModal.tsx; relevant printing receipt modal entry point.
- Test: activity component tests, receipt-changes-page tests, receipt modal regression tests.

**Interfaces:**
- Consumes metadata, Owner access, preview component, and section labels.
- Produces validated local /history?tab=aktivitas return URLs preserving search/source/kind/actor/dateFrom/dateTo/section plus selected activity/transaction IDs.

- [x] Write failing tests for safe return paths, external/protocol-relative/oversized/unknown parameters, source change clearing section, and reset clearing every filter.
- [x] Implement URL parsing/serialization; replace for filter edits, push for page navigation, restore selection/scroll on return and scoped cache reset on store/user change.
- [x] Add failing tests for exact revision links, missing revision ID notice, Owner-only preview tabs, lazy audit loading, and preserved normal receipt printing.
- [x] Add Perubahan nota source/section filters, category/total summaries, preview entry points, and exact-ID links; neutralize Sales-only historical wording.
- [x] Test desktop/mobile with actual rendered app: search, date, actor, section, pagination, timeline, revision page, return/back/refresh, preview controls, keyboard, empty/error/permission states.
- [ ] GitNexus detect-changes, inspect staged scope, commit task.

## Task 5: Documentation, full verification, and release

**Files:**
- Modify: apps/web/features/help-documentation/components/HelpContent.tsx
- Modify: apps/web/features/ai-assistant/workflows/workflow-catalog.ts
- Modify: apps/web/features/changelog/data/changelog.ts
- Update: design, this plan, execution notes, and antislop delivery report under markdown-files and the required D: mirror.

**Interfaces:**
- Consumes complete implemented flows and actual verification results. Produces tested release commit(s), remote branch SHAs, and deployment evidence.

- [x] Update help/workflow for filter, exact revision, return context, and preview. Add concise improvement release entry with explicit impact, actual WIB date, stable ID/revision, highlight limits, and exactly three usage steps.
- [x] Use a real sanitized screenshot when possible; otherwise an accurately labelled existing illustration. Do not include customer or financial production data.
- [ ] Run full `pnpm test`, `pnpm type-check`, applicable lint checks, database integration tests, and browser regression checks. Record actual failures and repair relevant regressions before release.
- [x] Complete antislop Delivery Gate with per-item evidence from actual UI; record all states, accessible controls, mobile overflow, focus, contrast, and use of existing design identity.
- [x] Perform whole-branch review against spec and plan; use a fresh reviewer if tool available, otherwise a separate self-review and explicitly record that limitation. Fix critical/important findings with failing regression tests first.
- [ ] Run GitNexus detect-changes against main and inspect every changed file. Fetch latest remote refs and incorporate concurrent changes without force push.
- [ ] Apply/verify additive schema migration through existing approved deployment mechanism, run backfill dry-run then apply, verify retention/deduplication and schema fingerprint guard before promotion.
- [ ] Push the reviewed result to dev; monitor exact-commit CI/deployment and smoke checks. Integrate into main and push; monitor POS CI and POS Production Coolify through image build, promotion, database checks, healthy containers, and actual endpoint behavior for that SHA.
- [ ] Verify remote dev/main contain the release, deployment runs match the pushed commits, and production serves the new version. Mark the goal complete only after all requirements above have authoritative evidence.
