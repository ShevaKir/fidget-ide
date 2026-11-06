import i18next, { type i18n } from 'i18next';
import ICU from 'i18next-icu';
import en from './locales/en.json';
import uk from './locales/uk.json';

export const languages = ['en', 'uk'] as const;
export type Language = (typeof languages)[number];

const resources = {
  en: { translation: en },
  uk: { translation: uk },
};

/** Picks a supported language from a system locale such as `uk-UA`. */
export function resolveLanguage(locale: string | undefined): Language {
  return locale?.toLowerCase().startsWith('uk') ? 'uk' : 'en';
}

export async function createI18n(language: Language): Promise<i18n> {
  const instance = i18next.createInstance();
  await instance.use(ICU).init({
    lng: language,
    fallbackLng: 'en',
    resources,
    interpolation: { escapeValue: false },
  });
  return instance;
}
