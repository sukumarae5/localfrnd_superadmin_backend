-- Preserve CoinPackage history while allowing Payment to reference a Recharge Plan.
ALTER TABLE "payments"
  ADD COLUMN "recharge_plan_id" SMALLINT;

CREATE INDEX "payments_recharge_plan_id_idx"
  ON "payments"("recharge_plan_id");

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_recharge_plan_id_fkey"
  FOREIGN KEY ("recharge_plan_id") REFERENCES "subscription_plans"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
