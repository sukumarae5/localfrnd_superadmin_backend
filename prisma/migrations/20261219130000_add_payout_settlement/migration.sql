-- AlterEnum
ALTER TYPE "rj_wallet_txn_type" ADD VALUE 'withdrawal_refund';

-- AlterTable
ALTER TABLE "rj_payouts" ADD COLUMN     "completed_by" BIGINT,
ADD COLUMN     "failed_at" TIMESTAMP(3),
ADD COLUMN     "failure_reason" TEXT,
ADD COLUMN     "payment_reference" VARCHAR(100);

-- CreateIndex
CREATE INDEX "rj_payouts_payment_reference_idx" ON "rj_payouts"("payment_reference");

-- AddForeignKey
ALTER TABLE "rj_payouts" ADD CONSTRAINT "rj_payouts_completed_by_fkey" FOREIGN KEY ("completed_by") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
