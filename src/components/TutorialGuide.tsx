import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useAppStore, type AppState } from '../state/store';
import { useIsMobile } from '../hooks';
import type { DeckId } from '../types';
import { TUTORIAL_PATHS, getTutorialPath } from '../tutorial/defs';
import { createTutorialFlags } from '../tutorial/types';
import type { TutorialFlagKey, TutorialFlags, TutorialPathId } from '../tutorial/types';
import { wait } from '../tutorial/actions';
import { TutorialSpotlight } from './TutorialSpotlight';

const ACCEPT = 'audio/*,video/mp4,.mp3,.wav,.aac,.m4a,.ogg,.oga,.opus,.flac,.webm,.aiff,.aif';

export function TutorialGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, setState] = useState<AppState>(() => useAppStore.getState());
  const isMobile = useIsMobile(1023);
  const [pathId, setPathId] = useState<TutorialPathId>('quick');
  const [stepIndex, setStepIndex] = useState(0);
  const [flags, setFlags] = useState<TutorialFlags>(() => createTutorialFlags());
  const [collapsed, setCollapsed] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finalDone, setFinalDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const path = useMemo(() => getTutorialPath(pathId), [pathId]);
  const safeIndex = Math.min(stepIndex, path.steps.length - 1);
  const step = path.steps[safeIndex];

  // Abonnement au store uniquement quand le guide est ouvert (aucun coût au repos).
  useEffect(() => {
    if (!open) return;
    setState(useAppStore.getState());
    return useAppStore.subscribe((s) => setState(s));
  }, [open]);

  // Écoute passive des actions de l'utilisateur pour alimenter les critères.
  useEffect(() => {
    if (!open) return;
    const fxOn = (['A', 'B'] as DeckId[]).some((id) =>
      Object.values(state.decks[id].fx).some((fx) => fx.enabled),
    );
    setFlags((prev) => {
      const next = { ...prev };
      let changed = false;
      const mark = (key: TutorialFlagKey, cond: boolean) => {
        if (cond && !next[key]) {
          next[key] = true;
          changed = true;
        }
      };
      mark('heardA', state.decks.A.playing);
      mark('heardB', state.decks.B.playing);
      mark('aStarted', state.decks.A.playing);
      mark('bStarted', state.decks.B.playing);
      mark('fxTriggered', fxOn);
      mark('crossfaderLeft', state.master.crossfader <= 0.05);
      mark('crossfaderRight', state.master.crossfader >= 0.85);
      return changed ? next : prev;
    });
  }, [open, state]);

  // Fermeture au clavier.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Bascule automatique sur le bon onglet et scroll vers le contrôle principal.
  useEffect(() => {
    if (!open) return;
    const view = step.view;
    if (isMobile && view?.mobileTab) {
      useAppStore.getState().setMobileTab(view.mobileTab);
    }
    if (!isMobile && view?.dockTab) {
      useAppStore.getState().setDockTab(view.dockTab);
    }
    const timer = window.setTimeout(() => {
      const panelEl = document.querySelector<HTMLElement>('.tutorial-panel');
      const panelRect = panelEl?.getBoundingClientRect();
      const vh = window.innerHeight;
      // Sur mobile le panneau occupe le bas de l'écran : on garde la cible dans la zone visible au-dessus.
      const visibleBottom = isMobile && panelRect ? Math.max(180, panelRect.top - 12) : vh - 8;
      const desiredCenter = Math.max(90, visibleBottom * 0.5);
      for (const key of step.targets) {
        const el = document.querySelector<HTMLElement>(`[data-guide="${key}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        if (r.top < 8 || r.bottom > visibleBottom) {
          const delta = r.top + r.height / 2 - desiredCenter;
          if (Math.abs(delta) > 8) window.scrollBy({ top: delta, behavior: 'auto' });
          break;
        }
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, pathId, safeIndex, isMobile, step]);

  useEffect(() => {
    setError(null);
  }, [pathId, safeIndex]);

  if (!open) return null;

  const validation = step.validate({ state, flags });
  const isLast = safeIndex >= path.steps.length - 1;

  const selectPath = (id: TutorialPathId) => {
    if (id === pathId) return;
    setPathId(id);
    setStepIndex(0);
    setCompleted(false);
    setFinalDone(false);
    setError(null);
    setFlags(createTutorialFlags());
    // Le parcours Pirate → Korean utilise une autre paire de morceaux : on bascule sur FILE.
    if (id === 'pirateKorean') {
      if (isMobile) useAppStore.getState().setMobileTab('QUEUE');
      else useAppStore.getState().setDockTab('queue');
    }
  };

  const restart = () => {
    setStepIndex(0);
    setCompleted(false);
    setFinalDone(false);
    setError(null);
    setFlags(createTutorialFlags());
  };

  const goNext = () => {
    setError(null);
    if (isLast) {
      setCompleted(true);
      return;
    }
    setStepIndex(safeIndex + 1);
  };

  const runDemo = async () => {
    if (!step.demo || busy) return;
    setBusy(true);
    setError(null);
    try {
      await step.demo({
        pairId: path.pairId,
        setFlag: (key, value = true) =>
          setFlags((prev) => (prev[key] === value ? prev : { ...prev, [key]: value })),
        wait,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      useAppStore.getState().pushToast('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const runFinalDemo = async () => {
    if (!path.finalDemo || busy) return;
    setBusy(true);
    setFinalDone(false);
    setError(null);
    try {
      await path.finalDemo({
        pairId: path.pairId,
        setFlag: (key, value = true) =>
          setFlags((prev) => (prev[key] === value ? prev : { ...prev, [key]: value })),
        wait,
      });
      setFinalDone(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      useAppStore.getState().pushToast('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const onLocalFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.currentTarget.value = '';
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await useAppStore.getState().importFiles(files);
      useAppStore.getState().pushToast(
        'success',
        `${files.length} fichier${files.length > 1 ? 's' : ''} importé${files.length > 1 ? 's' : ''}. Chargez-les sur A et B (onglet FILE) ou relancez la démo.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const trackA = state.tracks.find((t) => t.id === state.decks.A.trackId) ?? null;
  const trackB = state.tracks.find((t) => t.id === state.decks.B.trackId) ?? null;

  return (
    <>
      <TutorialSpotlight targets={step.targets} active={open && !collapsed} />
      <aside
        id="tutorial-panel"
        className={`tutorial-panel${collapsed ? ' collapsed' : ''}`}
        aria-label="Didacticiel interactif"
      >
        <div className="tutorial-head">
          <div className="tutorial-brand">
            <span className="tutorial-dot" />
            <span>DIDACTICIEL</span>
            <span className="tutorial-opt">OPT-IN</span>
          </div>
          <div className="tutorial-head-actions">
            <button
              type="button"
              className="tutorial-icon-btn"
              onClick={() => setCollapsed((v) => !v)}
              title={collapsed ? 'Déplier le didacticiel' : 'Réduire le didacticiel'}
              aria-label={collapsed ? 'Déplier le didacticiel' : 'Réduire le didacticiel'}
            >
              {collapsed ? '▴' : '▾'}
            </button>
            <button
              type="button"
              className="tutorial-icon-btn"
              onClick={onClose}
              title="Fermer le didacticiel"
              aria-label="Fermer le didacticiel"
            >
              ✕
            </button>
          </div>
        </div>

        {collapsed ? (
          <div className="tutorial-collapsed-bar">
            <span className="tutorial-collapsed-label">
              {path.label} · {safeIndex + 1}/{path.steps.length} · {step.title}
            </span>
            <button type="button" className="chip tiny" onClick={() => setCollapsed(false)}>
              REPRENDRE
            </button>
          </div>
        ) : (
          <div className="tutorial-body">
            <div className="tutorial-modes" role="tablist" aria-label="Parcours du didacticiel">
              {TUTORIAL_PATHS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={p.id === pathId}
                  className={`tutorial-mode${p.id === pathId ? ' active' : ''}`}
                  onClick={() => selectPath(p.id)}
                  data-guide={`tutorial-mode-${p.id}`}
                >
                  <span className="tutorial-mode-label">{p.label}</span>
                  <span className="tutorial-mode-sub">{p.sub}</span>
                </button>
              ))}
            </div>

            <div className="tutorial-warning">
              <b>À RETENIR</b> {path.warning}
            </div>

            {completed ? (
              <div className="tutorial-complete">
                <div className="tutorial-complete-title">PARCOURS TERMINÉ</div>
                <p>
                  {path.id === 'quick'
                    ? 'Tu as transformé les 30 premières secondes (0–30 s) de Standard en version Aurora.'
                    : path.id === 'full'
                      ? 'Tu as transformé toute la musique Standard en version Aurora.'
                      : 'Tu as préparé une transition propre de Pirate Drop vers Korean.'}{' '}
                  Écoute maintenant la démo de ce que tu as appris.
                </p>
                {error && (
                  <div className="tutorial-error" role="alert">
                    {error}
                  </div>
                )}
                <button
                  type="button"
                  className="btn tutorial-demo-btn tutorial-final-demo"
                  disabled={busy || !path.finalDemo}
                  onClick={() => void runFinalDemo()}
                >
                  {busy
                    ? 'DÉMO EN COURS…'
                    : finalDone
                      ? `↻ REJOUER — ${path.finalDemoLabel ?? 'DÉMO DE CE QUE TU AS APPRIS'}`
                      : `▶ ${path.finalDemoLabel ?? 'DÉMO DE CE QUE TU AS APPRIS'}`}
                </button>
                {finalDone && (
                  <div className="tutorial-demo-done">
                    ✓ Démo jouée — tu peux la rejouer ou fermer le guide pour mixer librement.
                  </div>
                )}
                <div className="tutorial-actions">
                  <button type="button" className="btn small" disabled={busy} onClick={restart}>
                    RECOMMENCER
                  </button>
                  <button type="button" className="btn small" disabled={busy} onClick={onClose}>
                    FERMER LE GUIDE
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="tutorial-progress-top">
                  <span className="tutorial-step-count">
                    ÉTAPE {safeIndex + 1}/{path.steps.length}
                  </span>
                  <span className="tutorial-step-title">{step.title}</span>
                </div>
                <div className="tutorial-segments" aria-hidden="true">
                  {path.steps.map((s, i) => (
                    <span
                      key={s.id}
                      className={`tutorial-segment${
                        i < safeIndex ? ' done' : i === safeIndex ? ' current' : ''
                      }`}
                    />
                  ))}
                </div>

                <p className="tutorial-instruction">{step.instruction}</p>
                {step.hint && <div className="tutorial-hint">{step.hint}</div>}

                <div className={`tutorial-criterion${validation ? ' ok' : ''}`} data-valid={validation ? '1' : '0'}>
                  <span className="tut-check">{validation ? '✓' : '○'}</span>
                  <span>
                    <b>Critère :</b> {step.criterion}
                  </span>
                </div>

                {error && (
                  <div className="tutorial-error" role="alert">
                    {error}
                  </div>
                )}

                <div className="tutorial-actions">
                  <button
                    type="button"
                    className="btn small"
                    disabled={safeIndex === 0 || busy}
                    onClick={() => {
                      setError(null);
                      setStepIndex(Math.max(0, safeIndex - 1));
                    }}
                  >
                    ◀ PRÉC.
                  </button>
                  <button
                    type="button"
                    className="btn small tutorial-demo-btn"
                    disabled={busy || !step.demo}
                    onClick={() => void runDemo()}
                    title="Appliquer automatiquement la configuration suggérée pour cette étape"
                  >
                    {busy ? 'DÉMO…' : step.demoLabel ?? 'DÉMO / AUTO'}
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy || !validation}
                    onClick={goNext}
                  >
                    {isLast ? 'TERMINER' : 'SUIVANT ▶'}
                  </button>
                </div>

                {!validation && (
                  <button type="button" className="tutorial-skip" onClick={goNext} disabled={busy}>
                    Passer cette étape sans valider
                  </button>
                )}
              </>
            )}

            <div className="tutorial-footer">
              <div className="tutorial-tracks">
                <span>
                  <b>A</b> {trackA ? trackA.name : '—'}
                </span>
                <span>
                  <b>B</b> {trackB ? trackB.name : '—'}
                </span>
              </div>
              <div className="tutorial-footer-actions">
                <input
                  ref={fileRef}
                  type="file"
                  className="visually-hidden"
                  accept={ACCEPT}
                  multiple
                  onChange={(e) => void onLocalFiles(e)}
                />
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                  title="Importer vos propres fichiers audio locaux (fallback si les versions du projet sont absentes)"
                >
                  ＋ FICHIERS LOCAUX
                </button>
              </div>
              <div className="tutorial-source">
                Audio : fichiers du projet <code>song/…</code> si présents, sinon vos morceaux chargés sur A/B ou importés localement.
              </div>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
