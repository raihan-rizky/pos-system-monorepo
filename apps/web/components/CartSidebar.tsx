"use client";

import React, { useEffect, useRef, useState } from "react";
import { Button } from "@pos/ui";
import { CreditCard, DollarSign, FileText, PackageMinus, Pencil, ShoppingCart, X } from "lucide-react";
import { formatRupiah } from "@/lib/utils";
import type { CartItem, CartUnitOption, ProductCartItem } from "@/hooks/useCart";
import type { QuotationCheckoutMode } from "@/features/nota-penawaran/helpers/quotation-rules";
import { orderUnits } from "@/features/pos-product-variants/helpers/unit-order";
import { CartQuantityInput } from "@/features/pos-checkout/components/CartQuantityInput";
import { CartStockWarningDialog } from "@/features/pos-checkout/components/CartStockWarningDialog";
import styles from "./CartSidebar.module.css";
import { getPricingBadgeLabel, isSpecialCategoryPricing } from "@/features/customer-category-pricing/helpers/pricing-rules";
import { SpecialPriceBadge } from "@/features/customer-category-pricing/components/SpecialPriceBadge";
import { TransactionCustomPriceBadge } from "@/features/pos-checkout/components/TransactionCustomPriceBadge";
import { PriceRoundingBadge } from "@/features/product-price-rounding/components/PriceRoundingBadge";
import { roundSellingPrice, type PriceRoundingSettings } from "@/features/product-price-rounding/rounding";

interface CartSidebarProps {
  roundingSettings?: PriceRoundingSettings;
  specialPricingEnabled?: boolean;
  items: CartItem[];
  subtotal: number;
  totalItems: number;
  onUpdateQuantity: (cartLineId: string, quantity: number) => void;
  onChangeUnit?: (cartLineId: string, target: CartUnitOption) => void;
  onRemoveItem: (cartLineId: string) => void;
  onClearCart: () => void;
  onCheckout: () => void;
  checkoutMode?: QuotationCheckoutMode;
  onClose?: () => void;
  onInternalStockOut?: () => void;
  canQuickEdit?: boolean;
  canEditPrice?: boolean;
  onEditProduct?: (item: ProductCartItem) => void;
  onEditPrice?: (item: ProductCartItem) => void;
}

