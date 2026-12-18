import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ExternalLink, MailCheck } from 'lucide-react';
import type { RegisterResponse } from '@kismet/shared';
import { Button, Input, LoadingState } from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../../lib/api';
import { AuthLayout, FormAlert } from './AuthLayout';

type VerifyState = 'idle' | 'verifying' | 'success' | 'error';

export function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const initialEmail = searchParams.get('email') ?? '';
  const initialDev = searchParams.get('dev') ?? '';

  const [state, setState] = useState<VerifyState>(token ? 'verifying' : 'idle');
  const [verifiedUsername, setVerifiedUsername] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState<string | null>(null);

  const [email, setEmail] = useState(initialEmail);
  const [resending, setResending] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendFieldError, setResendFieldError] = useState<string | undefined>(undefined);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [devLink, setDevLink] = useState(initialDev);
  // The token value that was already sent. StrictMode re-runs effects in development;
  // the ref makes sure each token is verified exactly once without cancelling the result.
  const startedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!token || startedRef.current === token) return;
    startedRef.current = token;
    setState('verifying');
    const run = async () => {
      try {
        const result = await apiRequest<{ verified: true; username: string }>(
          '/api/v1/auth/verify-email',
          { method: 'POST', body: { token } },
        );
        setVerifiedUsername(result.username);
        setState('success');
      } catch (error) {
        setVerifyError(
          isApiError(error) ? error.message : 'We could not verify this link. Please try again.',
        );
        setVerifyCode(isApiError(error) ? error.code : null);
        setState('error');
      }
    };
    void run();
  }, [token]);

  const handleResend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setResendError(null);
    setResendFieldError(undefined);
    setResendMessage(null);
    setResending(true);
    try {
      const result = await apiRequest<RegisterResponse>('/api/v1/auth/resend-verification', {
        method: 'POST',
        body: { email: email.trim() },
      });
      setResendMessage(
        result.devLink
          ? 'A new verification link was generated. Email delivery is not configured in this environment, so no message was sent. Use the development link below.'
          : 'If that address has an unverified account, a new verification link is on its way.',
      );
      if (result.devLink) setDevLink(result.devLink);
    } catch (error) {
      const fields = fieldErrors(error);
      setResendFieldError(fields.email);
      if (!fields.email) {
        setResendError(isApiError(error) ? error.message : 'Could not resend the link.');
      }
    } finally {
      setResending(false);
    }
  };

  if (state === 'verifying') {
    return (
      <AuthLayout title="Verifying your email" subtitle="One moment while we check your link.">
        <LoadingState label="Verifying your link…" />
      </AuthLayout>
    );
  }

  if (state === 'success') {
    return (
      <AuthLayout
        title="Email verified"
        subtitle={
          verifiedUsername
            ? `Thanks, @${verifiedUsername}. Your email address is confirmed.`
            : 'Your email address is confirmed.'
        }
      >
        <div className="flex flex-col gap-4">
          <FormAlert tone="success">
            <span className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Your account is ready. Log in to finish your profile.
            </span>
          </FormAlert>
          <Link
            to={`/login?${email ? `email=${encodeURIComponent(email)}&` : ''}next=${encodeURIComponent('/onboarding')}`}
          >
            <Button size="lg" fullWidth>
              Continue to log in
            </Button>
          </Link>
        </div>
      </AuthLayout>
    );
  }

  if (state === 'error') {
    const expired = verifyCode === 'TOKEN_EXPIRED';
    return (
      <AuthLayout
        title="This link did not work"
        subtitle={
          expired
            ? 'The verification link has expired. Request a new one below.'
            : 'The verification link is not valid. It may already have been used.'
        }
        footer={
          <Link to="/login" className="font-medium text-ember-400 hover:text-ember-300">
            Back to log in
          </Link>
        }
      >
        <div className="flex flex-col gap-4">
          <FormAlert tone="error">
            {verifyError ?? 'This verification link is not valid.'}
          </FormAlert>
          <form className="flex flex-col gap-4" onSubmit={(event) => void handleResend(event)}>
            <Input
              id="verify-email-resend"
              label="Email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={resendFieldError}
              placeholder="you@example.com"
            />
            {resendError ? <FormAlert tone="error">{resendError}</FormAlert> : null}
            {resendMessage ? (
              <FormAlert
                tone={resendMessage.startsWith('A new verification link') ? 'info' : 'success'}
              >
                {resendMessage}
              </FormAlert>
            ) : null}
            {devLink ? (
              <a
                href={devLink}
                className="inline-flex items-center gap-2 text-sm font-medium text-ember-400 hover:text-ember-300"
              >
                Open verification link <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            ) : null}
            <Button type="submit" variant="secondary" fullWidth loading={resending}>
              Send a new verification link
            </Button>
          </form>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Check your inbox"
      subtitle={
        initialEmail
          ? `We sent a verification link to ${initialEmail}.`
          : 'We sent a verification link to your email address.'
      }
      footer={
        <>
          Already verified?{' '}
          <Link
            to={`/login${initialEmail ? `?email=${encodeURIComponent(initialEmail)}` : ''}`}
            className="font-medium text-ember-400 hover:text-ember-300"
          >
            Log in
          </Link>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {devLink ? (
          <FormAlert tone="info">
            <p className="font-medium">Local development mode: no email was sent.</p>
            <p className="mt-1 text-xs leading-relaxed text-cream-300">
              Email delivery is handled by the console transport in this environment. Open the
              verification link directly:
            </p>
            <a
              href={devLink}
              className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-ember-400 hover:text-ember-300"
            >
              Open verification link <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          </FormAlert>
        ) : (
          <div className="flex items-center gap-3 rounded-md border border-white/10 bg-ink-900/60 p-4 text-sm text-cream-300">
            <MailCheck className="size-5 shrink-0 text-tide-400" aria-hidden="true" />
            <p>
              Open the link in the message to confirm your address. The link expires in 24 hours.
            </p>
          </div>
        )}

        {resendMessage ? (
          <FormAlert
            tone={resendMessage.startsWith('A new verification link') ? 'info' : 'success'}
          >
            {resendMessage}
          </FormAlert>
        ) : null}
        {resendError ? <FormAlert tone="error">{resendError}</FormAlert> : null}

        <form className="flex flex-col gap-4" onSubmit={(event) => void handleResend(event)}>
          <Input
            id="verify-email-no-token"
            label="Your email"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={resendFieldError}
            hint="Did not get the message? Send a new link."
            placeholder="you@example.com"
          />
          <Button type="submit" variant="secondary" fullWidth loading={resending}>
            Resend verification link
          </Button>
        </form>
      </div>
    </AuthLayout>
  );
}
