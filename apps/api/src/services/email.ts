import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { FastifyBaseLogger } from 'fastify';
import type { ServerConfig } from '@kismet/config';
import type { DevInboxMessage } from '@kismet/shared';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailSendResult {
  transport: 'console' | 'smtp';
  /** True only when a real provider accepted the message. */
  delivered: boolean;
  messageId?: string;
}

export interface EmailSender {
  readonly transport: 'console' | 'smtp';
  send(message: EmailMessage): Promise<EmailSendResult>;
  /** Messages captured by the console transport (local development only). */
  getDevInbox(): DevInboxMessage[];
}

const DEV_INBOX_LIMIT = 50;

/**
 * Email adapter.
 *
 * - `console` (local default): logs the full message and keeps it in an in-memory
 *   dev inbox. It never claims delivery: `delivered` is false.
 * - `smtp`: sends through nodemailer using EMAIL_SMTP_URL.
 */
export function createEmailSender(config: ServerConfig, log: FastifyBaseLogger): EmailSender {
  const inbox: DevInboxMessage[] = [];

  if (config.EMAIL_TRANSPORT === 'smtp') {
    const transporter = nodemailer.createTransport(config.EMAIL_SMTP_URL);
    return {
      transport: 'smtp',
      async send(message) {
        try {
          const info = await transporter.sendMail({
            from: config.EMAIL_FROM,
            to: message.to,
            subject: message.subject,
            text: message.text,
          });
          return { transport: 'smtp', delivered: true, messageId: String(info.messageId ?? '') };
        } catch (error) {
          log.error(
            { err: error, to: message.to, subject: message.subject },
            'SMTP email delivery failed',
          );
          return { transport: 'smtp', delivered: false };
        }
      },
      getDevInbox: () => [],
    };
  }

  return {
    transport: 'console',
    async send(message) {
      const entry: DevInboxMessage = {
        id: randomUUID(),
        to: message.to,
        subject: message.subject,
        text: message.text,
        createdAt: new Date().toISOString(),
      };
      inbox.unshift(entry);
      if (inbox.length > DEV_INBOX_LIMIT) inbox.length = DEV_INBOX_LIMIT;
      log.info(
        { email: { to: message.to, subject: message.subject, text: message.text } },
        'Email captured by console transport (NOT delivered)',
      );
      return { transport: 'console', delivered: false };
    },
    getDevInbox: () => [...inbox],
  };
}
