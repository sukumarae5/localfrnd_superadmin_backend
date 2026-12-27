-- Admin announcements, delivered into the existing in-app notification list.
ALTER TYPE "social_notification_type" ADD VALUE IF NOT EXISTS 'announcement';
ALTER TABLE "user_notifications" ALTER COLUMN "sender_id" DROP NOT NULL;

CREATE TABLE "announcements" (
    "id" BIGSERIAL NOT NULL,
    "title" VARCHAR(60) NOT NULL,
    "body" VARCHAR(190) NOT NULL,
    "audience" VARCHAR(10) NOT NULL,
    "category" VARCHAR(20) NOT NULL,
    "priority" VARCHAR(10) NOT NULL,
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "created_by" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);
