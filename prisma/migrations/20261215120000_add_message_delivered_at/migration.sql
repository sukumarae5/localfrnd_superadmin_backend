-- Message delivery receipts (WhatsApp-style double grey tick).
-- Read state is unchanged and keeps living in "message_reads".

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "delivered_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "messages_conversation_id_delivered_at_idx" ON "messages"("conversation_id", "delivered_at");

-- Backfill: a message that was already read was necessarily delivered.
-- Unread legacy messages stay NULL and are marked delivered the next time the
-- receiver's socket connects, so no tick is ever shown that did not happen.
UPDATE "messages" AS m
SET "delivered_at" = r."first_read_at"
FROM (
  SELECT "message_id", MIN("read_at") AS "first_read_at"
  FROM "message_reads"
  GROUP BY "message_id"
) AS r
WHERE r."message_id" = m."id"
  AND m."delivered_at" IS NULL;
