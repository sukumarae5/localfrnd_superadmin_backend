-- CreateEnum
CREATE TYPE "status_type" AS ENUM ('image', 'video', 'text');

-- CreateTable
CREATE TABLE "statuses" (
    "id" BIGSERIAL NOT NULL,
    "public_id" UUID NOT NULL,
    "user_id" BIGINT NOT NULL,
    "type" "status_type" NOT NULL,
    "media_public_id" VARCHAR(255),
    "media_resource_type" VARCHAR(20),
    "media_mime_type" VARCHAR(150),
    "media_size" BIGINT,
    "duration" INTEGER,
    "caption" VARCHAR(700),
    "text_content" VARCHAR(700),
    "background_color" VARCHAR(9),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "statuses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "status_views" (
    "id" BIGSERIAL NOT NULL,
    "status_id" BIGINT NOT NULL,
    "viewer_id" BIGINT NOT NULL,
    "viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "status_views_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "statuses_public_id_key" ON "statuses"("public_id");

-- CreateIndex
CREATE INDEX "statuses_user_id_expires_at_idx" ON "statuses"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "statuses_expires_at_idx" ON "statuses"("expires_at");

-- CreateIndex
CREATE INDEX "status_views_viewer_id_idx" ON "status_views"("viewer_id");

-- CreateIndex
CREATE INDEX "status_views_status_id_viewed_at_idx" ON "status_views"("status_id", "viewed_at");

-- CreateIndex
CREATE UNIQUE INDEX "status_views_status_id_viewer_id_key" ON "status_views"("status_id", "viewer_id");

-- AddForeignKey
ALTER TABLE "statuses" ADD CONSTRAINT "statuses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_views" ADD CONSTRAINT "status_views_status_id_fkey" FOREIGN KEY ("status_id") REFERENCES "statuses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_views" ADD CONSTRAINT "status_views_viewer_id_fkey" FOREIGN KEY ("viewer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
