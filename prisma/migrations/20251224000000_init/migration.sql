-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'SERVICE_PROVIDER');

-- CreateEnum
CREATE TYPE "ProviderAvailability" AS ENUM ('AVAILABLE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "availability" "ProviderAvailability",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_requests" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "assigned_provider_id" UUID,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "pickup_latitude" DECIMAL(9,6) NOT NULL,
    "pickup_longitude" DECIMAL(9,6) NOT NULL,
    "destination_latitude" DECIMAL(9,6) NOT NULL,
    "destination_longitude" DECIMAL(9,6) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "service_requests_customer_id_idx" ON "service_requests"("customer_id");

-- CreateIndex
CREATE INDEX "service_requests_assigned_provider_id_idx" ON "service_requests"("assigned_provider_id");

-- CreateIndex
CREATE INDEX "service_requests_status_idx" ON "service_requests"("status");

-- AddForeignKey
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_assigned_provider_id_fkey" FOREIGN KEY ("assigned_provider_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Role integrity: providers must have availability; customers must not.
ALTER TABLE "users"
  ADD CONSTRAINT "users_role_availability_consistency"
  CHECK (
    ("role" = 'SERVICE_PROVIDER' AND "availability" IS NOT NULL)
    OR
    ("role" = 'CUSTOMER' AND "availability" IS NULL)
  );

-- Coordinate ranges
ALTER TABLE "service_requests"
  ADD CONSTRAINT "service_requests_pickup_latitude_range"
  CHECK ("pickup_latitude" BETWEEN -90 AND 90);

ALTER TABLE "service_requests"
  ADD CONSTRAINT "service_requests_pickup_longitude_range"
  CHECK ("pickup_longitude" BETWEEN -180 AND 180);

ALTER TABLE "service_requests"
  ADD CONSTRAINT "service_requests_destination_latitude_range"
  CHECK ("destination_latitude" BETWEEN -90 AND 90);

ALTER TABLE "service_requests"
  ADD CONSTRAINT "service_requests_destination_longitude_range"
  CHECK ("destination_longitude" BETWEEN -180 AND 180);

-- Assignment integrity at the database level:
-- pending/cancelled requests have no provider; accepted/completed requests always have one.
ALTER TABLE "service_requests"
  ADD CONSTRAINT "service_requests_assignment_consistency"
  CHECK (
    ("status" IN ('PENDING', 'CANCELLED') AND "assigned_provider_id" IS NULL)
    OR
    ("status" IN ('ACCEPTED', 'COMPLETED') AND "assigned_provider_id" IS NOT NULL)
  );

-- A provider may hold at most one ACCEPTED request at a time.
-- This unique partial index is the last line of defense if two accepts race.
CREATE UNIQUE INDEX "service_requests_one_active_assignment_per_provider"
ON "service_requests" ("assigned_provider_id")
WHERE "status" = 'ACCEPTED' AND "assigned_provider_id" IS NOT NULL;
