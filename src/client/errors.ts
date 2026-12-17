/**
 * Error reports, nothing else: when the page breaks, PostHog (EU) gets the error, its
 * stack and the page's version, so it can be fixed. No page views, clicks, replays or
 * identifiers; nothing is stored in the browser (memory persistence), and the PostHog
 * project discards IP addresses.
 *
 * Off when the build has no key (local builds) or the browser sends Do Not Track or
 * Global Privacy Control. PostHog itself loads only once the page is idle, so it never
 * slows the first paint; errors before that are held and sent when it arrives.
 */
const KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) || 'https://eu.i.posthog.com';
/** The commit the page was built from, so a report names the code that ran. */
const RELEASE = (import.meta.env.VITE_RELEASE as string | undefined) || 'dev';

type Capture = (error: unknown, props?: Record<string, string | number | boolean | null>) => void;

const held: [unknown, Record<string, string | number | boolean | null>][] = [];
let send: Capture | null = null;

function refuses() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || nav.doNotTrack === '1' || (window as { doNotTrack?: string }).doNotTrack === '1';
}

/** Report an error by hand (caught ones worth knowing about). */
export function reportError(error: unknown, props: Record<string, string | number | boolean | null> = {}) {
  if (!KEY) return;
  if (send) send(error, props);
  else if (held.length < 20) held.push([error, props]);
}

export function startErrorReports() {
  if (!KEY || refuses()) return;
  window.addEventListener('error', (e) => reportError(e.error ?? e.message, { kind: 'error' }));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, { kind: 'rejection' }));
  const load = async () => {
    const { default: posthog } = await import('posthog-js');
    posthog.init(KEY, {
      api_host: HOST,
      persistence: 'memory',
      person_profiles: 'never',
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_exceptions: false,
      capture_performance: false,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      rageclick: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_web_experiments: true,
      advanced_disable_flags: true,
      disable_external_dependency_loading: true,
      save_referrer: false,
    });
    // One PostHog project serves several StrawWaffle sites; this tells ours apart.
    posthog.register({ app: 'age-of-emotes', release: RELEASE });
    send = (error, props) => { posthog.captureException(error, props); };
    for (const [error, props] of held.splice(0)) send(error, props);
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  const go = () => { load().catch(() => { /* blocked by an ad blocker: fine */ }); };
  if (document.readyState === 'complete') (idle ? idle(go, { timeout: 5000 }) : setTimeout(go, 3000));
  else window.addEventListener('load', () => (idle ? idle(go, { timeout: 5000 }) : setTimeout(go, 3000)), { once: true });
}
