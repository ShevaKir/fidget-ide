import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { App } from './App';
import { registerLanguageCommand } from './commands';
import { setupI18n } from './i18n';
import './styles/global.css';
import { TooltipProvider } from './ui';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const i18n = await setupI18n();
registerLanguageCommand((language) => void i18n.changeLanguage(language));

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <TooltipProvider delayDuration={400}>
        <App />
      </TooltipProvider>
    </I18nextProvider>
  </StrictMode>,
);
