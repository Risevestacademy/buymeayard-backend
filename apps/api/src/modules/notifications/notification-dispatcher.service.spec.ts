import { NotificationDispatcherService } from './notification-dispatcher.service';
import {
  PayoutNotificationEvent,
  ContributionNotificationEvent,
  SupporterReceiptEvent,
  NewDeviceLoginEvent,
  KycNotificationEvent,
} from './events/notification.events';

describe('NotificationDispatcherService', () => {
  let service: NotificationDispatcherService;
  let push: { sendToUser: jest.Mock };
  let prisma: {
    notification: { create: jest.Mock };
    notificationPreference: { findUnique: jest.Mock; create: jest.Mock };
    user: { findUnique: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      notification: { create: jest.fn().mockResolvedValue({ id: 'notif-1' }) },
      notificationPreference: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
      user: {
        findUnique: jest.fn(),
      },
    };

    push = { sendToUser: jest.fn().mockResolvedValue(undefined) };
    service = new NotificationDispatcherService(prisma as never, push as never);
    // Mock sendEmail to avoid network calls during tests
    jest.spyOn(service, 'sendEmail').mockResolvedValue(undefined);
  });

  describe('dispatchPayoutNotification', () => {
    const payoutEvent: PayoutNotificationEvent = {
      payoutId: 'payout-123',
      creatorUserId: 'user-1',
      amount: 4500000, // ₦45,000 in kobo
      fee: 5000,
      netAmount: 4495000,
      currency: 'NGN',
      reference: 'PYT-20250925-0041',
      bankName: 'GTBank',
      accountNumberMasked: '••••4589',
    };

    function allowAll() {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        name: 'Isaac Shosanya',
        email: 'isaac@example.com',
      });
      prisma.notificationPreference.findUnique.mockResolvedValue({
        userId: 'user-1',
        inAppOnPayout: true,
        emailOnPayout: true,
      });
    }

    it('sends "Money landed" with the net amount and breakdown', async () => {
      allowAll();

      await service.dispatchPayoutNotification(payoutEvent, 'SUCCESS');

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          category: 'PAYOUT',
          type: 'PAYOUT_COMPLETED',
          title: 'Money landed',
          body: '₦44,950 has been sent to your GTBank account (••••4589).',
          actionUrl: '/dashboard/payouts?payoutId=payout-123',
        }),
      });
      const html = (service.sendEmail as jest.Mock).mock.calls[0][2];
      expect(service.sendEmail).toHaveBeenCalledWith(
        'isaac@example.com',
        'Money landed',
        expect.any(String),
      );
      expect(html).toContain('Hi Isaac,');
      expect(html).toContain('₦45,000');
      expect(html).toContain('₦50');
      expect(html).toContain('Reference: PYT-20250925-0041');
    });

    it('respects user preference when in-app and email are disabled', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        name: 'Isaac Shosanya',
        email: 'isaac@example.com',
      });
      prisma.notificationPreference.findUnique.mockResolvedValue({
        userId: 'user-1',
        inAppOnPayout: false,
        emailOnPayout: false,
      });

      await service.dispatchPayoutNotification(payoutEvent, 'SUCCESS');

      expect(prisma.notification.create).not.toHaveBeenCalled();
      expect(service.sendEmail).not.toHaveBeenCalled();
    });

    it('tells the creator the full amount was restored when a payout fails', async () => {
      allowAll();

      await service.dispatchPayoutNotification(payoutEvent, 'FAILED');

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'PAYOUT_FAILED',
          title: 'Withdrawal didn’t go through',
          body: 'Your ₦45,000 withdrawal failed. The full amount has been returned to your available balance.',
        }),
      });
      expect(service.sendEmail).toHaveBeenCalledWith(
        'isaac@example.com',
        'Withdrawal didn’t go through',
        expect.stringContaining('Amount restored'),
      );
    });

    it('sends the delayed notice with the support hint', async () => {
      allowAll();

      await service.dispatchPayoutNotification(payoutEvent, 'DELAYED');

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'PAYOUT_DELAYED',
          title: 'Payout is taking longer than usual',
          body: 'Your ₦44,950 transfer is awaiting confirmation from your bank. There’s no need to submit it again.',
        }),
      });
      expect(service.sendEmail).toHaveBeenCalledWith(
        'isaac@example.com',
        'Payout is taking longer than usual',
        expect.stringContaining('contact support with the reference below'),
      );
    });
  });

  describe('dispatchContributionNotification', () => {
    const contributionEvent: ContributionNotificationEvent = {
      supportId: 'sup-1',
      creatorUserId: 'user-1',
      supporterName: 'Chidi',
      yards: 3,
      materialName: 'Silk Cashmere',
      amount: 1500000, // 15,000 NGN
      message: 'Keep making wonderful designs!',
    };

    it('creates in-app contribution notification with yards and fabric info', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
      });
      prisma.notificationPreference.findUnique.mockResolvedValue({
        userId: 'user-1',
        inAppOnContribution: true,
        emailOnContribution: true,
      });

      await service.dispatchContributionNotification(contributionEvent);

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          category: 'CONTRIBUTION',
          type: 'CONTRIBUTION_RECEIVED',
          title: 'New contribution received!',
          body: expect.stringContaining(
            'Chidi bought 3 yards of Silk Cashmere (₦15,000)',
          ),
          actionUrl: '/dashboard/contributions',
        }),
      });
      expect(service.sendEmail).toHaveBeenCalledWith(
        'ada@example.com',
        expect.stringContaining('Chidi just supported you with 3 yards!'),
        expect.stringContaining('Keep making wonderful designs!'),
      );
    });
  });

  describe('sendSupporterReceiptEmail', () => {
    const receipt: SupporterReceiptEvent = {
      supportId: 'support-1',
      to: 'tomi@example.com',
      creatorName: 'Adeola',
      creatorSlug: 'adeola',
      materialName: 'Adire',
      yards: 2,
      thumbnailUrl: 'https://cdn/adire-lg.png',
      color: '#7F3516',
      amountPaid: 510_000,
      currency: 'NGN',
      thankYouMessage: 'Thanks a lot!',
      reference: 'ref-1',
      paidAt: new Date('2026-12-07T10:00:00Z'),
    };
    const sent = () => (service.sendEmail as jest.Mock).mock.calls[0];

    it('sends a receipt that mirrors the success screen', async () => {
      await service.sendSupporterReceiptEmail(receipt);

      const [to, subject, html] = sent();
      expect(to).toBe('tomi@example.com');
      expect(subject).toBe('Your gift to Adeola is confirmed');
      expect(html).toContain('You just made their day!');
      expect(html).toContain('A message from Adeola');
      expect(html).toContain('Adire');
      expect(html).toContain('5,100.00');
      expect(html).toContain('Thanks a lot!');
      expect(html).toContain('ref-1');
      expect(html).toContain('7 Dec 2026, 11:00');
      expect(html).toContain('tomi@example.com');
      expect(html).toContain('logo_mafsug.png');
      expect(html).toContain('https://cdn/adire-lg.png');
      expect(html).not.toContain('{{');
    });

    it('falls back to a colour swatch without a thumbnail, and ignores unsafe values', async () => {
      await service.sendSupporterReceiptEmail({
        ...receipt,
        yards: 1,
        thumbnailUrl: 'javascript:alert(1)',
        color: 'red; background: url(x)',
        thankYouMessage: '<script>alert(1)</script>',
        creatorName: null,
      });

      const html = sent()[2] as string;
      expect(html).not.toContain('<img src="javascript');
      expect(html).not.toContain('url(x)');
      expect(html).toContain('#AB491F');
      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;');
      expect(sent()[1]).toBe('Your gift to the creator is confirmed');
    });
  });

  describe('sendEmail logo', () => {
    const logo = 'logo_mafsug.png';

    it('adds the logo to an email that has none, and leaves one that has it', async () => {
      (service.sendEmail as jest.Mock).mockRestore();
      const sendMail = jest.fn().mockResolvedValue(undefined);
      (service as any).smtpTransport = { sendMail };
      delete process.env.BREVO_API_KEY;

      await service.sendEmail('a@example.com', 'Payout', '<p>Paid</p>');
      const withLogo = sendMail.mock.calls[0][0].html as string;
      expect(withLogo.startsWith('<div')).toBe(true);
      expect(withLogo).toContain(logo);
      expect(withLogo).toContain('<p>Paid</p>');

      await service.sendEmail(
        'a@example.com',
        'Receipt',
        `<img src="https://res.cloudinary.com/dymntdsp9/image/upload/v1792739782/${logo}" />`,
      );
      const again = sendMail.mock.calls[1][0].html as string;
      expect(again.split(logo)).toHaveLength(2);
    });
  });

  describe('push', () => {
    const user = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };

    it('pushes a payout with data.url and payoutId', async () => {
      prisma.user.findUnique.mockResolvedValue(user);
      prisma.notificationPreference.findUnique.mockResolvedValue({
        userId: 'user-1',
        pushOnPayout: true,
      });

      await service.dispatchPayoutNotification(
        { payoutId: 'payout-9', creatorUserId: 'user-1', amount: 100000 },
        'SUCCESS',
      );

      expect(push.sendToUser).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({
          title: 'Money landed',
          data: {
            url: '/payouts/payout-9',
            type: 'PAYOUT_COMPLETED',
            payoutId: 'payout-9',
          },
        }),
      );
    });

    it('pushes a contribution with contributionId, without the supporter note', async () => {
      prisma.user.findUnique.mockResolvedValue(user);
      prisma.notificationPreference.findUnique.mockResolvedValue({
        userId: 'user-1',
        pushOnContribution: true,
      });

      await service.dispatchContributionNotification({
        supportId: 'sup-7',
        creatorUserId: 'user-1',
        supporterName: 'Chidi',
        yards: 3,
        materialName: 'Silk',
        amount: 1500000,
        message: 'private note',
      });

      const [, payload] = push.sendToUser.mock.calls[0];
      expect(payload.data).toEqual({
        url: '/transactions/sup-7',
        type: 'CONTRIBUTION_RECEIVED',
        contributionId: 'sup-7',
      });
      expect(payload.body).not.toContain('private note');
    });

    it('does not push when the preference is off', async () => {
      prisma.user.findUnique.mockResolvedValue(user);
      prisma.notificationPreference.findUnique.mockResolvedValue({
        userId: 'user-1',
        pushOnPayout: false,
        pushOnContribution: false,
      });

      await service.dispatchPayoutNotification(
        { payoutId: 'p', creatorUserId: 'user-1', amount: 1 },
        'FAILED',
      );
      await service.dispatchContributionNotification({
        supportId: 's',
        creatorUserId: 'user-1',
        supporterName: 'X',
        yards: 1,
        materialName: 'Y',
        amount: 1,
      });

      expect(push.sendToUser).not.toHaveBeenCalled();
    });
  });

  describe('dispatchSecurityAlertNotification', () => {
    const secEvent: NewDeviceLoginEvent = {
      userId: 'user-1',
      email: 'ada@example.com',
      deviceLabel: 'Chrome on macOS',
      location: 'Lagos, Nigeria',
      ipAddress: '102.89.23.45',
      sessionId: 'sess-new',
    };

    it('creates security in-app notification and sends transactional security email', async () => {
      prisma.notificationPreference.findUnique.mockResolvedValue({
        userId: 'user-1',
        inAppOnSecurity: true,
        emailOnSecurity: true,
      });

      await service.dispatchSecurityAlertNotification(secEvent);

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          category: 'SECURITY',
          type: 'NEW_DEVICE_LOGIN',
          title: 'New sign-in detected',
          actionUrl: '/settings/security',
        }),
      });
      expect(service.sendEmail).toHaveBeenCalledWith(
        'ada@example.com',
        expect.stringContaining('New sign-in detected'),
        expect.stringContaining('Chrome on macOS'),
      );
    });
  });

  describe('dispatchKycNotification', () => {
    it('sends verified email to creator on status VERIFIED', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
      });

      const kycEvent: KycNotificationEvent = {
        creatorUserId: 'user-1',
        status: 'VERIFIED',
      };

      await service.dispatchKycNotification(kycEvent);

      expect(service.sendEmail).toHaveBeenCalledWith(
        'ada@example.com',
        expect.stringContaining('Identity Verified'),
        expect.stringContaining("You're verified!"),
      );
    });
  });
});
