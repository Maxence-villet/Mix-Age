import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Le mode "https" (bun run dev:https) génère un certificat auto-signé.
// Indispensable pour ouvrir l'application depuis un téléphone sur le réseau local :
// les AudioWorklet exigent un contexte sécurisé (HTTPS ou localhost).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), ...(mode === 'https' ? [basicSsl()] : [])],
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
  build: {
    target: 'es2022',
  },
}));
