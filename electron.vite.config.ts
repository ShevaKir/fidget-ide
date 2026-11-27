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
  // Frames for Mermaid diagrams, Word documents and diffs (src/renderer/*.html).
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
 * Frames that show files with libraries that style through inline styles: Mermaid
 * diagrams, Word documents, the Monaco diff (its worker falls under script-src) and the
 * xterm.js terminal. Styles are open there, scripts stay the app's own.
 */
const FRAME_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  // Fonts embedded in a Word document.
  "font-src 'self' data: blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Vite's dev server also needs its HMR socket here.
const FRAME_DEV_CSP = `${FRAME_CSP}; connect-src 'self' ws://localhost:*`;

function cspPlugin(): Plugin {
  return {
    name: 'fidget-csp',
    transformIndexHtml(html, ctx) {
      const csp = ctx.server ? DEV_CSP : PROD_CSP;
      const frame = ctx.server ? FRAME_DEV_CSP : FRAME_CSP;
      return html.replace('__CSP__', csp).replace('__FRAME_CSP__', frame);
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
          document: resolve(import.meta.dirname, 'src/renderer/document.html'),
          diff: resolve(import.meta.dirname, 'src/renderer/diff.html'),
          terminal: resolve(import.meta.dirname, 'src/renderer/terminal.html'),
        },
      },
    },
  },
});
