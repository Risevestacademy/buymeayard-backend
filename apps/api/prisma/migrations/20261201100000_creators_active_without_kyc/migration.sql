-- Verification now only gates payouts, so an onboarded creator is active
-- whatever their KYC status. Lift creators held back by the old rule.
UPDATE "creator_profiles"
SET "status" = 'ACTIVE'
WHERE "status" IN ('PROFILE_CREATED', 'KYC_PENDING', 'VERIFIED');
