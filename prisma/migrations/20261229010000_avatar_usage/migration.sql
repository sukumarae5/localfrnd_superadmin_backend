CREATE INDEX IF NOT EXISTS "users_avatar_id_idx" ON "users"("avatar_id");

-- Repair pictures broken by earlier avatar image edits.
UPDATE "users" AS u SET "avatar_url" = a."image_url"
FROM "avatars" AS a
WHERE u."avatar_id" = a."id" AND u."is_custom_avatar" = false AND u."avatar_url" IS NOT NULL
  AND a."deleted_at" IS NULL AND u."avatar_url" <> a."image_url";
