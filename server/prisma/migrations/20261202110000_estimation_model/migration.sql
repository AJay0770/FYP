-- CreateEnum
CREATE TYPE "EstimationStatus" AS ENUM ('NOT_STARTED', 'DRAFT', 'FINALIZED');

-- CreateEnum
CREATE TYPE "AreaUnit" AS ENUM ('SQFT', 'SQYD', 'MARLA', 'KANAL');

-- CreateEnum
CREATE TYPE "BuildScope" AS ENUM ('GREY_STRUCTURE', 'COMPLETE');

-- CreateEnum
CREATE TYPE "WallKind" AS ENUM ('INTERNAL', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "MasonryUnit" AS ENUM ('BRICK', 'BLOCK');

-- CreateEnum
CREATE TYPE "StructuralType" AS ENUM ('EXCAVATION', 'FOUNDATION', 'FOOTING', 'COLUMN', 'BEAM', 'SLAB', 'ROOF', 'STAIRCASE', 'OTHER');

-- CreateEnum
CREATE TYPE "PhaseType" AS ENUM ('ARCHITECTURE_PLANNING', 'GREY_STRUCTURE', 'FINISHING');

-- CreateEnum
CREATE TYPE "PhaseStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "BoqSource" AS ENUM ('MANUAL', 'RULE_GENERATED', 'IMPORTED');

-- CreateEnum
CREATE TYPE "LaborTrade" AS ENUM ('MASON', 'HELPER', 'CARPENTER', 'ELECTRICIAN', 'PLUMBER', 'PAINTER', 'STEEL_FIXER', 'TILE_INSTALLER', 'OTHER');

-- CreateEnum
CREATE TYPE "EquipmentMode" AS ENUM ('RENTAL', 'PURCHASE');

-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('TRANSPORTATION', 'LOADING_UNLOADING', 'DELIVERY', 'SITE_PREPARATION', 'UTILITIES', 'WASTE_DISPOSAL', 'MISCELLANEOUS', 'DRAWINGS', 'SOIL_TESTING', 'SURVEY', 'CONSULTATION', 'DESIGN', 'OTHER');

-- CreateEnum
CREATE TYPE "EstimateVersionStatus" AS ENUM ('DRAFT', 'FINALIZED', 'SUPERSEDED');

-- AlterTable
ALTER TABLE "material_entries" ADD COLUMN     "boqItemId" TEXT;

-- AlterTable
-- The old budgetEstimate was always typed in by a user, so it becomes the
-- Client-Assigned Budget (not the system Estimated Budget). RENAME, not
-- drop/add, so every existing value is kept.
ALTER TABLE "projects" RENAME COLUMN "budgetEstimate" TO "clientBudget";
ALTER TABLE "projects" ALTER COLUMN "clientBudget" DROP NOT NULL;
ALTER TABLE "projects" ALTER COLUMN "clientBudget" TYPE DECIMAL(16,2) USING round("clientBudget", 2);

ALTER TABLE "projects" ADD COLUMN     "benchmarkCostPerSqft" DECIMAL(14,2),
ADD COLUMN     "contingencyPct" DECIMAL(7,3) NOT NULL DEFAULT 0,
ADD COLUMN     "estimationStatus" "EstimationStatus" NOT NULL DEFAULT 'NOT_STARTED',
ADD COLUMN     "taxPct" DECIMAL(7,3) NOT NULL DEFAULT 0,
ADD COLUMN     "wizardStep" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "land_details" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "plotAreaInput" DECIMAL(14,4),
    "plotAreaUnit" "AreaUnit" NOT NULL DEFAULT 'MARLA',
    "plotAreaSqft" DECIMAL(14,3),
    "plotLengthFt" DECIMAL(10,3),
    "plotWidthFt" DECIMAL(10,3),
    "frontFt" DECIMAL(10,3),
    "backFt" DECIMAL(10,3),
    "coveredAreaSqft" DECIMAL(14,3),
    "openAreaSqft" DECIMAL(14,3),
    "numberOfFloors" INTEGER,
    "hasBasement" BOOLEAN NOT NULL DEFAULT false,
    "roofAreaSqft" DECIMAL(14,3),
    "lawnAreaSqft" DECIMAL(14,3),
    "parkingAreaSqft" DECIMAL(14,3),
    "outdoorAreaSqft" DECIMAL(14,3),
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "land_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "building_details" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "buildingType" TEXT,
    "constructionType" TEXT,
    "scope" "BuildScope" NOT NULL DEFAULT 'COMPLETE',
    "bedrooms" INTEGER NOT NULL DEFAULT 0,
    "bathrooms" INTEGER NOT NULL DEFAULT 0,
    "kitchens" INTEGER NOT NULL DEFAULT 0,
    "diningRooms" INTEGER NOT NULL DEFAULT 0,
    "livingRooms" INTEGER NOT NULL DEFAULT 0,
    "drawingRooms" INTEGER NOT NULL DEFAULT 0,
    "tvLounges" INTEGER NOT NULL DEFAULT 0,
    "storageRooms" INTEGER NOT NULL DEFAULT 0,
    "servantRooms" INTEGER NOT NULL DEFAULT 0,
    "staircases" INTEGER NOT NULL DEFAULT 0,
    "balconies" INTEGER NOT NULL DEFAULT 0,
    "terraces" INTEGER NOT NULL DEFAULT 0,
    "customSpaces" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "building_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "floors" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "areaSqft" DECIMAL(14,3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "floors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rooms" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "floorId" TEXT,
    "name" TEXT NOT NULL,
    "type" TEXT,
    "lengthFt" DECIMAL(10,3),
    "widthFt" DECIMAL(10,3),
    "heightFt" DECIMAL(10,3),
    "floorAreaSqft" DECIMAL(14,3),
    "ceilingAreaSqft" DECIMAL(14,3),
    "wallThicknessIn" DECIMAL(8,3),
    "doorCount" INTEGER NOT NULL DEFAULT 0,
    "doorWidthFt" DECIMAL(8,3),
    "doorHeightFt" DECIMAL(8,3),
    "windowCount" INTEGER NOT NULL DEFAULT 0,
    "windowWidthFt" DECIMAL(8,3),
    "windowHeightFt" DECIMAL(8,3),
    "floorFinish" TEXT,
    "wallFinish" TEXT,
    "ceilingType" TEXT,
    "flooringMaterial" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "walls" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "roomId" TEXT,
    "name" TEXT NOT NULL,
    "kind" "WallKind" NOT NULL DEFAULT 'INTERNAL',
    "masonryUnit" "MasonryUnit" NOT NULL DEFAULT 'BRICK',
    "lengthFt" DECIMAL(10,3) NOT NULL,
    "heightFt" DECIMAL(10,3) NOT NULL,
    "thicknessIn" DECIMAL(8,3) NOT NULL,
    "openingsAreaSqft" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "walls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "structural_components" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" "StructuralType" NOT NULL,
    "name" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "lengthFt" DECIMAL(10,3),
    "widthFt" DECIMAL(10,3),
    "depthFt" DECIMAL(10,3),
    "reinforcementKg" DECIMAL(14,3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "structural_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_catalog_items" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "currentPrice" DECIMAL(14,2) NOT NULL,
    "supplier" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isCustom" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "material_catalog_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_price_history" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "oldPrice" DECIMAL(14,2) NOT NULL,
    "newPrice" DECIMAL(14,2) NOT NULL,
    "reason" TEXT,
    "changedById" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_price_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_material_prices" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "catalogItemId" TEXT NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "setById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_material_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estimation_rules" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "value" DECIMAL(18,6) NOT NULL,
    "unit" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "estimation_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phases" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" "PhaseType" NOT NULL,
    "name" TEXT NOT NULL,
    "status" "PhaseStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "allocatedBudget" DECIMAL(16,2),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "phases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phase_tasks" (
    "id" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isCustom" BOOLEAN NOT NULL DEFAULT false,
    "isDone" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phase_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boq_items" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "wastagePct" DECIMAL(7,3) NOT NULL DEFAULT 0,
    "totalQuantity" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "supplier" TEXT,
    "notes" TEXT,
    "source" "BoqSource" NOT NULL DEFAULT 'MANUAL',
    "isOverridden" BOOLEAN NOT NULL DEFAULT false,
    "rateLocked" BOOLEAN NOT NULL DEFAULT false,
    "isApproximate" BOOLEAN NOT NULL DEFAULT false,
    "generationKey" TEXT,
    "catalogItemId" TEXT,
    "roomId" TEXT,
    "wallId" TEXT,
    "structuralComponentId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "boq_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labor_estimates" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "trade" "LaborTrade" NOT NULL,
    "description" TEXT,
    "workers" INTEGER NOT NULL,
    "dailyWage" DECIMAL(14,2) NOT NULL,
    "days" DECIMAL(10,2) NOT NULL,
    "total" DECIMAL(16,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "labor_estimates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_estimates" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mode" "EquipmentMode" NOT NULL DEFAULT 'RENTAL',
    "quantity" DECIMAL(10,2) NOT NULL DEFAULT 1,
    "durationDays" DECIMAL(10,2),
    "dailyRate" DECIMAL(14,2),
    "fixedPrice" DECIMAL(14,2),
    "total" DECIMAL(16,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_estimates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_items" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expense_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estimate_versions" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "EstimateVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "snapshot" JSONB NOT NULL,
    "totals" JSONB NOT NULL,
    "materialTotal" DECIMAL(16,2) NOT NULL,
    "laborTotal" DECIMAL(16,2) NOT NULL,
    "machineryTotal" DECIMAL(16,2) NOT NULL,
    "transportTotal" DECIMAL(16,2) NOT NULL,
    "otherTotal" DECIMAL(16,2) NOT NULL,
    "subtotal" DECIMAL(16,2) NOT NULL,
    "contingencyPct" DECIMAL(7,3) NOT NULL,
    "contingencyAmount" DECIMAL(16,2) NOT NULL,
    "taxPct" DECIMAL(7,3) NOT NULL,
    "taxAmount" DECIMAL(16,2) NOT NULL,
    "estimatedTotal" DECIMAL(16,2) NOT NULL,
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finalizedById" TEXT,
    "finalizedAt" TIMESTAMP(3),

    CONSTRAINT "estimate_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_budget_entries" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "amount" DECIMAL(16,2),
    "previousAmount" DECIMAL(16,2),
    "notes" TEXT,
    "setById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_budget_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "actual_expenses" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "phaseId" TEXT,
    "boqItemId" TEXT,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "quantity" DECIMAL(18,4),
    "unit" TEXT,
    "date" DATE NOT NULL,
    "vendor" TEXT,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replacesId" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "actual_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "projectId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "action" TEXT NOT NULL,
    "field" TEXT,
    "oldValue" JSONB,
    "newValue" JSONB,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "land_details_projectId_key" ON "land_details"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "building_details_projectId_key" ON "building_details"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "floors_projectId_level_key" ON "floors"("projectId", "level");

-- CreateIndex
CREATE INDEX "rooms_projectId_idx" ON "rooms"("projectId");

-- CreateIndex
CREATE INDEX "walls_projectId_idx" ON "walls"("projectId");

-- CreateIndex
CREATE INDEX "structural_components_projectId_idx" ON "structural_components"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "material_catalog_items_name_key" ON "material_catalog_items"("name");

-- CreateIndex
CREATE INDEX "material_catalog_items_category_idx" ON "material_catalog_items"("category");

-- CreateIndex
CREATE INDEX "material_price_history_itemId_changedAt_idx" ON "material_price_history"("itemId", "changedAt");

-- CreateIndex
CREATE UNIQUE INDEX "project_material_prices_projectId_catalogItemId_key" ON "project_material_prices"("projectId", "catalogItemId");

-- CreateIndex
CREATE UNIQUE INDEX "estimation_rules_key_key" ON "estimation_rules"("key");

-- CreateIndex
CREATE UNIQUE INDEX "phases_projectId_type_key" ON "phases"("projectId", "type");

-- CreateIndex
CREATE INDEX "boq_items_projectId_phaseId_idx" ON "boq_items"("projectId", "phaseId");

-- CreateIndex
CREATE UNIQUE INDEX "boq_items_projectId_generationKey_key" ON "boq_items"("projectId", "generationKey");

-- CreateIndex
CREATE INDEX "labor_estimates_projectId_idx" ON "labor_estimates"("projectId");

-- CreateIndex
CREATE INDEX "equipment_estimates_projectId_idx" ON "equipment_estimates"("projectId");

-- CreateIndex
CREATE INDEX "expense_items_projectId_idx" ON "expense_items"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "estimate_versions_projectId_versionNumber_key" ON "estimate_versions"("projectId", "versionNumber");

-- CreateIndex
CREATE INDEX "client_budget_entries_projectId_createdAt_idx" ON "client_budget_entries"("projectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "actual_expenses_replacesId_key" ON "actual_expenses"("replacesId");

-- CreateIndex
CREATE INDEX "actual_expenses_projectId_date_idx" ON "actual_expenses"("projectId", "date");

-- CreateIndex
CREATE INDEX "audit_logs_projectId_createdAt_idx" ON "audit_logs"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_idx" ON "audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "material_entries_projectId_idx" ON "material_entries"("projectId");

-- AddForeignKey
ALTER TABLE "material_entries" ADD CONSTRAINT "material_entries_boqItemId_fkey" FOREIGN KEY ("boqItemId") REFERENCES "boq_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "land_details" ADD CONSTRAINT "land_details_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "building_details" ADD CONSTRAINT "building_details_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "floors" ADD CONSTRAINT "floors_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_floorId_fkey" FOREIGN KEY ("floorId") REFERENCES "floors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "walls" ADD CONSTRAINT "walls_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "walls" ADD CONSTRAINT "walls_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "structural_components" ADD CONSTRAINT "structural_components_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_price_history" ADD CONSTRAINT "material_price_history_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "material_catalog_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_material_prices" ADD CONSTRAINT "project_material_prices_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_material_prices" ADD CONSTRAINT "project_material_prices_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "material_catalog_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "phases" ADD CONSTRAINT "phases_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "phase_tasks" ADD CONSTRAINT "phase_tasks_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "phases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_items" ADD CONSTRAINT "boq_items_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_items" ADD CONSTRAINT "boq_items_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "phases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_items" ADD CONSTRAINT "boq_items_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "material_catalog_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_items" ADD CONSTRAINT "boq_items_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_items" ADD CONSTRAINT "boq_items_wallId_fkey" FOREIGN KEY ("wallId") REFERENCES "walls"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_items" ADD CONSTRAINT "boq_items_structuralComponentId_fkey" FOREIGN KEY ("structuralComponentId") REFERENCES "structural_components"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labor_estimates" ADD CONSTRAINT "labor_estimates_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labor_estimates" ADD CONSTRAINT "labor_estimates_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "phases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_estimates" ADD CONSTRAINT "equipment_estimates_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_estimates" ADD CONSTRAINT "equipment_estimates_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "phases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_items" ADD CONSTRAINT "expense_items_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_items" ADD CONSTRAINT "expense_items_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "phases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "estimate_versions" ADD CONSTRAINT "estimate_versions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_budget_entries" ADD CONSTRAINT "client_budget_entries_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actual_expenses" ADD CONSTRAINT "actual_expenses_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actual_expenses" ADD CONSTRAINT "actual_expenses_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "phases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actual_expenses" ADD CONSTRAINT "actual_expenses_boqItemId_fkey" FOREIGN KEY ("boqItemId") REFERENCES "boq_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- ===========================================================================
-- Data: every migrated client budget gets a history row, so the budget's
-- history starts with where it came from. No-op on an empty database.
-- ===========================================================================
INSERT INTO "client_budget_entries" ("id", "projectId", "amount", "previousAmount", "notes", "setById", "createdAt")
SELECT gen_random_uuid()::text, p."id", p."clientBudget", NULL,
       'Migrated from the original project budget field', p."createdById", p."createdAt"
FROM "projects" p
WHERE p."clientBudget" IS NOT NULL;

-- ===========================================================================
-- At most one DRAFT and one FINALIZED estimate version per project.
-- ===========================================================================
CREATE UNIQUE INDEX "estimate_versions_one_draft" ON "estimate_versions" ("projectId") WHERE "status" = 'DRAFT';
CREATE UNIQUE INDEX "estimate_versions_one_finalized" ON "estimate_versions" ("projectId") WHERE "status" = 'FINALIZED';

-- ===========================================================================
-- Immutability, enforced by the database rather than trusted to app code.
-- ===========================================================================

-- A finalized/superseded estimate version is frozen. The only change allowed
-- is FINALIZED -> SUPERSEDED (when a newer revision is finalized).
CREATE OR REPLACE FUNCTION estimate_versions_guard() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'DRAFT' THEN
    IF NOT (OLD."status" = 'FINALIZED' AND NEW."status" = 'SUPERSEDED')
       OR NEW."snapshot"::text <> OLD."snapshot"::text
       OR NEW."totals"::text <> OLD."totals"::text
       OR NEW."estimatedTotal" <> OLD."estimatedTotal"
       OR NEW."subtotal" <> OLD."subtotal"
       OR NEW."contingencyPct" <> OLD."contingencyPct"
       OR NEW."taxPct" <> OLD."taxPct"
       OR NEW."versionNumber" <> OLD."versionNumber"
       OR NEW."projectId" <> OLD."projectId"
       OR NEW."finalizedAt" IS DISTINCT FROM OLD."finalizedAt" THEN
      RAISE EXCEPTION 'estimate version % is % and cannot be modified', OLD."id", OLD."status";
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER estimate_versions_immutable
BEFORE UPDATE ON "estimate_versions"
FOR EACH ROW EXECUTE FUNCTION estimate_versions_guard();

-- Price history is append-only.
CREATE OR REPLACE FUNCTION append_only_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER material_price_history_append_only
BEFORE UPDATE OR DELETE ON "material_price_history"
FOR EACH ROW EXECUTE FUNCTION append_only_guard();

-- Actual expenses are never edited in place: only the void columns may be
-- set, once. (Rows still go when their project is deleted - DELETE is not
-- guarded, so the ON DELETE CASCADE from projects keeps working.)
CREATE OR REPLACE FUNCTION actual_expenses_guard() RETURNS trigger AS $$
BEGIN
  IF OLD."voidedAt" IS NOT NULL THEN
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

CREATE TRIGGER actual_expenses_immutable
BEFORE UPDATE ON "actual_expenses"
FOR EACH ROW EXECUTE FUNCTION actual_expenses_guard();
