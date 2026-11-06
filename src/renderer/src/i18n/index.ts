import { initReactI18next } from 'react-i18next';
import { createI18n, resolveLanguage } from '../../../shared/i18n';

export async function setupI18n() {
  const i18n = await createI18n(resolveLanguage(navigator.language));
  i18n.use(initReactI18next);
  initReactI18next.init(i18n);
  return i18n;
}
