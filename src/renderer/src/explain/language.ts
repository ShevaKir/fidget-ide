import { languages, type Language } from '../../../shared/i18n';

/** The interface language, which the agent answers in (D-142). */
export function answerLanguage(code: string): Language {
  return (languages as readonly string[]).includes(code) ? (code as Language) : 'en';
}
