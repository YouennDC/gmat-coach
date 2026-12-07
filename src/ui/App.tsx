import { useEffect, useState } from 'preact/hooks';
import { TABS, hashForTab, tabFromHash, type TabId } from '../domain/tabs';
import { PackImport } from './PackImport';
import { MocksPanel } from './MocksPanel';
import { DataPanel } from './DataPanel';
import { FlagsPanel } from './FlagsPanel';
import { MinutePage } from './MinutePage';
import { refreshBadge } from './badge';
import { InstallCard } from './InstallCard';
import { SettingsPanel } from './SettingsPanel';
import { PlanPage } from './PlanPage';
import { ErrorsPage } from './ErrorsPage';
import { SessionPage } from './SessionPage';
import { TodayPage } from './TodayPage';
import { UpdateBanner } from './UpdateBanner';
import { NoticeBanner } from './NoticeBanner';

const PLACEHOLDER: Record<TabId, { title: string; text: string }> = {
  aujourdhui: {
    title: 'Aujourd’hui',
    text: '',
  },
  seance: {
    title: 'Séance',
    text: '',
  },
  erreurs: {
    title: 'Erreurs',
    text: '',
  },
  plan: {
    title: 'Plan',
    text: '',
  },
  plus: {
    title: 'Plus',
    text: '',
  },
};

const isMinute = (h: string) => /^#\/minute/.test(h);

export function App() {
  const [tab, setTab] = useState<TabId>(() => tabFromHash(location.hash));
  // Mode Minute (V2.2b) : #/minute et ses raccourcis d'icône ; l'onglet Aujourd'hui reste actif.
  const [minute, setMinute] = useState(() => (isMinute(location.hash) ? location.hash : ''));

  useEffect(() => {
    const onHash = () => {
      setTab(tabFromHash(location.hash));
      setMinute(isMinute(location.hash) ? location.hash : '');
    };
    window.addEventListener('hashchange', onHash);
    void refreshBadge(); // badge iPad (si activé) : cartes « Mes règles » dues
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const page = PLACEHOLDER[tab];

  return (
    <div class="shell">
      <UpdateBanner />
      <main class="content" id="main" aria-labelledby="page-title">
        <h1 id="page-title">{minute ? 'Mode Minute' : page.title}</h1>
        <NoticeBanner />
        {page.text && <p class="muted">{page.text}</p>}
        {minute && <MinutePage key={minute} />}
        {tab === 'aujourdhui' && !minute && <TodayPage />}
        {tab === 'plan' && <PlanPage />}
        {tab === 'seance' && <SessionPage />}
        {tab === 'erreurs' && <ErrorsPage />}
        {tab === 'plus' && (
          <>
            <InstallCard always />
            <MocksPanel />
            <FlagsPanel />
            <DataPanel />
            <PackImport />
            <SettingsPanel />
          </>
        )}
      </main>
      <nav class="tabbar" aria-label="Navigation principale">
        {TABS.map((t) => (
          <a
            key={t.id}
            href={hashForTab(t.id)}
            class={t.id === tab ? 'tab active' : 'tab'}
            aria-current={t.id === tab ? 'page' : undefined}
            data-tab={t.id}
          >
            {t.label}
          </a>
        ))}
      </nav>
    </div>
  );
}
