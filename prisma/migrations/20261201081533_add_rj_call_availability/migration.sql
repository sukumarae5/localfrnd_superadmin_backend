-- AlterTable
ALTER TABLE "rjs" ADD COLUMN     "available_call_type" "call_type";

-- CreateIndex
CREATE INDEX "rjs_status_available_call_type_idx" ON "rjs"("status", "available_call_type");
