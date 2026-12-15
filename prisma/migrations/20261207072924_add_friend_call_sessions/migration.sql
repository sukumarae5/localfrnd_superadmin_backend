-- CreateEnum
CREATE TYPE "friend_call_type" AS ENUM ('audio', 'video');

-- CreateEnum
CREATE TYPE "friend_call_status" AS ENUM ('ringing', 'accepted', 'rejected', 'cancelled', 'missed', 'ended');

-- CreateTable
CREATE TABLE "friend_call_sessions" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "caller_id" BIGINT NOT NULL,
    "receiver_id" BIGINT NOT NULL,
    "call_type" "friend_call_type" NOT NULL,
    "status" "friend_call_status" NOT NULL DEFAULT 'ringing',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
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
CREATE INDEX "friend_call_sessions_status_created_at_idx" ON "friend_call_sessions"("status", "created_at");

-- AddForeignKey
ALTER TABLE "friend_call_sessions" ADD CONSTRAINT "friend_call_sessions_caller_id_fkey" FOREIGN KEY ("caller_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_call_sessions" ADD CONSTRAINT "friend_call_sessions_receiver_id_fkey" FOREIGN KEY ("receiver_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
