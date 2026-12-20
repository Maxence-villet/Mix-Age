import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { useAppStore } from './state/store';
import { getEngine } from './audio/engine';

// Point d'inspection réservé au développement et aux tests automatisés (aucune persistance).
if (import.meta.env.DEV) {
  (window as unknown as { __mixage?: unknown }).__mixage = { store: useAppStore, getEngine };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
