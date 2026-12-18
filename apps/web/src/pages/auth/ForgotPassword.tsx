import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import type { RegisterResponse } from '@kismet/shared';
import { Button, Input } from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../../lib/api';
import { AuthLayout, FormAlert } from './AuthLayout';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<RegisterResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setErrors({});
    setSubmitting(true);
    try {
      const response = await apiRequest<RegisterResponse>('/api/v1/auth/forgot-password', {
        method: 'POST',
        body: { email: email.trim() },
      });
      setResult(response);
    } catch (error) {
      const fields = fieldErrors(error);
      setErrors(fields);
      if (!fields.email) {
        setFormError(isApiError(error) ? error.message : 'Could not send the reset request.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <AuthLayout
        title="Check your inbox"
        subtitle="If that address belongs to a Kismet account, a password reset link is on its way."
        footer={
          <Link to="/login" className="font-medium text-ember-400 hover:text-ember-300">
            Back to log in
          </Link>
        }
      >
        <div className="flex flex-col gap-4">
          <FormAlert tone="success">
            We show this same message whether or not an account exists, so nobody can use this form
            to find out who is on Kismet. The link expires in 60 minutes and can be used once.
          </FormAlert>
          {result.devLink ? (
            <FormAlert tone="info">
              <p className="font-medium">Local development mode: no email was sent.</p>
              <p className="mt-1 text-xs leading-relaxed text-cream-300">
                Email delivery is handled by the console transport in this environment. Open the
                reset link directly:
              </p>
              <a
                href={result.devLink}
                className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-ember-400 hover:text-ember-300"
              >
                Open reset link <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            </FormAlert>
          ) : null}
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter the email address you signed up with and we will send you a reset link."
      footer={
        <Link to="/login" className="font-medium text-ember-400 hover:text-ember-300">
          Back to log in
        </Link>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
      >
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}
        <Input
          id="forgot-email"
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
          placeholder="you@example.com"
        />
        <Button type="submit" size="lg" fullWidth loading={submitting}>
          Send reset link
        </Button>
      </form>
    </AuthLayout>
  );
}
