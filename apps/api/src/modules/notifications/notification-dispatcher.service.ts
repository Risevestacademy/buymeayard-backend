import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { PushService } from '../push-notifications/push.service';
import * as nodemailer from 'nodemailer';
import { renderEmailTemplate } from '../auth/email-templates/render-email-template';
import {
  PayoutNotificationEvent,
  ContributionNotificationEvent,
  SupporterReceiptEvent,
  NewDeviceLoginEvent,
  KycNotificationEvent,
} from './events/notification.events';

/** Minor units of a currency as text, e.g. 500000 NGN -> ₦5,000.00. */
function formatMoney(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency,
    }).format(minor / 100);
  } catch {
    return `${currency} ${(minor / 100).toLocaleString()}`;
  }
}

@Injectable()
export class NotificationDispatcherService {
  private readonly logger = new Logger(NotificationDispatcherService.name);
  private smtpTransport: nodemailer.Transporter;
  private readonly emailFrom: string;
  private readonly frontendUrl: string;
  /** Absolute URL, because email clients can't load a path. */
  private readonly logoUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {
    this.emailFrom =
      process.env.EMAIL_FROM || 'BuyMeAYard <buymeayard@gmail.com>';
    this.logoUrl =
      process.env.EMAIL_LOGO_URL ||
      'https://res.cloudinary.com/dymntdsp9/image/upload/v1792739782/logo_mafsug.png';
    this.frontendUrl =
      process.env.CREATOR_FRONTEND_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:3000';

    const smtpPort = parseInt(process.env.SMTP_PORT || '587');
    this.smtpTransport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
      port: smtpPort,
      secure: smtpPort === 465,
      connectionTimeout: 5000,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }

  async sendCreatorWelcomeEmail(to: string, name?: string): Promise<void> {
    const html = renderEmailTemplate('welcome', {
      name: name || 'there',
      logoUrl: this.logoUrl,
      appUrl: this.frontendUrl,
      dashboardUrl: `${this.frontendUrl}/dashboard`,
    });
    await this.sendEmail(to, 'Welcome to BuyMeAYard', html);
  }

