import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { Button, Input } from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../../lib/api';
import { AuthLayout, FormAlert } from './AuthLayout';

export function ResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setErrors({});
    if (password !== confirm) {
      setErrors({ confirm: 'Passwords do not match' });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest<{ reset: true }>('/api/v1/auth/reset-password', {
        method: 'POST',
        body: { token, password },
      });
      setDone(true);
    } catch (error) {
      const fields = fieldErrors(error);
      setErrors(fields);
      if (isApiError(error)) {
        setFormError(
          Object.keys(fields).length > 0 && error.code === 'VALIDATION_ERROR'
            ? null
            : error.message,
        );
      } else {
        setFormError('Could not reset your password. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!token) {
    return (
      <AuthLayout
        title="This reset link is incomplete"
        subtitle="The link is missing its token. Request a new password reset link."
        footer={
          <Link to="/login" className="font-medium text-ember-400 hover:text-ember-300">
            Back to log in
          </Link>
        }
      >
        <Link to="/forgot-password">
          <Button size="lg" fullWidth>
            Request a new link
          </Button>
        </Link>
      </AuthLayout>
    );
  }

  if (done) {
    return (
      <AuthLayout title="Password updated" subtitle="You can now log in with your new password.">
        <div className="flex flex-col gap-4">
          <FormAlert tone="success">
            <span className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Your password was changed and all old sessions were signed out.
            </span>
          </FormAlert>
          <Link to="/login">
            <Button size="lg" fullWidth>
              Log in
            </Button>
          </Link>
        </div>
      </AuthLayout>
    );
  }

  const tokenProblem = formError && /link/i.test(formError);

  return (
    <AuthLayout
      title="Choose a new password"
      subtitle="Your new password ends every existing session on your account."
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
        {formError ? (
          <FormAlert tone="error">
            {formError}
            {tokenProblem ? (
              <>
                {' '}
                <Link
                  to="/forgot-password"
                  className="font-medium underline underline-offset-2 hover:text-danger-200"
                >
                  Request a new link
                </Link>
                .
              </>
            ) : null}
          </FormAlert>
        ) : null}
        <Input
          id="reset-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          hint="At least 10 characters. Do not use your name, username or email."
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
        />
        <Input
          id="reset-confirm"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={errors.confirm}
        />
        <Button type="submit" size="lg" fullWidth loading={submitting}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
