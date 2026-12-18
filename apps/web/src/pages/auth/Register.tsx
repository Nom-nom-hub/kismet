import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import {
  AGE_POLICY_VERSION,
  ADULT_AGE_YEARS,
  TERMS_VERSION,
  type RegisterResponse,
} from '@kismet/shared';
import { Button, Input } from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../../lib/api';
import { AuthLayout, FormAlert } from './AuthLayout';

export function Register() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptAgePolicy, setAcceptAgePolicy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const nextErrors: Record<string, string> = {};
    if (password !== confirm) nextErrors.confirm = 'Passwords do not match';
    if (!acceptTerms) nextErrors.acceptTerms = 'You must accept the Terms of Service';
    if (!acceptAgePolicy) {
      nextErrors.acceptAgePolicy = `You must confirm that you are ${ADULT_AGE_YEARS} or older`;
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const result = await apiRequest<RegisterResponse>('/api/v1/auth/register', {
        method: 'POST',
        body: {
          email: email.trim(),
          username: username.trim(),
          displayName: displayName.trim(),
          dateOfBirth,
          password,
          acceptTerms: true,
          acceptAgePolicy: true,
        },
      });
      const params = new URLSearchParams({ email: result.email });
      if (result.devLink) params.set('dev', result.devLink);
      navigate(`/verify-email?${params.toString()}`, { replace: true });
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
        setFormError('Could not create your account. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle={`Kismet is for adults only (${ADULT_AGE_YEARS}+). Meet someone new and stay for the people.`}
      footer={
        <>
          Already a member?{' '}
          <Link to="/login" className="font-medium text-ember-400 hover:text-ember-300">
            Log in
          </Link>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
      >
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}

        <Input
          id="register-email"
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
          id="register-username"
          label="Username"
          required
          hint="3–24 lowercase letters, numbers or underscores, starting with a letter. This is your public @handle."
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          error={errors.username}
          placeholder="mira_lane"
          autoComplete="username"
        />
        <Input
          id="register-display-name"
          label="Display name"
          required
          hint="The name other members see on your profile."
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          error={errors.displayName}
          placeholder="Mira Lane"
          autoComplete="name"
        />
        <Input
          id="register-dob"
          label="Date of birth"
          type="date"
          required
          hint={`Self-declared birth dates are not proof of age. You must be ${ADULT_AGE_YEARS} or older to join.`}
          value={dateOfBirth}
          onChange={(event) => setDateOfBirth(event.target.value)}
          error={errors.dateOfBirth}
        />
        <Input
          id="register-password"
          label="Password"
          type="password"
          required
          hint="At least 10 characters. Do not use your name, username or email."
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
          autoComplete="new-password"
        />
        <Input
          id="register-confirm"
          label="Confirm password"
          type="password"
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={errors.confirm}
          autoComplete="new-password"
        />

        <div className="flex flex-col gap-3 rounded-md border border-white/10 bg-ink-900/60 p-4">
          <label className="flex cursor-pointer items-start gap-3 text-sm text-cream-300">
            <input
              type="checkbox"
              checked={acceptTerms}
              onChange={(event) => setAcceptTerms(event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-ember-500"
            />
            <span>
              I accept the Terms of Service (version {TERMS_VERSION}).
              {errors.acceptTerms ? (
                <span role="alert" className="mt-1 block text-xs font-medium text-danger-400">
                  {errors.acceptTerms}
                </span>
              ) : null}
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 text-sm text-cream-300">
            <input
              type="checkbox"
              checked={acceptAgePolicy}
              onChange={(event) => setAcceptAgePolicy(event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-ember-500"
            />
            <span>
              I confirm that I am {ADULT_AGE_YEARS} or older and accept the adult-only age policy
              (version {AGE_POLICY_VERSION}).
              {errors.acceptAgePolicy ? (
                <span role="alert" className="mt-1 block text-xs font-medium text-danger-400">
                  {errors.acceptAgePolicy}
                </span>
              ) : null}
            </span>
          </label>
        </div>

        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={submitting}
          rightIcon={<ArrowRight className="size-4" aria-hidden="true" />}
        >
          Create account
        </Button>
        <p className="text-xs leading-relaxed text-cream-500">
          We will send a verification link to your email address. You can sign in after you confirm
          it.
        </p>
      </form>
    </AuthLayout>
  );
}
