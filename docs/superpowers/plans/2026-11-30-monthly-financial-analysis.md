# Analisis Keuangan Bulan Ini Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to follow the steps and keep the verification results with the change.

**Goal** Present a saved current-month analysis with verified, clickable figures in Laporan Keuangan and Pak Teladan.

**Architecture** Add a monthly storage kind to the existing financial analysis flow. Build figures and their source records on the server, and ask 9Router for concise Indonesian findings that reference those figures by key. Share a report panel and a source dialog between the two entry points.

**Stack** Next.js, Prisma, React Query, 9Router, Vitest.

- [x] Verify Jakarta month boundaries and comparable ranges. Reuse the existing financial report and accounting calculators to build the monthly snapshot. Reject unsupported figures, including written amounts, and validate claimed directions against comparable revenue.
- [x] Save the result and its sources together. Store month-to-date coverage, preserve the previous successful result on error, gate write access, and paginate protected source records. Refresh the scoped review when a record request finds a superseded revision.
- [x] Add the shared report and native source dialog. Verify the dialog, invoice drill-down, focus, and independent card persistence in Chromium at desktop and mobile sizes using synthetic data.
- [x] Point the existing production job at the monthly analysis, confirm the dev schedule is inactive, and update Bantuan, the assistant catalog, and Catatan Perubahan.
- [x] Run focused Vitest regressions, TypeScript, and ESLint. Verify the migration and scoped source persistence in disposable PostgreSQL, and run the scheduler tests. Keep the development server lifecycle with the user.
