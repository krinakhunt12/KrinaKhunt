'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

const NAME = 'cookie-consent';
const OPEN = 'cookie-settings';

const read = () => document.cookie.split('; ').find(c => c.startsWith(`${NAME}=`))?.split('=')[1] ?? '';

const subscribe = (change: () => void) => {
  window.addEventListener(NAME, change);
  return () => window.removeEventListener(NAME, change);
};

/** For components that may only run after "Accept". */
export { read as consent, subscribe as onConsent };

function save(choice: 'all' | 'essential') {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${NAME}=${choice}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
  try {
    if (choice === 'essential') {
      localStorage.removeItem('theme');
    } else {
      // Keep what is on screen now, including anything picked before answering.
      const { theme } = document.documentElement.dataset;
      if (theme) localStorage.setItem('theme', theme);
    }
  } catch { /* storage blocked */ }
  window.dispatchEvent(new Event(NAME));
}

/** Light or dark is only remembered when the visitor has not said "essential only". */
export function remember(key: 'theme', value: string) {
  if (read() === 'essential') return;
  try { localStorage.setItem(key, value); } catch { /* storage blocked */ }
}

export function CookieSettingsButton() {
  return <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN))}>Cookie settings</button>;
}

export default function CookieConsent() {
  // 'unknown' on the server. The banner is in the HTML so that it paints with the page; for people who already
  // answered, the script in layout.tsx hides it before that first paint.
  const choice = useSyncExternalStore(subscribe, read, () => 'unknown');
  const [reopened, setReopened] = useState(false);

  useEffect(() => {
    const open = () => setReopened(true);
    window.addEventListener(OPEN, open);
    return () => window.removeEventListener(OPEN, open);
  }, []);

  if (choice && choice !== 'unknown' && !reopened) return null;

  const answer = (value: 'all' | 'essential') => { save(value); setReopened(false); };

  return (
    <div className="cookie" data-reopened={reopened || undefined} role="dialog" aria-label="Cookie choices" data-nosnippet>
      <p className="max-w-2xl text-sm text-muted">
        <b className="text-ink">Cookies:</b> no ads. Visits and clicks are counted without cookies.{process.env.NEXT_PUBLIC_DATADOG_CLIENT_TOKEN ? ' If you accept, Datadog also records errors and page speed using a cookie.' : ''} One cookie stores this answer. If you accept, your browser also remembers your light or dark choice.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => answer('all')}>Accept</button>
        <button type="button" className="btn btn-plain" onClick={() => answer('essential')}>Essential only</button>
      </div>
    </div>
  );
}
