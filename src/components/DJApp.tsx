import { useEffect, useState } from 'react';
import { useAppStore } from '../state/store';
import { useIsMobile } from '../hooks';
import { FX_DEFS } from '../fx/fxDefs';
import type { DockTab, MobileTab } from '../types';
import { TopBar } from './TopBar';
import { Deck } from './Deck';
import { Mixer } from './Mixer';
import { TrackLoader } from './TrackLoader';
import { TrackQueue } from './TrackQueue';
import { FXSection } from './FXSection';
import { AutoTunePanel } from './AutoTunePanel';
import { HelpPanel } from './HelpPanel';
import { TutorialGuide } from './TutorialGuide';

const MOBILE_TABS: Array<{ id: MobileTab; label: string; sub: string; accent?: string }> = [
  { id: 'A', label: 'DECK A', sub: 'PLATINE', accent: '#2f7bff' },
  { id: 'B', label: 'DECK B', sub: 'PLATINE', accent: '#2f7bff' },
  { id: 'MIX', label: 'MIX', sub: 'MIXER', accent: '#2f7bff' },
  { id: 'QUEUE', label: 'FILE', sub: 'IMPORT', accent: '#2f7bff' },
  { id: 'FX', label: 'FX', sub: 'EFFETS', accent: '#2f7bff' },
];

const DOCK_TABS: Array<{ id: DockTab; label: string }> = [
  { id: 'queue', label: "FILE D'ATTENTE" },
  { id: 'fx', label: 'EFFETS FX' },
  { id: 'autotune', label: 'AUTO-TUNE' },
  { id: 'help', label: 'AIDE' },
];

function Toasts() {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);
  if (toasts.length === 0) return null;
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span className="toast-msg">{t.message}</span>
          <button type="button" className="toast-close" onClick={() => dismissToast(t.id)} aria-label="Fermer">
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * Application DJ complète : barre supérieure, platines A/B, mixer central, dock (file, FX, Auto-Tune, aide)
 * sur ordinateur ; navigation par onglets sur smartphone.
 */
export function DJApp() {
  const [guideOpen, setGuideOpen] = useState(false);
  const isMobile = useIsMobile(1023);
  const mobileTab = useAppStore((s) => s.ui.mobileTab);
  const dockTab = useAppStore((s) => s.ui.dockTab);
  const engineError = useAppStore((s) => s.ui.engineError);
  const trackCount = useAppStore((s) => s.tracks.length);
  const fxActiveCount = useAppStore(
    (s) =>
      FX_DEFS.filter((d) => s.decks.A.fx[d.type].enabled || s.decks.B.fx[d.type].enabled).length,
  );

  // Initialise le contexte audio au premier geste utilisateur (obligatoire sur mobile)
  useEffect(() => {
    const onGesture = () => {
      void useAppStore.getState().initAudio();
    };
    window.addEventListener('pointerdown', onGesture, { capture: true, once: true });
    window.addEventListener('keydown', onGesture, { capture: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture, { capture: true });
      window.removeEventListener('keydown', onGesture, { capture: true });
    };
  }, []);

  // Synchro de l'état plein écran
  useEffect(() => {
    const onFs = () => {
      useAppStore.setState((s) => ({ ui: { ...s.ui, fullscreen: !!document.fullscreenElement } }));
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  return (
    <div className="app">
      <TopBar guideOpen={guideOpen} onToggleGuide={() => setGuideOpen((v) => !v)} />

      {engineError && (
        <div className="engine-banner" role="alert">
          <strong>AUDIO INDISPONIBLE :</strong> {engineError}
          <span className="engine-banner-hint">
            {' '}
            — Sur téléphone, lancez <code>bun run dev:https</code> puis ouvrez l'adresse HTTPS (certificat auto-signé à
            accepter). Sur ordinateur, <code>bun run dev</code> fonctionne sur localhost.
          </span>
        </div>
      )}

      {isMobile ? (
        <>
          <main className="mobile-main">
            {mobileTab === 'A' && (
              <div className="mobile-section">
                <Deck deckId="A" />
              </div>
            )}
            {mobileTab === 'B' && (
              <div className="mobile-section">
                <Deck deckId="B" />
              </div>
            )}
            {mobileTab === 'MIX' && (
              <div className="mobile-section">
                <Mixer />
              </div>
            )}
            {mobileTab === 'QUEUE' && (
              <div className="mobile-section queue-mobile">
                <TrackLoader />
                <TrackQueue />
              </div>
            )}
            {mobileTab === 'FX' && (
              <div className="mobile-section fx-mobile">
                <FXSection />
                <AutoTunePanel />
                <HelpPanel />
              </div>
            )}
          </main>
          <nav className="mobile-nav" aria-label="Navigation principale">
            {MOBILE_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`mnav-btn ${mobileTab === t.id ? 'active' : ''}`}
                style={{ ['--tab-accent' as string]: t.accent ?? '#2f7bff' }}
                onClick={() => useAppStore.getState().setMobileTab(t.id)}
                data-guide={`tab-${t.id}`}
              >
                <span className="mnav-label">{t.label}</span>
                <span className="mnav-sub">{t.sub}</span>
                {t.id === 'QUEUE' && trackCount > 0 && <span className="mnav-badge">{trackCount}</span>}
              </button>
            ))}
          </nav>
        </>
      ) : (
        <>
          <main className="stage">
            <Deck deckId="A" />
            <Mixer />
            <Deck deckId="B" />
          </main>

          <section className="dock">
            <div className="dock-tabs" role="tablist" aria-label="Panneaux">
              {DOCK_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={dockTab === t.id}
                  className={`dock-tab ${dockTab === t.id ? 'active' : ''}`}
                  onClick={() => useAppStore.getState().setDockTab(t.id)}
                  data-guide={`dock-${t.id}`}
                >
                  {t.label}
                  {t.id === 'queue' && trackCount > 0 && <span className="dock-badge">{trackCount}</span>}
                  {t.id === 'fx' && fxActiveCount > 0 && <span className="dock-badge fx">{fxActiveCount}</span>}
                </button>
              ))}
            </div>
            <div className="dock-body">
              {dockTab === 'queue' && (
                <div className="dock-page queue-page">
                  <TrackLoader />
                  <TrackQueue />
                </div>
              )}
              {dockTab === 'fx' && (
                <div className="dock-page">
                  <FXSection />
                </div>
              )}
              {dockTab === 'autotune' && (
                <div className="dock-page">
                  <AutoTunePanel />
                </div>
              )}
              {dockTab === 'help' && (
                <div className="dock-page">
                  <HelpPanel />
                </div>
              )}
            </div>
          </section>
        </>
      )}

      <Toasts />
      <TutorialGuide open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
