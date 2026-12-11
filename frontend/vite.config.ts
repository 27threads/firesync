/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { i18nPlugin } from './i18nPlugin';

const apiProxyTarget = process.env.VITE_DEV_API_PROXY || 'http://localhost:8000';

// Dois builds: o normal gera a página em português (/); o do modo "en" gera /en/ com os textos trocados pelo
// dicionário, na mesma pasta dist. Em desenvolvimento, `npm run dev:en` abre a versão em inglês em /en/.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'en' ? [i18nPlugin(__dirname), react()] : [react()],
  build: {
    emptyOutDir: mode !== 'en',
    // Três páginas por idioma: o mapa, o Método e os Dados por área.
    rollupOptions: {
      input:
        mode === 'en'
          ? { main: resolve(__dirname, 'en/index.html'), metodo: resolve(__dirname, 'en/metodo/index.html'), dados: resolve(__dirname, 'en/dados/index.html') }
          : { main: resolve(__dirname, 'index.html'), metodo: resolve(__dirname, 'metodo/index.html'), dados: resolve(__dirname, 'dados/index.html') },
    },
  },
  // O JSON de exemplo fica em docs/ (fonte de verdade do contrato), fora da pasta do front.
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: {
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 5173,
    proxy: {
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test-setup.ts'],
  },
}));
