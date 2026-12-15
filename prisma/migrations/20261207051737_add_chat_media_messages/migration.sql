-- CreateEnum
CREATE TYPE "chat_message_type" AS ENUM ('text', 'image', 'video', 'audio', 'file');

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "duration" INTEGER,
ADD COLUMN     "media_format" VARCHAR(50),
ADD COLUMN     "media_mime_type" VARCHAR(150),
ADD COLUMN     "media_name" VARCHAR(255),
ADD COLUMN     "media_public_id" VARCHAR(255),
ADD COLUMN     "media_resource_type" VARCHAR(20),
ADD COLUMN     "media_size" BIGINT,
ADD COLUMN     "media_url" TEXT,
ADD COLUMN     "message_type" "chat_message_type" NOT NULL DEFAULT 'text',
ALTER COLUMN "content" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "messages_sender_id_sent_at_idx" ON "messages"("sender_id", "sent_at");
