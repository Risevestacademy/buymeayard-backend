import { z } from 'zod';
import { isDeployedEnvironment } from './environment';

export const KYC_CHECKS = [
  'ID_VERIFICATION',
  'LIVENESS',
  'FACE_MATCH',
] as const;
export type KycCheck = (typeof KYC_CHECKS)[number];
const KYC_CHECKS_LIST = KYC_CHECKS.join(', ');

export function parseKycChecks(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => v.trim().toUpperCase())
    .filter(Boolean);
}

export const envSchema = z.object({
  PORT: z.coerce.number().default(8000),
  NODE_ENV: z
    .enum(['development', 'production', 'test', 'staging'])
    .default('development'),
  API_URL: z.string().url().default('http://localhost:8000'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z
    .string()
    .min(1, 'REDIS_URL is required')
    .default('redis://localhost:6379'),

  BETTER_AUTH_SECRET: z
    .string()
    .min(16, 'BETTER_AUTH_SECRET must be at least 16 characters'),
  BETTER_AUTH_URL: z.string().url().default('http://localhost:8000'),

  // Paystack is switched off for now (see InfrastructurePaymentsModule).
  // PAYSTACK_SECRET_KEY: z.string().default('sk_test_mock'),
  // PAYSTACK_PUBLIC_KEY: z.string().default('pk_test_mock'),
  // PAYSTACK_WEBHOOK_SECRET: z.string().default('webhook_secret_mock'),

  BACHS_API_KEY: z.string().default('sk_sandbox_mock'),
  BACHS_WEBHOOK_SECRET: z.string().default('webhook_secret_mock'),
  BACHS_BASE_URL: z.string().url().optional(),
  /** What Bachs charges per payout, in naira. Added to the creator's processing fee. */
  BACHS_PAYOUT_FEE: z.coerce.number().min(0).default(50),

  BREVO_API_KEY: z.string().optional(),
  // Expo push: only needed when Enhanced Push Security is on in the Expo dashboard
  EXPO_ACCESS_TOKEN: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('BuyMeAYard <buymeayard@gmail.com>'),
  SUPPORT_EMAIL: z.string().email().default('buymeayard@gmail.com'),

  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),

  POSTHOG_API_KEY: z.string().optional(),
  POSTHOG_HOST: z.string().optional(),

  PLATFORM_FEE_PERCENTAGE: z.coerce.number().min(0).max(100).default(6),
  // Bachs's card fee, charged to the supporter on top of the gift
  COLLECTION_FEE_PERCENTAGE: z.coerce.number().min(0).max(50).default(0),
  DEFAULT_CURRENCY: z.string().default('NGN'),

  CREATOR_FRONTEND_URL: z.string().url().default('http://localhost:3001'),
  // Test deployments only: where a localhost checkout return URL is sent instead
  LOCALHOST_RETURN_ORIGIN: z.string().url().optional(),

  // KYC (Didit). Set to false to switch identity verification off (staging
  // only: creators count as verified, nothing is sent to Didit). Refused in
  // production.
  KYC_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  DIDIT_API_KEY: z.string().optional(),
  DIDIT_WORKFLOW_ID: z.string().optional(),
  DIDIT_WEBHOOK_SECRET: z.string().optional(),
  DIDIT_BASE_URL: z.string().url().default('https://verification.didit.me'),
  KYC_MOBILE_CALLBACK_URL: z.string().default('buymeayard://kyc/complete'),
  KYC_MAX_SESSIONS_PER_DAY: z.coerce.number().int().min(1).default(5),
  // Unfinished sessions older than this are expired locally (returning the
  // creator to their prior outcome) so an abandoned attempt can't pin them at
  // PENDING forever.
  KYC_SESSION_TTL_MINUTES: z.coerce.number().int().min(1).default(30),
  // Checks that must each be individually Approved before a provider
  // "Approved" is accepted; otherwise the case goes to admin review.
  KYC_REQUIRED_CHECKS: z
    .string()
    .default('ID_VERIFICATION,LIVENESS,FACE_MATCH')
    .refine(
      (value) => {
        const checks = parseKycChecks(value);
        return (
          checks.length > 0 &&
          checks.every((v) => KYC_CHECKS.includes(v as KycCheck))
        );
      },
      {
        message: `must be a non-empty, comma-separated subset of ${KYC_CHECKS_LIST}`,
      },
    ),
});

// Checked against the raw environment, so variables with a development
// default (e.g. CREATOR_FRONTEND_URL -> localhost) must still be set
// explicitly in production and staging.
const PRODUCTION_REQUIRED_KEYS = [
  'BACHS_API_KEY',
  'BACHS_WEBHOOK_SECRET',
  'DIDIT_API_KEY',
  'DIDIT_WORKFLOW_ID',
  'DIDIT_WEBHOOK_SECRET',
  'CREATOR_FRONTEND_URL',
] as const;

/** Not needed when identity verification is switched off. */
const KYC_KEYS: ReadonlySet<string> = new Set([
  'DIDIT_API_KEY',
  'DIDIT_WORKFLOW_ID',
  'DIDIT_WEBHOOK_SECRET',
]);

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    throw new Error(
      `Config validation error: ${JSON.stringify(parsed.error.format(), null, 2)}`,
    );
  }

  if (parsed.data.NODE_ENV === 'production' && !parsed.data.KYC_ENABLED) {
    throw new Error(
      'Config validation error: KYC_ENABLED=false is not allowed in production',
    );
  }

  if (isDeployedEnvironment(parsed.data.NODE_ENV)) {
    const missing = PRODUCTION_REQUIRED_KEYS.filter(
      (key) => !config[key] && !(KYC_KEYS.has(key) && !parsed.data.KYC_ENABLED),
    );
    if (missing.length > 0) {
      throw new Error(
        `Config validation error: missing required variables for a deployed environment: ${missing.join(', ')}`,
      );
    }
  }

  return parsed.data;
}
