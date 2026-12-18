import { useState, type FormEvent } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { Button, Input, KismetLogo, Panel } from '@kismet/ui';
import { errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useNavigate } from '../lib/router';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/', { replace: true });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-ink-950 text-cream-100 lg:flex-row">
      <section className="relative hidden flex-1 flex-col justify-between overflow-hidden border-r border-white/10 bg-ink-900 p-12 lg:flex">
        <div
          className="pointer-events-none absolute -top-40 -left-24 size-[28rem] rounded-full bg-ember-500/10 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute right-[-6rem] bottom-[-8rem] size-[26rem] rounded-full bg-tide-500/10 blur-3xl"
          aria-hidden="true"
        />
        <KismetLogo size={32} />
        <div className="relative max-w-lg">
          <p className="text-2xs font-semibold tracking-[0.14em] text-ember-400 uppercase">
            Internal · Trust &amp; safety
          </p>
          <h1 className="mt-3 text-5xl leading-[1.05] text-cream-50">
            Care for the community, with a clear audit trail.
          </h1>
          <p className="mt-5 text-base leading-relaxed text-cream-400">
            This console is separate from the member app. It uses its own staff session and role
            checks for moderation, appeals, account oversight, and platform operations.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-cream-300">
            <li className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-tide-400" aria-hidden="true" />
              Moderators work cases, appeals, and user history.
            </li>
            <li className="flex items-start gap-3">
              <KeyRound className="mt-0.5 size-4 shrink-0 text-ember-400" aria-hidden="true" />
              Admins add room and event oversight plus system metrics and health.
            </li>
          </ul>
        </div>
        <p className="relative text-xs text-cream-500">
          Kismet Admin · separate app · never linked from the member navigation
        </p>
      </section>

      <section className="flex flex-1 items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <KismetLogo size={30} />
            <span className="text-xs tracking-[0.1em] text-cream-500 uppercase">Admin</span>
          </div>
          <Panel className="p-7">
            <p className="text-2xs font-semibold tracking-[0.12em] text-ember-400 uppercase">
              Staff sign-in
            </p>
            <h2 className="mt-2 text-2xl text-cream-50">Sign in to the admin console</h2>
            <p className="mt-2 text-sm leading-relaxed text-cream-400">
              Use a staff account. Member accounts cannot sign in here.
            </p>

            <form onSubmit={(event) => void handleSubmit(event)} className="mt-6 space-y-4">
              <Input
                id="admin-email"
                label="Work email"
                type="email"
                name="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="moderator@kismet.local"
              />
              <Input
                id="admin-password"
                label="Password"
                type="password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              {error ? (
                <div
                  role="alert"
                  className="rounded-md border border-danger-500/30 bg-danger-500/10 px-3.5 py-2.5 text-sm text-danger-300"
                >
                  {error}
                </div>
              ) : null}
              <Button type="submit" fullWidth loading={submitting}>
                Sign in
              </Button>
            </form>

            {import.meta.env.DEV ? (
              <div className="mt-6 rounded-md border border-white/10 bg-white/[0.02] p-3 text-xs leading-relaxed text-cream-500">
                <span className="font-medium text-cream-300">Local demo seed:</span>{' '}
                moderator@kismet.local or admin@kismet.local, password{' '}
                <code className="font-mono text-cream-300">kismet-demo-password</code>. Seed staff
                accounts are never created in production.
              </div>
            ) : null}
          </Panel>
        </div>
      </section>
    </div>
  );
}
