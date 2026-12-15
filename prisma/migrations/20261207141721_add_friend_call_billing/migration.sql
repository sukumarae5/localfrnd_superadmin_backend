/*
  Warnings:

  - You are about to drop the `friend_call_sessions` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "friend_call_sessions" DROP CONSTRAINT "friend_call_sessions_caller_id_fkey";

-- DropForeignKey
ALTER TABLE "friend_call_sessions" DROP CONSTRAINT "friend_call_sessions_receiver_id_fkey";

-- AlterTable
ALTER TABLE "rj_ring_transactions" ADD COLUMN     "friend_call_session_id" BIGINT;

-- DropTable
DROP TABLE "friend_call_sessions";

-- CreateTable
CREATE TABLE "friend_calRJRingTransactionl_sessions" (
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

    CONSTRAINT "friend_calRJRingTransactionl_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "friend_calRJRingTransactionl_sessions_public_id_key" ON "friend_calRJRingTransactionl_sessions"("public_id");

-- CreateIndex
CREATE INDEX "friend_calRJRingTransactionl_sessions_caller_id_status_crea_idx" ON "friend_calRJRingTransactionl_sessions"("caller_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "friend_calRJRingTransactionl_sessions_receiver_id_status_cr_idx" ON "friend_calRJRingTransactionl_sessions"("receiver_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "friend_calRJRingTransactionl_sessions_rj_id_started_at_idx" ON "friend_calRJRingTransactionl_sessions"("rj_id", "started_at");

-- CreateIndex
CREATE INDEX "friend_calRJRingTransactionl_sessions_status_created_at_idx" ON "friend_calRJRingTransactionl_sessions"("status", "created_at");

-- CreateIndex
CREATE INDEX "rj_ring_transactions_friend_call_session_id_idx" ON "rj_ring_transactions"("friend_call_session_id");

-- AddForeignKey
ALTER TABLE "rj_ring_transactions" ADD CONSTRAINT "rj_ring_transactions_friend_call_session_id_fkey" FOREIGN KEY ("friend_call_session_id") REFERENCES "friend_calRJRingTransactionl_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_calRJRingTransactionl_sessions" ADD CONSTRAINT "friend_calRJRingTransactionl_sessions_caller_id_fkey" FOREIGN KEY ("caller_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_calRJRingTransactionl_sessions" ADD CONSTRAINT "friend_calRJRingTransactionl_sessions_receiver_id_fkey" FOREIGN KEY ("receiver_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_calRJRingTransactionl_sessions" ADD CONSTRAINT "friend_calRJRingTransactionl_sessions_rj_id_fkey" FOREIGN KEY ("rj_id") REFERENCES "rjs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
