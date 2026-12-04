BEGIN;

CREATE TABLE public.pos_transaction_activities (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "storeId" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "invoiceNumber" TEXT,
    "source" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "summary" TEXT,
    "previousValue" TEXT,
    "nextValue" TEXT,
    "eventKey" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "activityDay" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT pos_transaction_activities_pkey PRIMARY KEY ("id"),
    CONSTRAINT "pos_transaction_activities_storeId_fkey" FOREIGN KEY ("storeId")
        REFERENCES public.pos_stores("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT pos_transaction_activities_source_check
        CHECK ("source" IN ('transaction', 'payment', 'document', 'dispatch', 'stock', 'production'))
);

CREATE UNIQUE INDEX pos_transaction_activities_event_key
    ON public.pos_transaction_activities ("storeId", "eventKey");
CREATE INDEX pos_transaction_activities_store_occurred_idx
    ON public.pos_transaction_activities ("storeId", "occurredAt" DESC, "id" DESC);
CREATE INDEX pos_transaction_activities_invoice_idx
    ON public.pos_transaction_activities ("storeId", "transactionId", "occurredAt" DESC, "id" DESC);
CREATE INDEX pos_transaction_activities_store_day_idx
    ON public.pos_transaction_activities ("storeId", "activityDay");
CREATE INDEX pos_transaction_activities_expiry_idx
    ON public.pos_transaction_activities ("expiresAt", "id");

ALTER TABLE public.pos_transaction_activities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pos_transaction_activities FROM PUBLIC;

INSERT INTO public.pos_role_permissions ("id", "role", "scope", "target", "action", "allowed", "updatedAt")
SELECT 'transaction-activity-' || lower(role_name), role_name::public."Role",
       'resource', 'transaction.activity', 'read', false, CURRENT_TIMESTAMP
FROM (VALUES ('ADMIN'), ('CASHIER'), ('SALES'), ('INVENTORY')) roles(role_name)
ON CONFLICT ("role", "scope", "target", "action") DO NOTHING;

CREATE FUNCTION public.pos_notify_transaction_activity()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    PERFORM pg_notify('pos_transaction_activity', NEW."storeId");
    RETURN NEW;
END;
$$;

CREATE TRIGGER pos_transaction_activity_notify
AFTER INSERT ON public.pos_transaction_activities
FOR EACH ROW EXECUTE FUNCTION public.pos_notify_transaction_activity();

CREATE FUNCTION public.pos_purge_transaction_activities()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    cutoff timestamp := clock_timestamp() AT TIME ZONE 'UTC';
    removed integer;
    total integer := 0;
BEGIN
    FOR batch IN 1..20 LOOP
        WITH expired AS (
            SELECT "id" FROM public.pos_transaction_activities
            WHERE "expiresAt" <= cutoff
            ORDER BY "expiresAt", "id" LIMIT 5000
            FOR UPDATE SKIP LOCKED
        )
        DELETE FROM public.pos_transaction_activities activity
        USING expired
        WHERE activity."id" = expired."id";
        GET DIAGNOSTICS removed = ROW_COUNT;
        total := total + removed;
        EXIT WHEN removed < 5000;
    END LOOP;
    RETURN total;
END;
$$;

-- Domain services already commit these journals with their business changes.
-- Project the journal event without copying audit snapshots or free-text notes.
CREATE FUNCTION public.pos_emit_transaction_activity(
    store_id text, transaction_id text, invoice_number text,
    event_source text, event_kind text, event_label text,
    actor_id text, actor_name text,
    event_key text, event_summary text DEFAULT NULL,
    previous_value text DEFAULT NULL, next_value text DEFAULT NULL
)
RETURNS void LANGUAGE sql SET search_path = pg_catalog AS $$
    WITH event_time AS (SELECT date_trunc('milliseconds', clock_timestamp() AT TIME ZONE 'UTC') AS utc)
    INSERT INTO public.pos_transaction_activities (
        "storeId", "transactionId", "invoiceNumber", "source", "kind", "label", "actorId", "actorName",
        "eventKey", "summary", "previousValue", "nextValue", "occurredAt", "activityDay", "expiresAt"
    )
    SELECT store_id, transaction_id, COALESCE(invoice_number, (
        SELECT COALESCE(txn."invoiceNumber", txn."draftNumber") FROM public.pos_transactions txn
        WHERE txn."id" = transaction_id AND txn."storeId" = store_id
    )), event_source, event_kind, event_label, actor_id, COALESCE(NULLIF(btrim(actor_name), ''), (
        SELECT NULLIF(btrim(account."name"), '') FROM public.pos_users account
        WHERE account."id" = actor_id AND (account."storeId" = store_id OR account."storeId" IS NULL)
    ), 'Sistem'), event_key, event_summary, previous_value, next_value, utc,
        to_char(utc + interval '7 hours', 'YYYY-MM-DD'),
        utc + interval '7 hours' + interval '2 months' - interval '7 hours'
    FROM event_time
    WHERE store_id IS NOT NULL AND transaction_id IS NOT NULL
    ON CONFLICT ("storeId", "eventKey") DO NOTHING;
$$;

CREATE FUNCTION public.pos_project_transaction_journal_activity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    IF TG_TABLE_NAME = 'pos_transaction_lifecycle_audits' THEN
        PERFORM public.pos_emit_transaction_activity(
            NEW."storeId", NEW."transactionId",
            COALESCE(NEW."invoiceNumber", NEW."snapshot" #>> '{transaction,draftNumber}'), 'transaction',
            CASE NEW."action"::text
                WHEN 'DELETE' THEN 'transaction.deleted'
                WHEN 'UNVOID' THEN 'transaction.restored'
                ELSE 'transaction.voided'
            END,
            CASE NEW."action"::text
                WHEN 'DELETE' THEN 'Transaksi dihapus'
                WHEN 'UNVOID' THEN 'Transaksi dipulihkan'
                ELSE 'Transaksi di-void'
            END,
            NEW."actorId", NEW."actorName", 'lifecycle:' || NEW."id",
            NULL, NEW."previousStatus"::text, NULL
        );
        IF jsonb_typeof(NEW."snapshot" -> 'financialReversal') = 'object' THEN
            PERFORM public.pos_emit_transaction_activity(
                NEW."storeId", NEW."transactionId", NEW."invoiceNumber", 'payment',
                CASE WHEN NEW."action"::text = 'UNVOID' THEN 'payment.balance-restored' ELSE 'payment.balance-adjusted' END,
                CASE WHEN NEW."action"::text = 'UNVOID' THEN 'Saldo pelanggan dipulihkan' ELSE 'Saldo pelanggan disesuaikan' END,
                NEW."actorId", NEW."actorName", 'lifecycle-balance:' || NEW."id"
            );
        END IF;
    ELSIF TG_TABLE_NAME = 'pos_invoice_date_change_logs' THEN
        PERFORM public.pos_emit_transaction_activity(
            NEW."storeId", NEW."transactionId", NEW."newDocumentNumber", 'document',
            'document.invoice-date', 'Tanggal atau nomor invoice diubah',
            NEW."actorId", NEW."actorName", 'invoice-date:' || NEW."id",
            CASE WHEN NEW."oldInvoiceDate" IS DISTINCT FROM NEW."newInvoiceDate"
                THEN to_char(NEW."oldInvoiceDate" + interval '7 hours', 'DD/MM/YYYY') ||
                    ' → ' || to_char(NEW."newInvoiceDate" + interval '7 hours', 'DD/MM/YYYY')
                ELSE NULL
            END,
            NEW."oldDocumentNumber", NEW."newDocumentNumber"
        );
    ELSIF NEW."transactionId" IS NOT NULL THEN
        PERFORM public.pos_emit_transaction_activity(
            NEW."storeId", NEW."transactionId", NEW."invoiceNumber", 'production',
            CASE WHEN NEW."eventType"::text = 'PICKUP_WHATSAPP_SENT'
                THEN 'production.pickup-notified' ELSE 'production.status-changed' END,
            CASE WHEN NEW."eventType"::text = 'PICKUP_WHATSAPP_SENT'
                THEN 'Notifikasi pengambilan dikirim'
                ELSE 'Status produksi berubah' END,
            NEW."actorId", NEW."actorName", 'production:' || NEW."id",
            NULL, NEW."fromStatus"::text, NEW."toStatus"::text
        );
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pos_transaction_activity_lifecycle
AFTER INSERT ON public.pos_transaction_lifecycle_audits
FOR EACH ROW EXECUTE FUNCTION public.pos_project_transaction_journal_activity();
CREATE TRIGGER pos_transaction_activity_invoice_date
AFTER INSERT ON public.pos_invoice_date_change_logs
FOR EACH ROW EXECUTE FUNCTION public.pos_project_transaction_journal_activity();
CREATE TRIGGER pos_transaction_activity_production
AFTER INSERT ON public.pos_production_activity_logs
FOR EACH ROW EXECUTE FUNCTION public.pos_project_transaction_journal_activity();

CREATE FUNCTION public.pos_project_shipment_activity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    shipment public.pos_surat_jalan%ROWTYPE;
    parent_number text;
BEGIN
    IF TG_TABLE_NAME = 'pos_surat_jalan_receipt_revisions' THEN
        SELECT * INTO shipment FROM public.pos_surat_jalan WHERE "id" = NEW."suratJalanId";
        PERFORM public.pos_emit_transaction_activity(
            shipment."storeId", shipment."transactionId", NULL, 'dispatch',
            'dispatch.revised', 'Surat jalan direvisi', NEW."actorId", NEW."actorName",
            'shipment-revision:' || NEW."id", shipment."number"
        );
    ELSIF TG_OP = 'DELETE' THEN
        SELECT COALESCE("invoiceNumber", "draftNumber") INTO parent_number FROM public.pos_transactions
        WHERE "id" = OLD."transactionId" AND "storeId" = OLD."storeId";
        IF FOUND THEN
            PERFORM public.pos_emit_transaction_activity(
                OLD."storeId", OLD."transactionId", parent_number, 'dispatch', 'dispatch.deleted', 'Surat jalan dihapus',
                NULL, NULL, 'shipment-deleted:' || OLD."id", OLD."number"
            );
        END IF;
        RETURN OLD;
    ELSIF TG_OP = 'INSERT' THEN
        PERFORM public.pos_emit_transaction_activity(
            NEW."storeId", NEW."transactionId", NULL, 'dispatch',
            'dispatch.created', 'Surat jalan dibuat', NEW."requestedById", NEW."requestedByName",
            'shipment:' || NEW."id", NEW."number"
        );
        IF NEW."status"::text = 'CONFIRMED' THEN
            PERFORM public.pos_emit_transaction_activity(
                NEW."storeId", NEW."transactionId", NULL, 'dispatch',
                'dispatch.confirmed', 'Surat jalan disetujui', NEW."approvedById", NEW."approvedByName",
                'shipment-confirmed:' || NEW."id", NEW."number"
            );
        END IF;
    ELSE
        IF OLD."status" IS DISTINCT FROM NEW."status" THEN
            PERFORM public.pos_emit_transaction_activity(
                NEW."storeId", NEW."transactionId", NULL, 'dispatch',
                CASE WHEN OLD."status"::text = 'CANCELLED' AND NEW."status"::text IN ('PENDING', 'CONFIRMED')
                    THEN 'dispatch.restored' ELSE 'dispatch.' || lower(NEW."status"::text) END,
                CASE WHEN OLD."status"::text = 'CANCELLED' AND NEW."status"::text IN ('PENDING', 'CONFIRMED')
                    THEN 'Surat jalan dipulihkan' ELSE CASE NEW."status"::text
                    WHEN 'CONFIRMED' THEN 'Surat jalan disetujui'
                    WHEN 'CANCELLED' THEN 'Surat jalan dibatalkan'
                    WHEN 'REJECTED' THEN 'Surat jalan ditolak'
                    ELSE 'Surat jalan menunggu persetujuan'
                END END,
                CASE WHEN NEW."status"::text = 'CONFIRMED' AND OLD."status"::text <> 'CANCELLED' THEN NEW."approvedById" END,
                CASE WHEN NEW."status"::text = 'CONFIRMED' AND OLD."status"::text <> 'CANCELLED' THEN NEW."approvedByName" END,
                NULL, NEW."number", OLD."status"::text, NEW."status"::text
            );
        END IF;
        IF OLD."markingStatus" IS DISTINCT FROM NEW."markingStatus" OR OLD."markingNote" IS DISTINCT FROM NEW."markingNote" THEN
            PERFORM public.pos_emit_transaction_activity(
                NEW."storeId", NEW."transactionId", NULL, 'dispatch',
                'dispatch.marked', 'Penandaan surat jalan diperbarui', NEW."markedById", NEW."markedByName",
                NULL, NEW."number", OLD."markingStatus"::text, NEW."markingStatus"::text
            );
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pos_transaction_activity_shipment
AFTER INSERT OR UPDATE OF "status", "markingStatus", "markingNote" OR DELETE ON public.pos_surat_jalan
FOR EACH ROW EXECUTE FUNCTION public.pos_project_shipment_activity();
CREATE TRIGGER pos_transaction_activity_shipment_revision
AFTER INSERT ON public.pos_surat_jalan_receipt_revisions
FOR EACH ROW EXECUTE FUNCTION public.pos_project_shipment_activity();

CREATE FUNCTION public.pos_project_stock_activity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    stock_id text;
    transaction_id text;
    reference_invoice text;
    store_id text;
    product_name text;
BEGIN
    IF TG_TABLE_NAME = 'pos_inventory_logs' THEN
        IF NEW."transactionId" IS NULL AND NEW."sourceTransactionRef" IS NULL AND NEW."suratJalanId" IS NULL THEN
            RETURN NEW;
        END IF;
        stock_id := NEW."id";
    ELSE
        stock_id := NEW."inventoryLogId";
    END IF;

    SELECT txn."id", txn."invoiceNumber", product."storeId", product."name"
    INTO transaction_id, reference_invoice, store_id, product_name
    FROM public.pos_inventory_logs stock
    JOIN public.pos_products product ON product."id" = stock."productId"
    LEFT JOIN public.pos_surat_jalan shipment
        ON shipment."id" = stock."suratJalanId" AND shipment."storeId" = product."storeId"
    JOIN public.pos_transactions txn
        ON txn."id" = COALESCE(stock."transactionId", shipment."transactionId", stock."sourceTransactionRef")
        AND txn."storeId" = product."storeId"
    WHERE stock."id" = stock_id;

    IF transaction_id IS NULL THEN RETURN NEW; END IF;

    IF TG_TABLE_NAME = 'pos_inventory_logs' THEN
        IF TG_OP = 'INSERT' THEN
            PERFORM public.pos_emit_transaction_activity(
                store_id, transaction_id, reference_invoice, 'stock', 'stock.moved.' || lower(NEW."type"::text),
                CASE NEW."type"::text
                    WHEN 'OUT' THEN 'Stok keluar dicatat'
                    WHEN 'IN' THEN 'Stok masuk dicatat'
                    ELSE 'Penyesuaian stok dicatat'
                END,
                NEW."createdBy", NEW."person", 'inventory-log:' || stock_id,
                product_name || ' · ' || NEW."quantity"::text
            );
        ELSIF OLD."status" IS DISTINCT FROM NEW."status" THEN
            PERFORM public.pos_emit_transaction_activity(
                store_id, transaction_id, reference_invoice, 'stock', 'stock.status-changed', 'Status catatan stok berubah',
                NEW."approvedBy", NEW."approverName", NULL, product_name, OLD."status"::text, NEW."status"::text
            );
        END IF;
    ELSIF TG_TABLE_NAME = 'pos_inventory_log_verifications' THEN
        IF TG_OP = 'UPDATE' AND OLD."status" IS NOT DISTINCT FROM NEW."status" AND OLD."note" IS NOT DISTINCT FROM NEW."note" THEN
            RETURN NEW;
        END IF;
        IF TG_OP = 'INSERT' AND NEW."status"::text = 'UNVERIFIED' THEN RETURN NEW; END IF;
        PERFORM public.pos_emit_transaction_activity(
            store_id, transaction_id, reference_invoice, 'stock', 'stock.verified', 'Verifikasi catatan stok diperbarui',
            NEW."verifiedBy", NULL, NULL, product_name, NULL, NEW."status"::text
        );
    ELSE
        IF TG_OP = 'UPDATE' AND OLD."status" IS NOT DISTINCT FROM NEW."status" AND OLD."version" = NEW."version" THEN
            RETURN NEW;
        END IF;
        PERFORM public.pos_emit_transaction_activity(
            store_id, transaction_id, reference_invoice, 'stock', 'stock.correction.' || lower(NEW."status"::text),
            CASE NEW."status"::text
                WHEN 'APPROVED' THEN 'Koreksi stok disetujui'
                WHEN 'REJECTED' THEN 'Koreksi stok ditolak'
                WHEN 'CANCELLED' THEN 'Koreksi stok dibatalkan'
                ELSE 'Koreksi stok diajukan'
            END,
            COALESCE(NEW."decidedBy", NEW."requestedBy"), NULL, NULL, product_name
        );
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pos_transaction_activity_stock
AFTER INSERT OR UPDATE OF "status" ON public.pos_inventory_logs
FOR EACH ROW EXECUTE FUNCTION public.pos_project_stock_activity();
CREATE TRIGGER pos_transaction_activity_stock_verification
AFTER INSERT OR UPDATE OF "status", "note" ON public.pos_inventory_log_verifications
FOR EACH ROW EXECUTE FUNCTION public.pos_project_stock_activity();
CREATE TRIGGER pos_transaction_activity_stock_correction
AFTER INSERT OR UPDATE OF "status", "version" ON public.pos_inventory_log_correction_requests
FOR EACH ROW EXECUTE FUNCTION public.pos_project_stock_activity();

REVOKE EXECUTE ON FUNCTION public.pos_notify_transaction_activity() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.pos_purge_transaction_activities() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.pos_emit_transaction_activity(text, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.pos_project_transaction_journal_activity() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.pos_project_shipment_activity() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.pos_project_stock_activity() FROM PUBLIC;

DO $$
DECLARE
    external_role text;
BEGIN
    FOR external_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON TABLE public.pos_transaction_activities FROM %I', external_role);
        EXECUTE format('REVOKE EXECUTE ON FUNCTION public.pos_purge_transaction_activities() FROM %I', external_role);
        EXECUTE format('REVOKE EXECUTE ON FUNCTION public.pos_emit_transaction_activity(text, text, text, text, text, text, text, text, text, text, text, text) FROM %I', external_role);
    END LOOP;
END;
$$;

COMMIT;
