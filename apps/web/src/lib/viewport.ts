import { useEffect } from 'react';

/**
 * Keeps CSS helpers in sync with the real visible viewport on phones.
 * `--app-height` tracks the visual viewport (so browser toolbars and the on-screen keyboard
 * are accounted for) and `--keyboard-inset` lets fixed bottom bars sit above the keyboard.
 */
export function useAppViewport(): void {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    const update = () => {
      const height = viewport?.height ?? window.innerHeight;
      const keyboard = viewport
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0;
      root.style.setProperty('--app-height', `${Math.round(height)}px`);
      root.style.setProperty('--keyboard-inset', `${Math.round(keyboard)}px`);
    };
    update();
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
    };
  }, []);
}
