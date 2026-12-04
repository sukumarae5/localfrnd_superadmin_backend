/*
  Warnings:

  - A unique constraint covering the columns `[actor_type,actor_id,reward_key]` on the table `reward_ledger` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "friendship_history_action" AS ENUM ('request_sent', 'request_accepted', 'request_rejected', 'request_cancelled', 'friendship_ended', 'request_resent');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "friendship_status" ADD VALUE 'rejected';
ALTER TYPE "friendship_status" ADD VALUE 'cancelled';
ALTER TYPE "friendship_status" ADD VALUE 'ended';

-- DropIndex
DROP INDEX "friendships_status_idx";

-- AlterTable
-- Add columns first without a default so existing rows can be backfilled correctly
ALTER TABLE "friendships"
ADD COLUMN "requested_at" TIMESTAMP(3),
ADD COLUMN "responded_at" TIMESTAMP(3);

-- Preserve the original creation time for existing friendship requests
UPDATE "friendships"
SET "requested_at" = "created_at"
WHERE "requested_at" IS NULL;

-- Existing non-pending friendships already have an update/response time
UPDATE "friendships"
SET "responded_at" = "updated_at"
WHERE "status" <> 'pending'
  AND "responded_at" IS NULL;

-- Apply the default and NOT NULL constraint after backfilling
ALTER TABLE "friendships"
ALTER COLUMN "requested_at" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "requested_at" SET NOT NULL;

-- CreateTable
CREATE TABLE "friendship_history" (
    "id" BIGSERIAL NOT NULL,
    "friendship_id" BIGINT NOT NULL,
    "request_public_id" UUID NOT NULL,
    "action" "friendship_history_action" NOT NULL,
    "actor_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friendship_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "friendship_history_friendship_id_created_at_idx" ON "friendship_history"("friendship_id", "created_at");

-- CreateIndex
CREATE INDEX "friendship_history_actor_id_created_at_idx" ON "friendship_history"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "friendship_history_request_public_id_idx" ON "friendship_history"("request_public_id");

-- CreateIndex
CREATE INDEX "friendships_user_id_1_status_idx" ON "friendships"("user_id_1", "status");

-- CreateIndex
CREATE INDEX "friendships_user_id_2_status_idx" ON "friendships"("user_id_2", "status");

-- CreateIndex
CREATE INDEX "friendships_requested_by_status_idx" ON "friendships"("requested_by", "status");

-- CreateIndex
CREATE UNIQUE INDEX "reward_ledger_actor_type_actor_id_reward_key_key" ON "reward_ledger"("actor_type", "actor_id", "reward_key");

-- AddForeignKey
ALTER TABLE "friendship_history" ADD CONSTRAINT "friendship_history_friendship_id_fkey" FOREIGN KEY ("friendship_id") REFERENCES "friendships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friendship_history" ADD CONSTRAINT "friendship_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
