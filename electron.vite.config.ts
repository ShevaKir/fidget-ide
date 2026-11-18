import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

const PROD_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  // blob: URLs come only from this page's own code: pictures inside PowerPoint slides.
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  // The hidden frame that draws Mermaid diagrams (src/renderer/diagram.html).
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Vite's dev server needs an inline React Refresh preamble and an HMR socket.
const DEV_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' ws://localhost:*",
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/**
 * The diagram frame allows inline styles, which Mermaid needs while it lays out an SVG.
 * Scripts stay limited to the app's own files, as in the main window.
 */
const DIAGRAM_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Vite's dev server also needs its HMR socket here.
const DIAGRAM_DEV_CSP = `${DIAGRAM_CSP}; connect-src 'self' ws://localhost:*`;

function cspPlugin(): Plugin {
  return {
    name: 'fidget-csp',
    transformIndexHtml(html, ctx) {
      const csp = ctx.server ? DEV_CSP : PROD_CSP;
      const diagram = ctx.server ? DIAGRAM_DEV_CSP : DIAGRAM_CSP;
      return html.replace('__CSP__', csp).replace('__DIAGRAM_CSP__', diagram);
    },
  };
}

export default defineConfig({
  main: {},
  preload: {
    build: {
      rollupOptions: {
        // Sandboxed preload scripts cannot be ES modules.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [react(), cspPlugin()],
    // font-src forbids data: URIs, so fonts must stay as separate files.
    build: {
      assetsInlineLimit: 0,
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/renderer/index.html'),
          diagram: resolve(import.meta.dirname, 'src/renderer/diagram.html'),
        },
      },
    },
  },
});
