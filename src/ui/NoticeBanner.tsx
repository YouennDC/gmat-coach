import { useEffect, useState } from 'preact/hooks';
import { NOTICE_EVENT } from './sessionActions';

/** Bandeau des messages brefs (« Rien à lancer : … ») : un bouton n'est jamais sans effet. */
export function NoticeBanner() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setMsg((e as CustomEvent<string>).detail);
    window.addEventListener(NOTICE_EVENT, on);
    return () => window.removeEventListener(NOTICE_EVENT, on);
  }, []);
  if (!msg) return null;
  return (
    <div class="notice app-notice" role="alert" data-testid="app-notice">
      <p class="small">{msg}</p>
      <button class="btn" onClick={() => setMsg(null)}>
        OK
      </button>
    </div>
  );
}
