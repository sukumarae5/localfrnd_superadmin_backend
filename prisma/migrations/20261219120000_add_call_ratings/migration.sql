-- Post-call star ratings (both directions, normal + friend calls)

-- CreateEnum
CREATE TYPE "call_rating_session_type" AS ENUM ('normal', 'friend');

-- CreateTable
CREATE TABLE "call_ratings" (
    "id" BIGSERIAL NOT NULL,
    "session_type" "call_rating_session_type" NOT NULL,
    "session_id" BIGINT NOT NULL,
    "rater_id" BIGINT NOT NULL,
    "ratee_id" BIGINT NOT NULL,
    "rating" SMALLINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "call_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "call_ratings_ratee_id_created_at_idx" ON "call_ratings"("ratee_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_call_rating_once" ON "call_ratings"("session_type", "session_id", "rater_id");

-- AddForeignKey
ALTER TABLE "call_ratings" ADD CONSTRAINT "call_ratings_rater_id_fkey" FOREIGN KEY ("rater_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_ratings" ADD CONSTRAINT "call_ratings_ratee_id_fkey" FOREIGN KEY ("ratee_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
