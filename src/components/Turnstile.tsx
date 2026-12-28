'use client';

import Script from 'next/script';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { TURNSTILE_ACTION } from '@/lib/contact';
import { useNearViewport } from './useNearViewport';

type Api = { render: (el: HTMLElement, options: object) => string; remove: (id: string) => void };
declare global { interface Window { turnstile?: Api } }

// The site has its own light/dark switch, so the widget follows that and not the system setting.
const watchTheme = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
};
const readTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

/** Cloudflare's bot check. Hands over a token when passed, and '' whenever that token stops being usable. */
export default function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState('');
  const theme = useSyncExternalStore(watchTheme, readTheme, () => 'dark');
  // It downloads over a megabyte, so not until the form is close.
  const near = useNearViewport(box, '600px');

  useEffect(() => {
    const api = window.turnstile;
    const el = box.current;
    if (!ready || !api || !el) return;
    const lost = () => onToken('');
    const id = api.render(el, {
      sitekey: siteKey,
      action: TURNSTILE_ACTION,
      theme,
      // The flexible widget cannot be narrower than 300px.
      size: el.clientWidth < 300 ? 'compact' : 'flexible',
      'response-field': false,
      'refresh-expired': 'auto',
      'refresh-timeout': 'auto',
      callback: (token: string) => { setProblem(''); onToken(token); },
      'expired-callback': lost,
      'timeout-callback': lost,
      // Turnstile retries by itself; returning true says the error has been dealt with.
      'error-callback': () => { lost(); setProblem('The security check hit a problem and is retrying.'); return true; },
      'unsupported-callback': () => { lost(); setProblem('This browser cannot run the security check. Please email instead.'); },
    });
    return () => { lost(); api.remove(id); };
  }, [ready, siteKey, theme, onToken]);

  return (
    <div>
      {/* next/script loads one copy however often this is mounted */}
      {near && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          onReady={() => setReady(true)}
          onError={() => setProblem('The security check could not load. Check your connection or content blocker, then reload.')}
        />
      )}
      <div ref={box} className="min-h-[65px]" />
      {problem && (
        <p role="alert" className="mt-2 text-sm text-muted">
          {problem} <button type="button" className="underline" onClick={() => location.reload()}>Reload page</button>
        </p>
      )}
    </div>
  );
}
