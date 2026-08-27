CREATE TABLE "equipment_type_images" (
    "id" UUID NOT NULL,
    "equipment_type_id" UUID NOT NULL,
    "provider_asset_id" VARCHAR(255) NOT NULL,
    "public_id" VARCHAR(500) NOT NULL,
    "secure_url" VARCHAR(2048) NOT NULL,
    "format" VARCHAR(32) NOT NULL,
    "mime_type" VARCHAR(64) NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "alt_text" VARCHAR(200),
    "position" INTEGER NOT NULL,
    "is_cover" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "equipment_type_images_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "equipment_type_images_dimensions_positive" CHECK ("width" > 0 AND "height" > 0),
    CONSTRAINT "equipment_type_images_size_bytes_positive" CHECK ("size_bytes" > 0),
    CONSTRAINT "equipment_type_images_position_nonnegative" CHECK ("position" >= 0),
    CONSTRAINT "equipment_type_images_secure_url_https" CHECK ("secure_url" LIKE 'https://%')
);

CREATE UNIQUE INDEX "equipment_type_images_provider_asset_id_key" ON "equipment_type_images"("provider_asset_id");
CREATE UNIQUE INDEX "equipment_type_images_equipment_type_id_position_key" ON "equipment_type_images"("equipment_type_id", "position");
CREATE UNIQUE INDEX "equipment_type_images_one_cover_per_equipment_type" ON "equipment_type_images"("equipment_type_id") WHERE "is_cover" = true;
CREATE INDEX "equipment_type_images_equipment_type_id_idx" ON "equipment_type_images"("equipment_type_id");

ALTER TABLE "equipment_type_images" ADD CONSTRAINT "equipment_type_images_equipment_type_id_fkey"
FOREIGN KEY ("equipment_type_id") REFERENCES "equipment_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
