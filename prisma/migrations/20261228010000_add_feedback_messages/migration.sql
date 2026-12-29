-- Replies on support requests. admin_id is empty for messages written by the user.
CREATE TABLE "feedback_messages" (
    "id" BIGSERIAL NOT NULL,
    "feedback_id" BIGINT NOT NULL,
    "admin_id" BIGINT,
    "body" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedback_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "feedback_messages_feedback_id_fkey" FOREIGN KEY ("feedback_id") REFERENCES "user_feedback"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "feedback_messages_feedback_id_idx" ON "feedback_messages"("feedback_id");
