-- ===========================================================================
-- 1. Actual expenses: let foreign keys clear a deleted phase / BOQ line on
--    voided rows too.
--
-- The original guard rejected ANY update to a voided row. But phaseId and
-- boqItemId are ON DELETE SET NULL, and Postgres implements that as an UPDATE
-- on the referencing rows - including voided history rows (every edit leaves
-- one, still pointing at the same BOQ line). So deleting a BOQ line (or phase)
-- that ever had an edited/removed expense failed with
-- "actual expense ... is void and cannot be modified" (an HTTP 500).
--
-- The only change now allowed on a void row is exactly that: phaseId and/or
-- boqItemId going to NULL with every other column unchanged. Everything else
-- about the immutability rules is the same.
-- ===========================================================================
CREATE OR REPLACE FUNCTION actual_expenses_guard() RETURNS trigger AS $$
BEGIN
  IF OLD."voidedAt" IS NOT NULL THEN
    IF (to_jsonb(NEW) - 'phaseId' - 'boqItemId') = (to_jsonb(OLD) - 'phaseId' - 'boqItemId')
       AND (NEW."phaseId" IS NOT DISTINCT FROM OLD."phaseId" OR NEW."phaseId" IS NULL)
       AND (NEW."boqItemId" IS NOT DISTINCT FROM OLD."boqItemId" OR NEW."boqItemId" IS NULL) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'actual expense % is void and cannot be modified', OLD."id";
  END IF;
  IF (to_jsonb(NEW) - 'voidedAt' - 'voidedById' - 'voidReason' - 'phaseId' - 'boqItemId')
     <> (to_jsonb(OLD) - 'voidedAt' - 'voidedById' - 'voidReason' - 'phaseId' - 'boqItemId')
     OR (NEW."phaseId" IS DISTINCT FROM OLD."phaseId" AND NEW."phaseId" IS NOT NULL)
     OR (NEW."boqItemId" IS DISTINCT FROM OLD."boqItemId" AND NEW."boqItemId" IS NOT NULL) THEN
    RAISE EXCEPTION 'actual expense % cannot be edited in place; void it and record a replacement', OLD."id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ===========================================================================
-- 2. Subscriptions: keep an unpaid checkout separate from the paid plan.
--
-- Checkout used to overwrite `plan` straight away, so an admin on an ACTIVE
-- BASIC plan who merely *started* an ENTERPRISE checkout got ENTERPRISE limits
-- without paying, and a failed/cancelled payment callback then set the whole
-- (paid) subscription to EXPIRED. The requested plan and its order reference
-- now wait here until the payment webhook confirms them.
-- ===========================================================================
ALTER TABLE "subscriptions" ADD COLUMN "pendingPlan" "Plan";
ALTER TABLE "subscriptions" ADD COLUMN "pendingReference" TEXT;
CREATE UNIQUE INDEX "subscriptions_pendingReference_key" ON "subscriptions"("pendingReference");
