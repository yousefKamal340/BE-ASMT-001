-- AlterTable
ALTER TABLE "users"
  ADD COLUMN "last_latitude" DECIMAL(9,6),
  ADD COLUMN "last_longitude" DECIMAL(9,6);

ALTER TABLE "users"
  ADD CONSTRAINT "users_last_latitude_range"
  CHECK ("last_latitude" IS NULL OR "last_latitude" BETWEEN -90 AND 90);

ALTER TABLE "users"
  ADD CONSTRAINT "users_last_longitude_range"
  CHECK ("last_longitude" IS NULL OR "last_longitude" BETWEEN -180 AND 180);

ALTER TABLE "users"
  ADD CONSTRAINT "users_location_pair"
  CHECK (
    ("last_latitude" IS NULL AND "last_longitude" IS NULL)
    OR
    ("last_latitude" IS NOT NULL AND "last_longitude" IS NOT NULL)
  );

CREATE INDEX "users_provider_availability_idx"
ON "users" ("role", "availability");
