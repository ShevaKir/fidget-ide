import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { App } from './App';
import { setupI18n } from './i18n';
import './styles/global.css';
import { TooltipProvider } from './ui';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const context = await window.fidget.getContext();
const i18n = await setupI18n(context.language);

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <TooltipProvider delayDuration={400}>
        <App context={context} />
      </TooltipProvider>
    </I18nextProvider>
  </StrictMode>,
);