export function CartSidebar({
  items,
  subtotal,
  totalItems,
  onUpdateQuantity,
  onChangeUnit,
  onRemoveItem,
  onClearCart,
  onCheckout,
  checkoutMode = "payment",
  onClose,
  onInternalStockOut,
  canQuickEdit = false,
  canEditPrice = false,
  onEditProduct,
  onEditPrice,
  roundingSettings,
  specialPricingEnabled = true,
}: CartSidebarProps) {
  const isQuotationMode = checkoutMode === "quotation";
  const itemListRef = useRef<HTMLDivElement>(null);
  const lastLineId = items.at(-1)?.cartLineId;
  const previousList = useRef({ length: items.length, lastLineId });
  const [invalidQuantityLines, setInvalidQuantityLines] = useState<Set<string>>(
    new Set(),
  );
  const [unitErrors, setUnitErrors] = useState<Record<string, string>>({});
  const [pendingQuantityChange, setPendingQuantityChange] = useState<{
    cartLineId: string;
    quantity: number;
  } | null>(null);
  const pendingQuantityItem = items.find((item): item is ProductCartItem =>
    item.lineType === "PRODUCT" &&
    item.cartLineId === pendingQuantityChange?.cartLineId &&
    pendingQuantityChange.quantity > item.quantity &&
    pendingQuantityChange.quantity > item.stock,
  );
  const hasInvalidQuantity = items.some((item) =>
    invalidQuantityLines.has(item.cartLineId),
  );

  useEffect(() => {
    const previous = previousList.current;
    previousList.current = { length: items.length, lastLineId };

    const list = itemListRef.current;
    if (
      list &&
      previous.lastLineId &&
      items.length > previous.length &&
      items[previous.length - 1]?.cartLineId === previous.lastLineId
    ) {
      list.scrollTop = list.scrollHeight;
    }
  }, [items, lastLineId]);

  useEffect(() => {
    const activeLineIds = new Set(items.map((item) => item.cartLineId));
    setPendingQuantityChange((current) => current && items.some((item) =>
      item.lineType === "PRODUCT" && item.cartLineId === current.cartLineId &&
      current.quantity > item.quantity && current.quantity > item.stock,
    ) ? current : null);
    setInvalidQuantityLines((current) => {
      const next = new Set(
        [...current].filter((cartLineId) => activeLineIds.has(cartLineId)),
      );
      return next.size === current.size ? current : next;
    });
  }, [items]);

  const updateQuantityValidity = (cartLineId: string, valid: boolean) => {
    setInvalidQuantityLines((current) => {
      const next = new Set(current);
      if (valid) next.delete(cartLineId);
      else next.add(cartLineId);
      return next;
    });
  };

  const requestQuantityChange = (item: CartItem, quantity: number) => {
    if (item.lineType === "PRODUCT" && quantity > item.quantity && quantity > item.stock) {
      setPendingQuantityChange({ cartLineId: item.cartLineId, quantity });
      return;
    }
    onUpdateQuantity(item.cartLineId, quantity);
  };

  return (
    <div className="flex h-full min-h-0 flex-col border-l border-surface-200 bg-white">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-surface-100 px-4 py-3">
        <div className="flex items-center gap-2">
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 -ml-1 rounded-lg text-surface-400 hover:text-surface-700 hover:bg-surface-100 transition-colors"
              aria-label="Tutup keranjang"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <ShoppingCart className="h-5 w-5 text-brand-600" aria-hidden="true" />
          <h2 className="font-bold text-surface-900">Keranjang</h2>
          {totalItems > 0 && (
            <span className="px-2 py-0.5 bg-brand-100 text-brand-700 text-xs font-bold rounded-full">
              {totalItems}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {items.length > 0 && (
            <button
              onClick={onClearCart}
              className="text-xs text-danger-500 hover:text-danger-600 font-medium transition-colors"
            >
              Hapus Semua
            </button>
          )}
        </div>
      </div>

      {/* Items */}
      <div ref={itemListRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-surface-400">
            <ShoppingCart className="h-10 w-10 opacity-40" strokeWidth={1.5} aria-hidden="true" />
            <p className="text-sm mt-2">Keranjang kosong</p>
            <p className="text-xs mt-1">Klik produk untuk menambahkan</p>
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((item) => (
              <div
                key={item.cartLineId}
                className="relative p-3 rounded-xl bg-surface-50 animate-slide-up"
              >
                <div className="flex-1 min-w-0">
                  <p className="pr-10 text-sm font-semibold text-surface-900 truncate" title={item.name}>
                    {item.name}
                  </p>
                  {(item.size || item.material) && (
                    <p className="text-[10px] text-brand-600 mt-0.5 truncate">
                      {[item.size, item.material].filter(Boolean).join(" • ")}
                    </p>
                  )}
                  <p className="text-xs text-surface-500 mt-0.5">
                    {formatRupiah(item.price)} /{item.unit}
                  </p>
                  {item.lineType === "PRODUCT" && (
                    <div className="mt-2">
                      <div
                        role="status"
                        aria-label={`Satuan dipilih: ${item.unit}`}
                        className="inline-flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-brand-800"
                      >
                        <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-brand-700">
                          Satuan dipilih
                        </span>
                        <span className="rounded-md bg-white px-2 py-0.5 text-xs font-extrabold shadow-sm ring-1 ring-brand-100">
                          {item.unit}
                        </span>
                      </div>
                    </div>
                  )}
                  {item.lineType === "PRODUCT" && onChangeUnit && item.stockGroup?.id && (() => {
                    const options = orderUnits(
                      (item.unitOptions ?? [])
                        .filter((option) => option.stockGroup?.id === item.stockGroup?.id)
                        .map((option) => ({ ...option, id: option.productId })),
                      item.stockGroup?.baseUnit,
                    );
                    if (options.length < 2) return null;
                    return (
                      <div className="mt-1.5">
                        <label
                          htmlFor={`cart-unit-${item.cartLineId}`}
                          className="mb-1 block text-[10px] font-semibold text-surface-500"
                        >
                          Ubah satuan
                        </label>
                        <select
                          id={`cart-unit-${item.cartLineId}`}
                          aria-label={`Satuan ${item.name}`}
                          value={item.productId}
                          className="min-h-11 w-full max-w-full rounded-lg border border-surface-200 bg-white px-2.5 py-2 text-xs font-medium text-surface-700 outline-none transition-colors focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/30"
                          onChange={(event) => {
                            const target = options.find(
                              (option) => option.productId === event.target.value,
                            );
                            if (!target) return;
                            try {
                              onChangeUnit(item.cartLineId, target);
                              setUnitErrors((current) => {
                                const next = { ...current };
                                delete next[item.cartLineId];
                                return next;
                              });
                            } catch {
                              setUnitErrors((current) => ({
                                ...current,
                                [item.cartLineId]: "Satuan tidak dapat diganti. Silakan coba lagi.",
                              }));
                            }
                          }}
                        >
                          {options.map((option) => (
                            <option key={option.productId} value={option.productId}>
                              {option.unit} • {formatRupiah(option.price)}{getPricingBadgeLabel(option.appliedPricing) ? ` • ${getPricingBadgeLabel(option.appliedPricing)}` : ""}
                            </option>
                          ))}
                        </select>
                        {unitErrors[item.cartLineId] && (
                          <p role="alert" className="mt-1 text-[10px] text-danger-600">
                            {unitErrors[item.cartLineId]}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  {item.lineType === "PRODUCT" && item.transactionPrice != null && (
                    <div className="mt-1 text-[10px] font-medium text-brand-700">
                      <TransactionCustomPriceBadge />
                      <span className="ml-1 text-surface-500">Hanya untuk nota ini</span>
                    </div>
                  )}
                  {item.lineType === "PRODUCT" && <PriceRoundingBadge rounding={item.priceRounding} />}
                  {item.lineType === "PRODUCT" && (
                    <dl className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-surface-600">
                      <div>
                        <dt className="font-semibold">Normal</dt>
                        <dd>{formatRupiah(roundSellingPrice(item.catalogPrice, roundingSettings, item.categoryId).roundedPrice)}</dd>
                      </div>
                      <div>
                        <dt className="font-semibold">Agen (manual)</dt>
                        <dd className={item.hargaAgen != null && item.hargaAgen > 0 ? "text-emerald-800" : undefined}>
                          {item.hargaAgen != null && item.hargaAgen > 0
                            ? formatRupiah(roundSellingPrice(item.hargaAgen, roundingSettings, item.categoryId).roundedPrice)
                            : formatRupiah(roundSellingPrice(item.catalogPrice, roundingSettings, item.categoryId).roundedPrice)}
                          {item.hargaAgen != null && item.hargaAgen > 0 ? <SpecialPriceBadge appliedPricing={{ ruleId: "harga-agen" }} className="ml-1 align-middle" /> : <span className="block text-[10px] text-surface-500">{specialPricingEnabled ? "Belum diatur · acuan harga jual" : "Mengikuti harga jual"}</span>}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold">Dinas (manual)</dt>
                        <dd className={item.hargaDinas != null && item.hargaDinas > 0 ? "text-emerald-800" : undefined}>
                          {item.hargaDinas != null && item.hargaDinas > 0
                            ? formatRupiah(roundSellingPrice(item.hargaDinas, roundingSettings, item.categoryId).roundedPrice)
                            : formatRupiah(roundSellingPrice(item.catalogPrice, roundingSettings, item.categoryId).roundedPrice)}
                          {item.hargaDinas != null && item.hargaDinas > 0 ? <SpecialPriceBadge appliedPricing={{ ruleId: "harga-dinas" }} className="ml-1 align-middle" /> : <span className="block text-[10px] text-surface-500">{specialPricingEnabled ? "Belum diatur · acuan harga jual" : "Mengikuti harga jual"}</span>}
                        </dd>
                      </div>
                    </dl>
                  )}
                  {item.lineType === "PRODUCT" && !specialPricingEnabled && item.transactionPrice == null && (
                    <p className="mt-1 text-[10px] text-surface-500">Aturan Harga Khusus nonaktif; harga Agen/Dinas yang diatur tetap digunakan.</p>
                  )}
                  <p className={`text-sm font-bold mt-1 ${item.lineType === "PRODUCT" && item.transactionPrice == null && isSpecialCategoryPricing(item.appliedPricing) ? "text-emerald-800" : "text-brand-600"}`}>
                    {formatRupiah(item.price * item.quantity)}
                  </p>
                  {item.lineType === "PRODUCT" && item.transactionPrice == null && isSpecialCategoryPricing(item.appliedPricing) && <SpecialPriceBadge appliedPricing={item.appliedPricing} />}
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveItem(item.cartLineId)}
                  aria-label={`Hapus ${item.name} dari keranjang`}
                  className={`absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg text-surface-500 transition-colors hover:bg-danger-50 hover:text-danger-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${styles.touchTarget}`}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-surface-200/70 pt-1">
                  <div className="flex items-center gap-1">
                    {canQuickEdit && item.lineType === "PRODUCT" && onEditProduct && (
                      <button
                        type="button"
                        onClick={() => onEditProduct(item)}
                        aria-label={`Ubah produk ${item.name}`}
                        title="Ubah produk"
                        className={`flex h-8 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-surface-600 transition-colors hover:bg-brand-50 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${styles.touchTarget}`}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                    )}
                    {canEditPrice && item.lineType === "PRODUCT" && onEditPrice && (
                      <button
                        type="button"
                        onClick={() => onEditPrice(item)}
                        aria-label={`Ubah harga produk ${item.name}`}
                        title="Ubah harga produk"
                        className={`flex h-8 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-surface-600 transition-colors hover:bg-brand-50 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${styles.touchTarget}`}
                      >
                        <DollarSign className="h-3.5 w-3.5" aria-hidden="true" />
                        Harga
                      </button>
                    )}
                  </div>
                  <div className="ml-auto flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => requestQuantityChange(item, item.quantity - 1)}
                      disabled={Boolean(pendingQuantityItem)}
                      aria-label={`Kurangi jumlah ${item.name}`}
                      className={`h-7 w-7 flex items-center justify-center rounded-lg bg-white border border-surface-200 text-surface-600 hover:bg-surface-100 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${styles.touchTarget}`}
                    >
                      −
                    </button>
                    <CartQuantityInput
                      name={item.name}
                      quantity={item.quantity}
                      onChange={(quantity) =>
                        requestQuantityChange(item, quantity)
                      }
                      onValidityChange={(valid) =>
                        updateQuantityValidity(item.cartLineId, valid)
                      }
                    />
                    <button
                      type="button"
                      onClick={() => requestQuantityChange(item, item.quantity + 1)}
                      disabled={Boolean(pendingQuantityItem)}
                      aria-label={`Tambah jumlah ${item.name}`}
                      className={`h-7 w-7 flex items-center justify-center rounded-lg bg-white border border-surface-200 text-surface-600 hover:bg-surface-100 text-sm font-bold transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${styles.touchTarget}`}
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer - Totals */}
      {items.length > 0 && (
        <div className="shrink-0 space-y-3 border-t border-surface-100 px-4 py-4">
          <div className="flex justify-between items-center">
            <span className="text-sm text-surface-500">Subtotal</span>
            <span className="text-lg font-extrabold text-surface-900">
              {formatRupiah(subtotal)}
            </span>
          </div>
          <div className="flex gap-2">
            {onInternalStockOut && (
              <Button
                variant="secondary"
                size="lg"
                className="flex-1"
                onClick={onInternalStockOut}
              >
                <PackageMinus size={18} />
                Stock Out
              </Button>
            )}
            <Button
              variant="accent"
              size="lg"
              className="flex-1"
              onClick={onCheckout}
              disabled={hasInvalidQuantity || Boolean(pendingQuantityItem)}
            >
              {isQuotationMode ? <FileText size={18} /> : <CreditCard size={18} />}
              {isQuotationMode ? "Create Nota Penawaran" : "Bayar"}
            </Button>
          </div>
        </div>
      )}
      {pendingQuantityItem && pendingQuantityChange && (
        <CartStockWarningDialog
          item={pendingQuantityItem}
          quantity={pendingQuantityChange.quantity}
          onCancel={() => setPendingQuantityChange(null)}
          onConfirm={() => {
            onUpdateQuantity(pendingQuantityItem.cartLineId, pendingQuantityChange.quantity);
            setPendingQuantityChange(null);
          }}
        />
      )}
    </div>
  );
}
