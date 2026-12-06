import { DashboardContributionMaterialDto } from '../../creators/dto/creator-dashboard.dto';
/** Sent once per confirmed status change, as in the Payout notifications design. */
export const PAYOUT_EVENTS = {
  SUCCESS: 'payout.success',
  FAILED: 'payout.failed',
  DELAYED: 'payout.delayed',
} as const;

export interface PayoutNotificationEvent {
  payoutId: string;
  creatorUserId: string;
  amount: number;
  fee?: number;
  netAmount?: number;
  currency?: string;
  reference?: string;
  bankName?: string;
  accountNumberMasked?: string;
  failureReason?: string;
}

export const CONTRIBUTION_EVENTS = {
  RECEIVED: 'contribution.received',
  /** A paid gift: the receipt email to the supporter */
  RECEIPT: 'contribution.receipt',
} as const;

export interface SupporterReceiptEvent {
  supportId: string;
  /** The supporter's own email, always sent to even for anonymous gifts */
  to: string;
  creatorName: string | null;
  creatorSlug: string;
  materialName: string;
  yards: number;
  thumbnailUrl?: string | null;
  color?: string | null;
  /** What the supporter paid, in minor units of `currency` */
  amountPaid: number;
  currency: string;
  thankYouMessage: string;
  reference: string;
  paidAt: Date;
}

export interface ContributionNotificationEvent {
  supportId: string;
  creatorUserId: string;
  supporterName: string;
  supporterEmail?: string;
  yards: number;
  materialName: string;
  /** Same shape as the dashboard's contribution `material` */
  material?: DashboardContributionMaterialDto | null;
  amount: number;
  message?: string | null;
}

export const NOTIFICATION_SECURITY_EVENTS = {
  NEW_DEVICE_LOGIN: 'user.new_device_login',
} as const;

export interface NewDeviceLoginEvent {
  userId: string;
  email: string;
  deviceLabel: string;
  location: string;
  ipAddress?: string;
  sessionId?: string;
}

export const KYC_NOTIFICATION_EVENTS = {
  STATUS_CHANGED: 'kyc.status_changed',
} as const;

export interface KycNotificationEvent {
  creatorUserId: string;
  status: 'VERIFIED' | 'NEEDS_ATTENTION' | 'REJECTED';
  rejectionReason?: string | null;
  verifiedAt?: Date;
}
