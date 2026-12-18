import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { AuthResponse } from '@kismet/shared';
import { Button, Input } from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { AuthLayout, FormAlert } from './AuthLayout';

function safeNext(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return '/';
  return value;
}

export function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refresh } = useAuth();
  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const next = safeNext(searchParams.get('next'));

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setNeedsVerification(false);
    setErrors({});
    setSubmitting(true);
    try {
      await apiRequest<AuthResponse>('/api/v1/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      await refresh();
      navigate(next, { replace: true });
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === 'EMAIL_NOT_VERIFIED') {
          setNeedsVerification(true);
        } else {
          const fields = fieldErrors(error);
          setErrors(fields);
          if (Object.keys(fields).length === 0 || error.code !== 'VALIDATION_ERROR') {
            setFormError(error.message);
          }
        }
      } else {
        setFormError('Could not sign in. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Log in to your Kismet account."
      footer={
        <>
          New to Kismet?{' '}
          <Link to="/register" className="font-medium text-ember-400 hover:text-ember-300">
            Create an account
          </Link>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
      >
        {needsVerification ? (
          <FormAlert tone="info">
            Verify your email address before signing in.{' '}
            <Link
              to={`/verify-email?email=${encodeURIComponent(email.trim())}`}
              className="font-medium underline underline-offset-2 hover:text-iris-200"
            >
              Resend the verification link
            </Link>
            .
          </FormAlert>
        ) : null}
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}

        <Input
          id="login-email"
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
          placeholder="you@example.com"
        />
        <Input
          id="login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
        />
        <div className="-mt-1 flex justify-end">
          <Link to="/forgot-password" className="text-xs text-cream-400 hover:text-cream-100">
            Forgot your password?
          </Link>
        </div>

        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={submitting}
          rightIcon={<ArrowRight className="size-4" aria-hidden="true" />}
        >
          Log in
        </Button>
      </form>
    </AuthLayout>
  );
}
