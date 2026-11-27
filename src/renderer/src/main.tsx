import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { App } from './App';
import { setupI18n } from './i18n';
import './styles/global.css';
import { connectAppSettings } from './store/appSettings';
import { HintsProvider } from './ui';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const context = await window.fidget.getContext();
const i18n = await setupI18n(context.language);
connectAppSettings();

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <HintsProvider>
        <App context={context} />
      </HintsProvider>
    </I18nextProvider>
  </StrictMode>,
);
