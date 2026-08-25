CREATE TYPE "ReservationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED');

CREATE TABLE "reservations" (
    "id" UUID NOT NULL,
    "booking_reference" VARCHAR(24) NOT NULL,
    "package_id" UUID NOT NULL,
    "package_name" VARCHAR(150) NOT NULL,
    "package_type" "PackageType" NOT NULL,
    "pricing_mode" "PackagePricingMode" NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "guest_count" INTEGER NOT NULL,
    "contact_first_name" VARCHAR(100) NOT NULL,
    "contact_last_name" VARCHAR(100) NOT NULL,
    "contact_email" VARCHAR(320) NOT NULL,
    "contact_phone" VARCHAR(30) NOT NULL,
    "special_requests" VARCHAR(2000),
    "internal_notes" VARCHAR(2000),
    "package_base_price" DECIMAL(12,2),
    "entrance_price_per_guest" DECIMAL(12,2),
    "included_guests" INTEGER,
    "charged_entrance_guest_count" INTEGER NOT NULL DEFAULT 0,
    "package_subtotal" DECIMAL(12,2) NOT NULL,
    "entrance_subtotal" DECIMAL(12,2) NOT NULL,
    "total_amount" DECIMAL(12,2) NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reservations_valid_dates" CHECK ("end_date" > "start_date"),
    CONSTRAINT "reservations_positive_guest_count" CHECK ("guest_count" > 0),
    CONSTRAINT "reservations_nonnegative_charged_guests" CHECK ("charged_entrance_guest_count" >= 0),
    CONSTRAINT "reservations_nonnegative_amounts" CHECK (
      "package_subtotal" >= 0 AND "entrance_subtotal" >= 0 AND "total_amount" >= 0
    )
);

CREATE TABLE "reservation_package_inclusions" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "text" VARCHAR(300) NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "reservation_package_inclusions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "reservation_accommodation_requirements" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "accommodation_type_id" UUID NOT NULL,
    "accommodation_type_name" VARCHAR(100) NOT NULL,
    "max_guests_per_unit" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "reservation_accommodation_requirements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reservation_requirement_positive_values" CHECK (
      "max_guests_per_unit" > 0 AND "quantity" > 0
    )
);

CREATE UNIQUE INDEX "reservations_booking_reference_key" ON "reservations"("booking_reference");
CREATE INDEX "reservations_package_id_idx" ON "reservations"("package_id");
CREATE INDEX "reservations_status_start_date_end_date_idx" ON "reservations"("status", "start_date", "end_date");
CREATE INDEX "reservations_contact_email_created_at_idx" ON "reservations"("contact_email", "created_at");
CREATE UNIQUE INDEX "reservation_package_inclusions_reservation_id_position_key" ON "reservation_package_inclusions"("reservation_id", "position");
CREATE UNIQUE INDEX "reservation_accommodation_requirements_reservation_id_accommodation_type_id_key" ON "reservation_accommodation_requirements"("reservation_id", "accommodation_type_id");
CREATE INDEX "reservation_accommodation_requirements_accommodation_type_id_idx" ON "reservation_accommodation_requirements"("accommodation_type_id");

ALTER TABLE "reservations"
ADD CONSTRAINT "reservations_package_id_fkey"
FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "reservation_package_inclusions"
ADD CONSTRAINT "reservation_package_inclusions_reservation_id_fkey"
FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "reservation_accommodation_requirements"
ADD CONSTRAINT "reservation_accommodation_requirements_reservation_id_fkey"
FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "reservation_accommodation_requirements"
ADD CONSTRAINT "reservation_accommodation_requirements_accommodation_type_id_fkey"
FOREIGN KEY ("accommodation_type_id") REFERENCES "accommodation_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
