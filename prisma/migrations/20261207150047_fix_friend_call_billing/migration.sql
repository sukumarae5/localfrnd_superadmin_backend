/*
  Warnings:

  - You are about to drop the `friend_calRJRingTransactionl_sessions` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[friend_call_session_id,billing_tick]` on the table `rj_ring_transactions` will be added. If there are existing duplicate values, this will fail.

*/
-- DropForeignKey
ALTER TABLE "friend_calRJRingTransactionl_sessions" DROP CONSTRAINT "friend_calRJRingTransactionl_sessions_caller_id_fkey";

-- DropForeignKey
ALTER TABLE "friend_calRJRingTransactionl_sessions" DROP CONSTRAINT "friend_calRJRingTransactionl_sessions_receiver_id_fkey";

-- DropForeignKey
ALTER TABLE "friend_calRJRingTransactionl_sessions" DROP CONSTRAINT "friend_calRJRingTransactionl_sessions_rj_id_fkey";

-- DropForeignKey
ALTER TABLE "rj_ring_transactions" DROP CONSTRAINT "rj_ring_transactions_friend_call_session_id_fkey";

-- AlterTable
ALTER TABLE "rj_ring_transactions" ADD COLUMN     "billing_tick" INTEGER;

-- DropTable
DROP TABLE "friend_calRJRingTransactionl_sessions";

-- CreateTable
CREATE TABLE "friend_call_sessions" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "caller_id" BIGINT NOT NULL,
    "receiver_id" BIGINT NOT NULL,
    "rj_id" BIGINT NOT NULL,
    "callType" "friend_call_type" NOT NULL,
    "status" "friend_call_status" NOT NULL DEFAULT 'ringing',
    "coin_rate_per_minute" INTEGER NOT NULL,
    "rj_earn_rate_per_minute" INTEGER NOT NULL,
    "coins_spent" BIGINT NOT NULL DEFAULT 0,
    "earnings_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
    "duration_secs" INTEGER,
    "end_reason" VARCHAR(50),

    CONSTRAINT "friend_call_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "friend_call_sessions_public_id_key" ON "friend_call_sessions"("public_id");

-- CreateIndex
CREATE INDEX "friend_call_sessions_caller_id_status_created_at_idx" ON "friend_call_sessions"("caller_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "friend_call_sessions_receiver_id_status_created_at_idx" ON "friend_call_sessions"("receiver_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "friend_call_sessions_rj_id_started_at_idx" ON "friend_call_sessions"("rj_id", "started_at");

-- CreateIndex
CREATE INDEX "friend_call_sessions_status_created_at_idx" ON "friend_call_sessions"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "rj_ring_transactions_friend_call_session_id_billing_tick_key" ON "rj_ring_transactions"("friend_call_session_id", "billing_tick");

-- AddForeignKey
ALTER TABLE "rj_ring_transactions" ADD CONSTRAINT "rj_ring_transactions_friend_call_session_id_fkey" FOREIGN KEY ("friend_call_session_id") REFERENCES "friend_call_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_call_sessions" ADD CONSTRAINT "friend_call_sessions_caller_id_fkey" FOREIGN KEY ("caller_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_call_sessions" ADD CONSTRAINT "friend_call_sessions_receiver_id_fkey" FOREIGN KEY ("receiver_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_call_sessions" ADD CONSTRAINT "friend_call_sessions_rj_id_fkey" FOREIGN KEY ("rj_id") REFERENCES "rjs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