  /**
   * The supporter's receipt, laid out like the success screen: the gift, the
   * amount paid and the creator's thank-you note.
   */
  async sendSupporterReceiptEmail(event: SupporterReceiptEvent): Promise<void> {
    const creatorName = event.creatorName?.trim() || 'the creator';
    const color = /^#[0-9a-f]{3,8}$/i.test(event.color ?? '')
      ? (event.color as string)
      : '#AB491F';
    const thumbUrl = /^https:\/\//i.test(event.thumbnailUrl ?? '')
      ? (event.thumbnailUrl as string)
      : '';
    const html = renderEmailTemplate('supporter-receipt', {
      creatorName,
      materialName: event.materialName,
      amountPaid: formatMoney(event.amountPaid, event.currency),
      date: event.paidAt.toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Africa/Lagos',
      }),
      reference: event.reference,
      thankYouMessage: event.thankYouMessage,
      supporterEmail: event.to,
      thumbUrl,
      noThumb: thumbUrl ? '' : 'yes',
      swatchColor: color,
      logoUrl: this.logoUrl,
    });
    await this.sendEmail(
      event.to,
      `Your gift to ${creatorName} is confirmed`,
      html,
    );
  }

  /**
   * The designed templates carry the logo themselves; the short inline emails
   * (payouts, security, KYC, tickets) get it added at the top.
   */
  private withLogo(html: string): string {
    if (html.includes(this.logoUrl)) return html;
    const logo = `<div style="text-align:center;padding:24px 0 16px;"><img src="${this.logoUrl}" width="158" height="24" alt="Buy Me a Yard" style="width:158px;height:24px;" /></div>`;
    return logo + html;
  }

  /**
   * Helper to send an HTML email via Brevo HTTPS or SMTP fallback.
   */
  async sendEmail(to: string, subject: string, html: string): Promise<void> {
    html = this.withLogo(html);
    try {
      if (process.env.BREVO_API_KEY) {
        const match = this.emailFrom.match(/^(?:(.*)<)?([^>]+)>?$/);
        const senderName = match?.[1]?.trim() || 'BuyMeAYard';
        const senderEmail =
          match?.[2]?.trim() || process.env.SMTP_USER || 'buymeayard@gmail.com';

        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'api-key': process.env.BREVO_API_KEY,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            sender: { name: senderName, email: senderEmail },
            to: [{ email: to }],
            subject,
            htmlContent: html,
          }),
        });

        if (res.ok) {
          this.logger.log(`[Email] Brevo API email sent to ${to}: ${subject}`);
          return;
        }
      }

      await this.smtpTransport.sendMail({
        from: this.emailFrom,
        to,
        subject,
        html,
      });
      this.logger.log(`[Email] SMTP email sent to ${to}: ${subject}`);
    } catch (err) {
      this.logger.error(`[Email] Failed sending email to ${to}:`, err);
    }
  }

  /**
   * Gets or initializes user notification preferences.
   */
  private async getPreferences(userId: string) {
    let prefs = await this.prisma.notificationPreference.findUnique({
      where: { userId },
    });

    if (!prefs) {
      prefs = await this.prisma.notificationPreference.create({
        data: {
          userId,
          emailOnContribution: true,
          inAppOnContribution: true,
          pushOnContribution: true,
          emailOnPayout: true,
          inAppOnPayout: true,
          pushOnPayout: true,
          emailOnSecurityAlert: true,
          inAppOnSecurityAlert: true,
          pushOnSecurityAlert: true,
          emailOnProductUpdates: false,
          emailOnCreatorTips: false,
        },
      });
    }

    return prefs;
  }

  /**
   * 1. PAYOUT NOTIFICATIONS (SUCCESS, FAILED, DELAYED)
   * Copy follows the "Payout notifications" design. Each one opens its payout.
   */
  async dispatchPayoutNotification(
    event: PayoutNotificationEvent,
    stage: 'SUCCESS' | 'FAILED' | 'DELAYED',
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: event.creatorUserId },
      select: { id: true, email: true, name: true },
    });
    if (!user) return;

    const prefs = await this.getPreferences(user.id);
    const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString()}`;
    const amount = naira(event.amount);
    const netAmount = naira(event.netAmount ?? event.amount);
    const bankAccount = event.bankName
      ? `${event.bankName} account (${event.accountNumberMasked || '••••'})`
      : 'bank account';
    const actionUrl = `/dashboard/payouts?payoutId=${event.payoutId}`;

    let title = '';
    let body = '';
    let type = '';
    let emailRows: [string, string][] = [];
    let emailNote = '';

    switch (stage) {
      case 'SUCCESS':
        type = 'PAYOUT_COMPLETED';
        title = 'Money landed';
        body = `${netAmount} has been sent to your ${bankAccount}.`;
        emailRows = [
          ['Amount withdrawn', amount],
          ['Processing fee', naira(event.fee ?? 0)],
          ['Net received', netAmount],
        ];
        break;

      case 'FAILED':
        type = 'PAYOUT_FAILED';
        title = 'Withdrawal didn’t go through';
        body = `Your ${amount} withdrawal failed. The full amount has been returned to your available balance.`;
        emailRows = [['Amount restored', amount]];
        emailNote =
          'Review your bank details and available balance before retrying.';
        break;

      case 'DELAYED':
        type = 'PAYOUT_DELAYED';
        title = 'Payout is taking longer than usual';
        body = `Your ${netAmount} transfer is awaiting confirmation from your bank. There’s no need to submit it again.`;
        emailNote =
          'If it has not arrived after 2 hours, contact support with the reference below.';
        break;
    }

    // In-App Notification (always on for financial events)
    if (prefs.inAppOnPayout !== false) {
      await this.prisma.notification.create({
        data: {
          userId: user.id,
          category: 'PAYOUT',
          type,
          title,
          body,
          data: {
            payoutId: event.payoutId,
            reference: event.reference,
            amount: event.amount,
            netAmount: event.netAmount,
            bankName: event.bankName,
            accountNumberMasked: event.accountNumberMasked,
          },
          actionUrl,
        },
      });
    }

    // Push Notification
    if (prefs.pushOnPayout !== false) {
      await this.push.sendToUser(user.id, {
        title,
        body,
        data: {
          url: `/payouts/${event.payoutId}`,
          type,
          payoutId: event.payoutId,
        },
      });
    }

    // Email Notification
    if (prefs.emailOnPayout !== false && user.email) {
      const firstName = user.name?.split(' ')[0] || 'there';
      const rows = emailRows
        .map(
          ([label, value]) =>
            `<tr><td style="padding:4px 16px 4px 0;color:#6b7280;">${label}</td><td style="padding:4px 0;"><strong>${value}</strong></td></tr>`,
        )
        .join('');
      const emailHtml = `
        <p>Hi ${firstName},</p>
        <h2>${title}</h2>
        <p>${body}</p>
        ${rows ? `<table>${rows}</table>` : ''}
        ${emailNote ? `<p>${emailNote}</p>` : ''}
        ${event.reference ? `<p>Reference: ${event.reference}</p>` : ''}
        <p><a href="${this.frontendUrl}${actionUrl}">View payout details</a></p>
        <p style="color:#6b7280;">Buy Me a Yard · An update about your payout.</p>
      `;
      await this.sendEmail(user.email, title, emailHtml);
    }
  }

  /**
   * 2. CONTRIBUTION NOTIFICATIONS (received by creator)
   */
  async dispatchContributionNotification(event: ContributionNotificationEvent) {
    const user = await this.prisma.user.findUnique({
      where: { id: event.creatorUserId },
      select: { id: true, email: true, name: true },
    });
    if (!user) return;

    const prefs = await this.getPreferences(user.id);
    const formattedAmount = (event.amount / 100).toLocaleString();
    const noteSnippet = event.message ? ` — "${event.message}"` : '';

    const title = 'New contribution received!';
    const body = `${event.supporterName} bought ${event.yards} yards of ${event.materialName} (₦${formattedAmount})${noteSnippet}`;

    // In-App Drawer Notification
    if (prefs.inAppOnContribution) {
      await this.prisma.notification.create({
        data: {
          userId: user.id,
          category: 'CONTRIBUTION',
          type: 'CONTRIBUTION_RECEIVED',
          title,
          body,
          data: {
            supportId: event.supportId,
            supporterName: event.supporterName,
            yards: event.yards,
            materialName: event.materialName,
            material: (event.material ?? null) as Prisma.InputJsonObject | null,
            amount: event.amount,
            message: event.message,
          },
          actionUrl: '/dashboard/contributions',
        },
      });
    }

    // Push Notification
    if (prefs.pushOnContribution) {
      await this.push.sendToUser(user.id, {
        title,
        // No supporter note: push text shows on lock screens.
        body: `${event.supporterName} bought ${event.yards} yards of ${event.materialName} (₦${formattedAmount})`,
        data: {
          url: `/transactions/${event.supportId}`,
          type: 'CONTRIBUTION_RECEIVED',
          contributionId: event.supportId,
        },
      });
    }

    // Email Notification
    if (prefs.emailOnContribution && user.email) {
      const emailSubject = `🎉 ${event.supporterName} just supported you with ${event.yards} yards!`;
      const emailHtml = `
        <h2>You received a new contribution!</h2>
        <p>Hi ${user.name || 'there'},</p>
        <p><strong>${event.supporterName}</strong> just bought <strong>${event.yards} yards</strong> of <strong>${event.materialName}</strong> (₦${formattedAmount}).</p>
        ${
          event.message
            ? `<blockquote><p>"${event.message}"</p></blockquote>`
            : ''
        }
        <p><a href="${this.frontendUrl}/dashboard/contributions" style="padding: 10px 18px; background: #16a34a; color: white; text-decoration: none; border-radius: 6px;">View in Dashboard</a></p>
      `;
      await this.sendEmail(user.email, emailSubject, emailHtml);
    }
  }

  /**
   * 3. SECURITY ALERT: NEW DEVICE / LOCATION LOGIN
   */
  async dispatchSecurityAlertNotification(event: NewDeviceLoginEvent) {
    const prefs = await this.getPreferences(event.userId);

    const title = 'New sign-in detected';
    const body = `A new sign-in was detected on ${event.deviceLabel} from ${event.location}. If this wasn't you, review your active sessions.`;

    // In-App Alert
    if (prefs.inAppOnSecurityAlert !== false) {
      await this.prisma.notification.create({
        data: {
          userId: event.userId,
          category: 'SECURITY',
          type: 'NEW_DEVICE_LOGIN',
          title,
          body,
          data: {
            device: event.deviceLabel,
            location: event.location,
            ipAddress: event.ipAddress,
            sessionId: event.sessionId,
          },
          actionUrl: '/settings/security',
        },
      });
    }

    // Urgent Security Alert Email
    if (prefs.emailOnSecurityAlert !== false && event.email) {
      const emailSubject =
        '⚠️ New sign-in detected on your Buy Me a Yard account';
      const emailHtml = `
        <h2>New Sign-in Detected</h2>
        <p>We detected a new sign-in to your account:</p>
        <ul>
          <li><strong>Device:</strong> ${event.deviceLabel}</li>
          <li><strong>Location:</strong> ${event.location}</li>
          ${event.ipAddress ? `<li><strong>IP Address:</strong> ${event.ipAddress}</li>` : ''}
          <li><strong>Time:</strong> ${new Date().toUTCString()}</li>
        </ul>
        <p>If this was you, you can ignore this email.</p>
        <p>If you don't recognize this activity, please secure your account immediately and sign out of all other devices:</p>
        <p><a href="${this.frontendUrl}/settings/security" style="padding: 10px 18px; background: #dc2626; color: white; text-decoration: none; border-radius: 6px;">Review Active Sessions</a></p>
      `;
      await this.sendEmail(event.email, emailSubject, emailHtml);
    }
  }

  /**
   * 4. KYC STATUS UPDATES
   */
  async dispatchKycNotification(event: KycNotificationEvent) {
    const user = await this.prisma.user.findUnique({
      where: { id: event.creatorUserId },
      select: { id: true, email: true, name: true },
    });
    if (!user) return;

    if (event.status === 'VERIFIED') {
      await this.prisma.notification.create({
        data: {
          userId: user.id,
          category: 'KYC',
          type: 'KYC_VERIFIED',
          title: 'Identity verified',
          body: "You're verified and can withdraw your earnings.",
          actionUrl: '/settings/account',
        },
      });

      if (user.email) {
        await this.sendEmail(
          user.email,
          'Identity Verified - Buy Me a Yard',
          `<h2>You're verified!</h2><p>Your identity verification is approved. You can now withdraw all your earnings.</p>`,
        );
      }
    } else if (
      event.status === 'NEEDS_ATTENTION' ||
      event.status === 'REJECTED'
    ) {
      const reason =
        event.rejectionReason ||
        'Please upload a valid, unexpired government ID and try again.';

      await this.prisma.notification.create({
        data: {
          userId: user.id,
          category: 'KYC',
          type: 'KYC_ACTION_REQUIRED',
          title: 'Verification needs attention',
          body: reason,
          actionUrl: '/settings/account',
        },
      });

      if (user.email) {
        await this.sendEmail(
          user.email,
          'Identity Verification Needs Attention - Buy Me a Yard',
          `<h2>Action Required: Identity Verification</h2><p>${reason}</p><p><a href="${this.frontendUrl}/settings/account">Try Again</a></p>`,
        );
      }
    }
  }
}
