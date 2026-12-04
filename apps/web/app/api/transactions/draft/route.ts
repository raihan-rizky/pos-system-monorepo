import { roundSellingPriceLine } from "@/features/product-price-rounding/rounding";
import { resolveTransactionCustomPrice } from "@/features/pos-checkout/helpers/transaction-custom-price";
import { resolveCustomerManualPrice } from "@/features/pos-checkout/helpers/customer-manual-price";
import { getPriceRoundingSettings } from "@/features/product-price-rounding/server/rounding-settings";
import { getSpecialPricingEnabled } from "@/features/customer-category-pricing/server/special-pricing-settings";
import { loadCustomerPricingRules } from "@/features/customer-category-pricing/server/pricing-rule-loader";
import { discountedLineSubtotal } from "@/features/pos-checkout/helpers/item-discount";
import { loadProductBaseCosts } from "@/features/customer-category-pricing/helpers/base-cost";
import { getInvoiceNow } from "@/features/invoice-date/services/internet-clock";
import { NextResponse } from "next/server";
import { db, Prisma } from "@pos/db";
import { z } from "zod";
import {
  AuthError,
  handleAuthError,
  requireRole,
} from "@/lib/rbac/guard";
import { canRolePerformAction } from "@/features/rbac/helpers/rbac-core";
import { getGlobalRolePermissions } from "@/features/rbac/helpers/rbac-server";
import type { Role } from "@/lib/rbac/permissions";
import { getLogger } from "@/lib/logger";
import { recordTransactionActivity } from "@/features/transaction-activity/server/record";
import { transactionStatusLabel } from "@/features/transaction-activity/server/payments";
import {
  compactJakartaDateKey,
  jakartaDateKey,
  requiresInvoiceDateReason,
  resolveInvoiceDateTime,
} from "@/features/invoice-date/helpers/invoice-date-core";
import { buildDraftNumber, nextDraftSequence, normalizeDraftNumberInput } from "@/features/transactions-draft/helpers/draft-number";
import {
  PRICING_PREFERENCES,
  priceProductForCustomerType,
  canEditCustomPriceForCustomer,
  type CategoryPricingRule,
  type CustomerType,
} from "@/features/customer-category-pricing/helpers/pricing-rules";

const log = getLogger("api:transactions:draft");

export const dynamic = "force-dynamic";

const draftItemSchema = z.object({
  productId: z.string(),
  name: z.string(),
  documentName: z.string().trim().min(1, "Nama pada nota wajib diisi.").max(300, "Nama pada nota maksimal 300 karakter.").optional().nullable(),
  size: z.string().optional().nullable(),
  material: z.string().optional().nullable(),
  price: z.number().min(0),
  categoryId: z.string().optional(),
  catalogSubcategoryId: z.string().nullable().optional(),
  transactionPrice: z.number().positive().optional().nullable(),
  customerManualPrice: z.number().finite().min(0).max(9_999_999_999.99).optional().nullable(),
  quantity: z.number().min(1),
  discount: z.number().min(0).multipleOf(0.01).optional().default(0),
});

const createDraftSchema = z.object({
  items: z.array(draftItemSchema).min(1, "Cart is empty"),
  discount: z.number().min(0).optional().default(0),
  note: z.string().optional().nullable(),
  customerName: z.string().optional().nullable(),
  customerId: z.string().optional().nullable(),
  pricingPreference: z.enum(PRICING_PREFERENCES).optional().default("SPECIAL"),
  priceRoundingSettings: z.object({
    enabled: z.boolean(),
    increment: z.number().int().min(1).max(1_000_000_000),
    threshold: z.number().int().min(0),
    excludedCategoryIds: z.array(z.string().min(1)).optional(),
  }).refine(settings => settings.threshold <= settings.increment, { path: ["threshold"] }).optional(),
  salesName: z.string().optional().nullable(),
  salespersonId: z.string().optional().nullable(),
  isJobOrder: z.boolean().optional().default(false),
  estimatedDoneAt: z.string().optional().nullable(),
  draftNumber: z.string().trim().max(100, "No. Faktur maksimal 100 karakter.").transform(normalizeDraftNumberInput).optional().nullable(),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  invoiceTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional().nullable(),
  invoiceDateReason: z.string().optional().nullable(),
  payments: z.array(z.object({
    method: z.enum(["CASH", "DEBIT", "CREDIT", "QRIS", "TRANSFER"]),
    amount: z.number().min(0),
  })).optional(),
});

