CREATE TABLE "rj_pan_kyc" (
    "id" BIGSERIAL NOT NULL,
    "rj_id" BIGINT NOT NULL,
    "pan_encrypted" TEXT NOT NULL,
    "pan_hash" VARCHAR(64) NOT NULL,
    "pan_last4" VARCHAR(4) NOT NULL,
    "name_as_per_pan" VARCHAR(100) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'pending',
    "rejection_reason" TEXT,
    "reviewed_by" BIGINT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "rj_pan_kyc_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rj_pan_kyc_rj_id_key" ON "rj_pan_kyc"("rj_id");
CREATE UNIQUE INDEX "rj_pan_kyc_pan_hash_key" ON "rj_pan_kyc"("pan_hash");
CREATE INDEX "rj_pan_kyc_status_idx" ON "rj_pan_kyc"("status");
ALTER TABLE "rj_pan_kyc" ADD CONSTRAINT "rj_pan_kyc_rj_id_fkey" FOREIGN KEY ("rj_id") REFERENCES "rjs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
