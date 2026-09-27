-- Reconcile databases that were created from an earlier generated version of
-- the payment/housekeeping migrations. The changes are metadata-only except
-- for removing a temporary backfill default; no rows are deleted or changed.

ALTER TABLE "booking_payment_requests"
  ALTER COLUMN "downpayment_percentage" DROP DEFAULT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movements'
      AND c.conname = 'housekeeping_material_movements_housekeeping_task_id_fkey'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movements'
      AND c.conname = 'housekeeping_material_movements_task_fkey'
  ) THEN
    ALTER TABLE "housekeeping_material_movements"
      RENAME CONSTRAINT "housekeeping_material_movements_housekeeping_task_id_fkey"
      TO "housekeeping_material_movements_task_fkey";
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movements'
      AND c.conname = 'housekeeping_material_movements_source_movement_id_fkey'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movements'
      AND c.conname = 'housekeeping_material_movements_source_fkey'
  ) THEN
    ALTER TABLE "housekeeping_material_movements"
      RENAME CONSTRAINT "housekeeping_material_movements_source_movement_id_fkey"
      TO "housekeeping_material_movements_source_fkey";
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movements'
      AND c.conname = 'housekeeping_material_movements_created_by_user_id_fkey'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movements'
      AND c.conname = 'housekeeping_material_movements_actor_fkey'
  ) THEN
    ALTER TABLE "housekeeping_material_movements"
      RENAME CONSTRAINT "housekeeping_material_movements_created_by_user_id_fkey"
      TO "housekeeping_material_movements_actor_fkey";
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movement_lines'
      AND c.conname = 'housekeeping_material_movement_lines_movement_id_fkey'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movement_lines'
      AND c.conname = 'housekeeping_material_movement_lines_movement_fkey'
  ) THEN
    ALTER TABLE "housekeeping_material_movement_lines"
      RENAME CONSTRAINT "housekeeping_material_movement_lines_movement_id_fkey"
      TO "housekeeping_material_movement_lines_movement_fkey";
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movement_lines'
      AND c.conname = 'housekeeping_material_movement_lines_material_id_fkey'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'housekeeping_material_movement_lines'
      AND c.conname = 'housekeeping_material_movement_lines_material_fkey'
  ) THEN
    ALTER TABLE "housekeeping_material_movement_lines"
      RENAME CONSTRAINT "housekeeping_material_movement_lines_material_id_fkey"
      TO "housekeeping_material_movement_lines_material_fkey";
  END IF;
END
$$;

DO $$
BEGIN
  IF to_regclass('public.housekeeping_material_movements_housekeeping_task_id_create_idx') IS NOT NULL
     AND to_regclass('public.housekeeping_material_movements_task_created_at_idx') IS NULL THEN
    ALTER INDEX "housekeeping_material_movements_housekeeping_task_id_create_idx"
      RENAME TO "housekeeping_material_movements_task_created_at_idx";
  END IF;

  IF to_regclass('public.housekeeping_material_movements_created_by_user_id_created__idx') IS NOT NULL
     AND to_regclass('public.housekeeping_material_movements_actor_created_at_idx') IS NULL THEN
    ALTER INDEX "housekeeping_material_movements_created_by_user_id_created__idx"
      RENAME TO "housekeeping_material_movements_actor_created_at_idx";
  END IF;

  IF to_regclass('public.housekeeping_material_movements_source_movement_id_idx') IS NOT NULL
     AND to_regclass('public.housekeeping_material_movements_source_idx') IS NULL THEN
    ALTER INDEX "housekeeping_material_movements_source_movement_id_idx"
      RENAME TO "housekeeping_material_movements_source_idx";
  END IF;

  IF to_regclass('public.housekeeping_material_movement_lines_movement_id_material_i_key') IS NOT NULL
     AND to_regclass('public.housekeeping_material_movement_lines_movement_id_material_id_ke') IS NULL THEN
    ALTER INDEX "housekeeping_material_movement_lines_movement_id_material_i_key"
      RENAME TO "housekeeping_material_movement_lines_movement_id_material_id_ke";
  END IF;
END
$$;