const MAX_ATTEMPTS = 5;

export async function GET(request: Request) {
  try {
    const user = await requireRole("OWNER", "ADMIN", "CASHIER", "SALES");
    const permissions = await getGlobalRolePermissions();
    if (!canRolePerformAction(user.role as Role, "transaction.draft", "create", permissions)) {
      throw new AuthError(403, "Insufficient permissions");
    }
    const selectedDate = new URL(request.url).searchParams.get("date");
    if (selectedDate && (
      !/^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ||
      Number.isNaN(Date.parse(`${selectedDate}T00:00:00+07:00`)) ||
      jakartaDateKey(new Date(`${selectedDate}T00:00:00+07:00`)) !== selectedDate
    )) {
      return NextResponse.json({ message: "Tanggal nota tidak valid." }, { status: 422 });
    }
    const now = await getInvoiceNow();
    const dateStr = selectedDate && (user.role === "OWNER" || user.role === "ADMIN")
      ? selectedDate.replace(/-/g, "")
      : compactJakartaDateKey(now);
    const numbers = await db.transaction.findMany({
      where: { storeId: user.storeId || "store-main", draftNumber: { startsWith: `PNW-TLD-${dateStr}-` } },
      select: { draftNumber: true },
    });
    return NextResponse.json({ draftNumber: buildDraftNumber(dateStr, nextDraftSequence(numbers.map(row => row.draftNumber))) });
  } catch (error) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;
    log.error("Failed to preview draft number:", error);
    return NextResponse.json({ message: "Nomor otomatis belum dapat dimuat." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("OWNER", "ADMIN", "CASHIER", "SALES");
    const permissions = await getGlobalRolePermissions();
    if (
      !canRolePerformAction(
        user.role as Role,
        "transaction.draft",
        "create",
        permissions,
      )
    ) {
      throw new AuthError(403, "Insufficient permissions");
    }

    const storeId = user.storeId || "store-main";
    const body = await request.json();
    const parsed = createDraftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { message: "Validation error", errors: parsed.error.flatten() },
        { status: 422 },
      );
    }

    const {
      items,
      discount,
      note,
      customerName,
      customerId,
      pricingPreference,
      priceRoundingSettings,
      salesName,
      salespersonId,
      isJobOrder,
      estimatedDoneAt,
      draftNumber: customDraftNumber,
      invoiceDate,
      invoiceTime,
      invoiceDateReason,
      payments,
    } = parsed.data;

    if (items.length === 0) {
      return NextResponse.json({ message: "Cart is empty" }, { status: 422 });
    }

    const hasCustomInvoiceDate = Boolean(invoiceDate || invoiceTime);
    if (hasCustomInvoiceDate && user.role !== "OWNER" && user.role !== "ADMIN") {
      return NextResponse.json(
        { message: "Hanya Owner atau Admin yang boleh mengatur tanggal invoice." },
        { status: 403 },
      );
    }

    const now = await getInvoiceNow();
    const resolvedInvoiceDate = hasCustomInvoiceDate
      ? resolveInvoiceDateTime({
          mode: "create",
          date: invoiceDate ?? jakartaDateKey(now),
          time: invoiceTime,
          now,
        })
      : now;

    if (
      hasCustomInvoiceDate &&
      requiresInvoiceDateReason({ invoiceDate: resolvedInvoiceDate, now }) &&
      !invoiceDateReason?.trim()
    ) {
      return NextResponse.json(
        { message: "Alasan wajib diisi untuk tanggal invoice beda hari." },
        { status: 422 },
      );
    }

    const uniqueProductIds = [...new Set(items.map((item) => item.productId))];

    const dateStr = compactJakartaDateKey(resolvedInvoiceDate);

    const [customerCheck, salespersonCheck, products, draftNumbers, rawPricingRules] =
      await Promise.all([
        customerId
          ? db.customer.findFirst({
              where: { id: customerId, storeId },
              select: { id: true, type: true },
            })
          : Promise.resolve(true),
        salespersonId
          ? db.salesperson.findFirst({
              where: { id: salespersonId, storeId },
              select: { id: true },
            })
          : Promise.resolve(true),
        db.product.findMany({
          where: { id: { in: uniqueProductIds }, storeId, isActive: true },
          select: {
            id: true,
            name: true,
            price: true,
            costPrice: true,
            storeId: true,
            stockGroupId: true,
            hargaDinas: true,
            hargaAgen: true,
            size: true,
            material: true,
            unit: true,
            categoryId: true,
            catalogSubcategoryId: true,
            catalogSubcategory: { select: { legacyCategoryId: true } },
            category: { select: { name: true } },
            brandId: true,
            brand: { select: { name: true } },
          },
        }),
        db.transaction.findMany({
          where: {
            storeId,
            draftNumber: { startsWith: `PNW-TLD-${dateStr}-` },
          },
          select: { draftNumber: true },
        }),
        loadCustomerPricingRules(db, storeId),
      ]);

    if (customerId && !customerCheck) {
      return NextResponse.json(
        { message: "Customer not found" },
        { status: 404 },
      );
    }
    if (salespersonId && !salespersonCheck) {
      return NextResponse.json(
        { message: "Salesperson not found" },
        { status: 404 },
      );
    }

    const baseCosts = await loadProductBaseCosts(db, products);
    const productById = new Map(
      products.map((product) => [product.id, product]),
    );

    if (productById.size !== uniqueProductIds.length) {
      return NextResponse.json(
        { message: "One or more products were not found" },
        { status: 404 },
      );
    }

    const checkoutCustomerType: CustomerType =
      customerId && customerCheck && customerCheck !== true
        ? (customerCheck.type as CustomerType)
        : "UMUM";
    const pricingRules = rawPricingRules;

    const roundingSettings = await getPriceRoundingSettings();
    const specialPricingEnabled = await getSpecialPricingEnabled();
    const categoryChanged = items.some(item => (item.categoryId != null && item.categoryId !== productById.get(item.productId)?.categoryId) ||
      (item.catalogSubcategoryId !== undefined && item.catalogSubcategoryId !== (productById.get(item.productId)?.catalogSubcategoryId ?? null)));
    const roundingPolicyChanged = Boolean(priceRoundingSettings && (
      priceRoundingSettings.enabled !== roundingSettings.enabled ||
      priceRoundingSettings.increment !== roundingSettings.increment ||
      priceRoundingSettings.threshold !== roundingSettings.threshold ||
      new Set(priceRoundingSettings.excludedCategoryIds ?? []).size !== new Set(roundingSettings.excludedCategoryIds ?? []).size ||
      (priceRoundingSettings.excludedCategoryIds ?? []).some(id => !(roundingSettings.excludedCategoryIds ?? []).includes(id))
    ));
    if (categoryChanged || roundingPolicyChanged) {
      return NextResponse.json({ message: categoryChanged
        ? "Kategori produk sudah berubah. Muat ulang harga sebelum menyimpan faktur sementara."
        : "Pengaturan pembulatan harga sudah berubah. Muat ulang harga sebelum menyimpan faktur sementara." }, { status: 409 });
    }
    if (items.some(item => item.transactionPrice != null) &&
      !canRolePerformAction(user.role as Role, "transaction.custom_price", "update", permissions)) {
      return NextResponse.json({ message: "Akun Anda belum memiliki izin mengubah harga nota." }, { status: 403 });
    }
    if (items.some(item => item.customerManualPrice != null && item.transactionPrice != null)) {
      return NextResponse.json({ message: "Pilih satu sumber harga khusus untuk setiap produk." }, { status: 422 });
    }
    if (items.some(item => item.customerManualPrice != null) &&
      (!specialPricingEnabled || !canEditCustomPriceForCustomer(user.role, checkoutCustomerType))) {
      return NextResponse.json({ message: "Akun atau pelanggan belum dapat menggunakan harga khusus manual." }, { status: 403 });
    }
    const serverItems = items.map((item) => {
      const product = productById.get(item.productId);
      if (!product) throw new Error("PRODUCT_NOT_FOUND");
      const automaticPrice = priceProductForCustomerType(
        {
          categoryId: product.categoryId,
          categoryName: product.category.name,
          catalogSubcategoryId: product.catalogSubcategoryId,
          catalogSubcategoryLegacyCategoryId: product.catalogSubcategory?.legacyCategoryId ?? null,
          price: Number(product.price),
          costPrice: product.costPrice == null ? null : Number(product.costPrice),
          ...baseCosts.get(product.id),
          hargaDinas:
            product.hargaDinas == null ? null : Number(product.hargaDinas),
          hargaAgen:
            product.hargaAgen == null ? null : Number(product.hargaAgen),
          unit: product.unit,
          brandId: product.brandId,
          brandName: product.brand?.name ?? null,
        },
        checkoutCustomerType,
        pricingRules,
        pricingPreference,
        specialPricingEnabled,
      );
      const customerPrice = item.customerManualPrice == null ? automaticPrice : resolveCustomerManualPrice({
        pricedLine: automaticPrice, manualPrice: item.customerManualPrice, customerType: checkoutCustomerType,
        categoryId: product.categoryId, categoryName: product.category.name,
      });
      const rounded = roundSellingPriceLine(resolveTransactionCustomPrice({
        pricedLine: item.transactionPrice == null ? customerPrice : roundSellingPriceLine(automaticPrice, roundingSettings, product.categoryId),
        transactionPrice: item.transactionPrice,
        customerType: checkoutCustomerType,
        categoryId: product.categoryId,
        categoryName: product.category.name,
      }), roundingSettings, product.categoryId);
      const price = rounded.unitPrice;
      const appliedPricing = rounded.appliedPricing;

      return {
        productId: product.id,
        name: product.name,
        documentName: item.documentName ?? null,
        size: product.size ?? item.size ?? null,
        material: product.material ?? item.material ?? null,
        price,
        currentPrice: Number(product.price),
        costPrice: product.costPrice ? Number(product.costPrice) : null,
        quantity: item.quantity,
        discount: item.discount,
        appliedPricing,
      };
    });

    if (items.some((item, index) => item.catalogSubcategoryId !== undefined && item.transactionPrice == null && item.customerManualPrice == null &&
      Math.round(item.price * 100) !== Math.round(serverItems[index].price * 100))) {
      return NextResponse.json({ message: "Harga produk sudah berubah. Muat ulang harga sebelum menyimpan faktur sementara." }, { status: 409 });
    }

    const subtotal = serverItems.reduce(
      (sum, item) => sum + discountedLineSubtotal(item.price, item.quantity, item.discount),
      0,
    );
    const total = Math.max(0, subtotal - discount);

    const primaryPaymentMethod =
      payments && payments.length > 0
        ? payments.reduce(
            (max, p) => (p.amount > max.amount ? p : max),
            payments[0]
          ).method
        : "CASH";

    const isSalesRequest = user.role === "SALES";
    let draft: unknown = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        draft = await db.$transaction(async (tx: Prisma.TransactionClient) => {
          const draftNumber = customDraftNumber || buildDraftNumber(
            dateStr,
            nextDraftSequence(draftNumbers.map(row => row.draftNumber)) + attempt,
          );

          const created = await tx.transaction.create({
            data: {
              invoiceNumber: null,
              draftNumber,
              invoiceDate: resolvedInvoiceDate,
              storeId,
              cashierId: isSalesRequest ? null : user.id,
              requestedById: isSalesRequest ? user.id : null,
              customerId: customerId || null,
              subtotal,
              discount,
              tax: 0,
              total,
              paymentMethod: primaryPaymentMethod,
              amountPaid: 0,
              change: 0,
              status: "DRAFT",
              note: note || null,
              customerName: customerName || null,
              salesName: salesName || null,
              salespersonId: salespersonId || null,
              isJobOrder,
              productionStatus: null,
              estimatedDoneAt: estimatedDoneAt
                ? new Date(estimatedDoneAt)
                : null,
              items: {
                create: serverItems.map((item) => ({
                  productId: item.productId,
                  productName: item.name,
                  documentName: item.documentName,
                  size: item.size,
                  material: item.material,
                  quantity: item.quantity,
                  unitPrice: item.price,
                  unitCost: item.costPrice,
                  discount: item.discount,
                  subtotal: discountedLineSubtotal(item.price, item.quantity, item.discount),
                  pricingRuleId: item.appliedPricing?.ruleId ?? null,
                  pricingCustomerType: item.appliedPricing?.customerType ?? null,
                  pricingCategoryId: item.appliedPricing?.categoryId ?? null,
                  pricingCategoryName: item.appliedPricing?.categoryName ?? null,
                  pricingMode: item.appliedPricing?.mode ?? null,
                  pricingValue: item.appliedPricing?.value ?? null,
                  pricingDiscountPercent: item.appliedPricing?.discountPercent ?? null,
                  pricingUnit: item.appliedPricing?.unit ?? null,
                  pricingBrandId: item.appliedPricing?.brandId ?? null,
                  pricingBrandName: item.appliedPricing?.brandName ?? null,
                  originalUnitPrice:
                    item.appliedPricing?.originalUnitPrice ?? item.currentPrice,
                  appliedUnitPrice:
                    item.appliedPricing?.appliedUnitPrice ?? item.price,
                })),
              },
              ...(payments && payments.length > 0
                ? {
                    payments: {
                      create: payments.map((p) => ({
                        method: p.method,
                        amount: p.amount,
                      })),
                    },
                  }
                : {}),
            },
            include: {
              items: {
                select: {
                  id: true,
                  productId: true,
                  printingServiceId: true,
                  rawMaterialProductId: true,
                  productName: true,
                  documentName: true,
                  size: true,
                  material: true,
                  serviceNote: true,
                  rawMaterialQuantity: true,
                  rawMaterialUnit: true,
                  quantity: true,
                  unitPrice: true,
                  discount: true,
                  subtotal: true,
                  product: { select: { unit: true } },
                  printingService: { select: { unit: true } },
                },
              },
              salesperson: { select: { name: true } },
            },
          });

          await recordTransactionActivity(tx, {
            storeId, transactionId: created.id, invoiceNumber: draftNumber,
            source: "transaction", kind: "draft.created", label: "Faktur sementara dibuat",
            nextValue: transactionStatusLabel("DRAFT"),
            actor: { id: user.id, name: user.name || user.username },
          });
          return created;
        });
        break;
      } catch (err) {
        if ((err as { code?: string })?.code === "P2002" && customDraftNumber) {
          return NextResponse.json(
            { message: "No. Faktur sudah digunakan. Ganti nomor atau klik Gunakan otomatis." },
            { status: 409 },
          );
        }
        if (
          (err as { code?: string })?.code === "P2002" &&
          attempt < MAX_ATTEMPTS - 1
        ) {
          log.warn(
            `draftNumber collision on attempt ${attempt + 1}, retrying`,
          );
          continue;
        }
        throw err;
      }
    }

    return NextResponse.json(draft, { status: 201 });
  } catch (error) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;
    if (error instanceof Error && error.message === "ITEM_DISCOUNT_INVALID") {
      return NextResponse.json({ message: "Diskon item harus bernilai positif atau nol dan tidak melebihi total item." }, { status: 422 });
    }
    log.error("Failed to create draft transaction:", error);
    return NextResponse.json(
      { message: "Failed to create draft" },
      { status: 500 },
    );
  }
}
