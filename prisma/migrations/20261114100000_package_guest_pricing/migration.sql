ALTER TABLE "packages"
ADD COLUMN "additional_guest_price" DECIMAL(12, 2);

ALTER TABLE "reservations"
ADD COLUMN "additional_guest_price" DECIMAL(12, 2),
ADD COLUMN "charged_additional_guest_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "additional_guest_subtotal" DECIMAL(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE "packages"
ADD CONSTRAINT "packages_additional_guest_price_positive"
CHECK (
  "additional_guest_price" IS NULL OR "additional_guest_price" > 0
);
