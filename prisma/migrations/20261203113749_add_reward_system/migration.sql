-- CreateTable
CREATE TABLE "user_reward_claims" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "reward_key" TEXT NOT NULL,
    "coins" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_reward_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rj_reward_claims" (
    "id" BIGSERIAL NOT NULL,
    "rj_id" BIGINT NOT NULL,
    "reward_key" TEXT NOT NULL,
    "rings" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rj_reward_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reward_ledger" (
    "id" BIGSERIAL NOT NULL,
    "actor_type" TEXT NOT NULL,
    "actor_id" BIGINT NOT NULL,
    "reward_key" TEXT NOT NULL,
    "reward_type" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reward_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_reward_claims_user_id_created_at_idx" ON "user_reward_claims"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "user_reward_claims_user_id_reward_key_key" ON "user_reward_claims"("user_id", "reward_key");

-- CreateIndex
CREATE INDEX "rj_reward_claims_rj_id_created_at_idx" ON "rj_reward_claims"("rj_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "rj_reward_claims_rj_id_reward_key_key" ON "rj_reward_claims"("rj_id", "reward_key");

-- CreateIndex
CREATE INDEX "reward_ledger_actor_type_actor_id_created_at_idx" ON "reward_ledger"("actor_type", "actor_id", "created_at");
