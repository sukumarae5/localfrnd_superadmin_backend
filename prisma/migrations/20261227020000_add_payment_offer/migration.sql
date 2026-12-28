-- The coupon benefit is fixed when the order is created and applied when payment is confirmed.
ALTER TABLE "payments" ADD COLUMN "offer_id" BIGINT;
ALTER TABLE "payments" ADD COLUMN "offer_bonus_coins" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "payments" ADD COLUMN "offer_discount" DECIMAL(10,2) NOT NULL DEFAULT 0;
