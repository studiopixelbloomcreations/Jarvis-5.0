import { useEffect } from 'react';

/**
 * Keeps an open tab honest.
 *
 * The server stamps every document it serves with `<meta name="jarvis-build">` describing the build the
 * running process contains. When a newer build takes over the port (the launcher rebuilds, stops the old
 * instance and starts the new one), that stamp changes. Comparing it against /api/health tells this tab
 * that the code it loaded is no longer what the machine is running, and it reloads itself once.
 *
 * This exists because a stale window is indistinguishable from a broken feature: the app looked like it
 * had no Evolution panel and an unimproved graph when the server had been serving the new build for
 * minutes - the browser was simply replaying the previous bundle from cache.
 */

const RELOAD_GUARD = 'jarvis.build.reloadedFor';

const currentStamp = (): string | null => {
  const meta = document.querySelector('meta[name="jarvis-build"]');
  const content = meta?.getAttribute('content') ?? null;
  if (!content || content === 'unknown') return null;
  return content;
};

export function useBuildWatch(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const stamp = currentStamp();
    if (!stamp) return;

    let cancelled = false;
    const check = async (): Promise<void> => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (!res.ok) return;
        const body = (await res.json()) as { build?: { fingerprint?: string; commit?: string | null } | null };
        const served = body.build?.fingerprint ? `${body.build.fingerprint}:${body.build.commit ?? ''}` : null;
        if (!served || served === stamp || cancelled) return;
        if (sessionStorage.getItem(RELOAD_GUARD) === served) return;
        sessionStorage.setItem(RELOAD_GUARD, served);
        window.location.reload();
      } catch {
        // Offline or restarting: the next tick will retry.
      }
    };

    const timer = window.setInterval(() => void check(), 15_000);
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);
}
