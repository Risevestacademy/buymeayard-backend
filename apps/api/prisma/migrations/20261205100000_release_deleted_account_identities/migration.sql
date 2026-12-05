-- Accounts deleted before deletion started releasing the person's identity
-- still hold their email, slug and Google link, so signing in again found the
-- old, deactivated user instead of starting a new account. Release them the
-- same way the delete flow now does. Safe to run again.

DELETE FROM "auth_accounts"
WHERE "userId" IN (SELECT "id" FROM "users" WHERE "status" = 'DEACTIVATED');

DELETE FROM "sessions"
WHERE "userId" IN (SELECT "id" FROM "users" WHERE "status" = 'DEACTIVATED');

DELETE FROM "push_tokens"
WHERE "userId" IN (SELECT "id" FROM "users" WHERE "status" = 'DEACTIVATED');

DELETE FROM "creator_social_links"
WHERE "creatorId" IN (
  SELECT cp."id" FROM "creator_profiles" cp
  JOIN "users" u ON u."id" = cp."userId"
  WHERE u."status" = 'DEACTIVATED'
);

UPDATE "creator_profiles" cp
SET "slug" = 'deleted-' || cp."id",
    "creatorName" = NULL,
    "bio" = NULL,
    "avatarUrl" = NULL,
    "thankYouMessage" = NULL,
    "isPublished" = false
FROM "users" u
WHERE u."id" = cp."userId"
  AND u."status" = 'DEACTIVATED'
  AND cp."slug" NOT LIKE 'deleted-%';

UPDATE "users"
SET "email" = 'deleted+' || "id" || '@deleted.invalid',
    "emailVerified" = false,
    "name" = NULL,
    "image" = NULL
WHERE "status" = 'DEACTIVATED'
  AND "email" NOT LIKE 'deleted+%@deleted.invalid';
