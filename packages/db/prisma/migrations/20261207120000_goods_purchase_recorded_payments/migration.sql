ALTER TABLE "pos_goods_purchases" ADD COLUMN "followPaymentSchedule" BOOLEAN;
ALTER TABLE "pos_goods_purchase_payments" ADD COLUMN "transferPaidAt" DATE;
ALTER TABLE "pos_supplier_payable_payments" ADD COLUMN "recordedMethod" "PurchasePaymentMethod";
