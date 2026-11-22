import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { App } from './App';
import { setupI18n } from './i18n';
import './styles/global.css';
import { TooltipProvider } from './ui';

/**
 * Hints wait until the pointer rests on a control, so moving across the window does not
 * flash them. Each one waits anew, even right after another hint: no instant chain.
 */
const TOOLTIP_DELAY_MS = 2000;
const TOOLTIP_SKIP_MS = 0;

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const context = await window.fidget.getContext();
const i18n = await setupI18n(context.language);

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <TooltipProvider delayDuration={TOOLTIP_DELAY_MS} skipDelayDuration={TOOLTIP_SKIP_MS}>
        <App context={context} />
      </TooltipProvider>
    </I18nextProvider>
  </StrictMode>,
);
