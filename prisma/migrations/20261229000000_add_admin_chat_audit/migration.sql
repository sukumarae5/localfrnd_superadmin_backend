CREATE TABLE "admin_chat_audits" (
  "id" BIGSERIAL PRIMARY KEY,
  "admin_id" BIGINT NOT NULL,
  "conversation_id" BIGINT NOT NULL,
  "reason" VARCHAR(300) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "admin_chat_audits_conversation_id_idx" ON "admin_chat_audits"("conversation_id");
