import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Video } from 'lucide-react';
import { Button } from '@kismet/ui';
import { useAuth } from '../lib/auth';
import { useCall } from '../lib/call';
import { useMatch } from '../lib/match-context';

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

/**
 * Member home: one clear action. Start turns on the camera and microphone (the browser asks
 * for permission on this tap) and opens matchmaking straight away.
 */
export function Home() {
  const { me } = useAuth();
  const { prepareMedia } = useCall();
  const { state: matchState } = useMatch();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);

  if (!me) return null;
  const { profile } = me;

  const handleStart = async () => {
    if (starting) return;
    if (matchState.phase === 'queued') {
      navigate('/match');
      return;
    }
    setStarting(true);
    const ready = await prepareMedia();
    if (!ready) {
      setStarting(false);
      return;
    }
    navigate('/match?start=1');
  };

  return (
    <section
      className="flex flex-1 flex-col items-center justify-center py-6 text-center"
      data-testid="member-home"
    >
      <div className="animate-fade-up flex w-full max-w-sm flex-col items-center">
        <span className="inline-flex size-16 items-center justify-center rounded-full border border-ember-500/30 bg-ember-500/10 text-ember-400">
          <Video className="size-7" aria-hidden="true" />
        </span>
        <p className="mt-5 text-sm text-cream-400">Hi, {firstName(profile.displayName)}</p>
        <h1 className="mt-1 text-4xl text-cream-50 sm:text-5xl">Meet someone new.</h1>
        <p className="mt-3 max-w-xs text-base leading-relaxed text-cream-400">
          Tap Start to talk to someone new. Calls are never recorded.
        </p>
        <Button
          size="lg"
          onClick={() => void handleStart()}
          loading={starting}
          data-testid="home-start-matching"
          className="mt-8 h-16 w-full max-w-xs gap-3 rounded-full px-8 text-lg shadow-ember"
          leftIcon={<Video className="size-5" aria-hidden="true" />}
        >
          Start
        </Button>
        <p className="mt-4 text-xs text-cream-500">
          Your camera and microphone turn on when you tap Start.
        </p>
      </div>
    </section>
  );
}
