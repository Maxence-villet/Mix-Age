import type { AppState } from '../state/store';
import type { DockTab, MobileTab } from '../types';

export type TutorialPathId = 'quick' | 'full' | 'pirateKorean';
export type TutorialPairId = 'sakura' | 'pirateKorean';

export interface TutorialFlags {
  heardA: boolean;
  heardB: boolean;
  aStarted: boolean;
  bStarted: boolean;
  fxTriggered: boolean;
  crossfaderLeft: boolean;
  crossfaderRight: boolean;
}

export type TutorialFlagKey = keyof TutorialFlags;

export function createTutorialFlags(): TutorialFlags {
  return {
    heardA: false,
    heardB: false,
    aStarted: false,
    bStarted: false,
    fxTriggered: false,
    crossfaderLeft: false,
    crossfaderRight: false,
  };
}

export interface TutorialValidationContext {
  state: AppState;
  flags: TutorialFlags;
}

export interface TutorialDemoContext {
  pairId: TutorialPairId;
  setFlag: (key: TutorialFlagKey, value?: boolean) => void;
  wait: (ms: number) => Promise<void>;
  /** Permet d'interrompre une démo finale longue (bouton Arrêter, fermeture du guide…). */
  signal: AbortSignal;
}

export interface TutorialStepView {
  mobileTab?: MobileTab;
  dockTab?: DockTab;
}

export interface TutorialStep {
  id: string;
  title: string;
  /** Consigne courte affichée dans le panneau. */
  instruction: string;
  /** Critère de validation observable. */
  criterion: string;
  /** Astuce / avertissement spécifique à l'étape. */
  hint?: string;
  /** Clés `data-guide` des contrôles à mettre en évidence. */
  targets: string[];
  view?: TutorialStepView;
  validate: (ctx: TutorialValidationContext) => boolean;
  /** Libellé éventuel du bouton Démo / Auto-apply. */
  demoLabel?: string;
  demo?: (ctx: TutorialDemoContext) => Promise<void>;
}

export interface TutorialPath {
  id: TutorialPathId;
  pairId: TutorialPairId;
  label: string;
  sub: string;
  durationLabel: string;
  warning: string;
  steps: TutorialStep[];
  /** Démo finale automatique jouée après la fin du tutoriel. */
  finalDemoLabel?: string;
  finalDemo?: (ctx: TutorialDemoContext) => Promise<void>;
}
