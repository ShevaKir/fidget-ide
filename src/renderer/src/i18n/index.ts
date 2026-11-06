import { initReactI18next } from 'react-i18next';
import { createI18n, type Language } from '../../../shared/i18n';

export async function setupI18n(language: Language) {
  const i18n = await createI18n(language);
  i18n.use(initReactI18next);
  initReactI18next.init(i18n);
  window.fidget.onLanguageChanged((next) => void i18n.changeLanguage(next));
  return i18n;
}
