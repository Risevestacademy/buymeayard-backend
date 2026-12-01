-- Verification now only gates payouts, so an onboarded creator is active
-- whatever their KYC status. Drop the rule that tied the two together, then
-- lift creators held back by it.
ALTER TABLE "creator_profiles"
  DROP CONSTRAINT IF EXISTS "creator_profiles_active_requires_verified";

UPDATE "creator_profiles"
SET "status" = 'ACTIVE'
WHERE "status" IN ('PROFILE_CREATED', 'KYC_PENDING', 'VERIFIED');
