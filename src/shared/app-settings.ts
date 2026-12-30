import { z } from 'zod';
import { dictationLanguageSchema, type DictationLanguage } from './dictation';
import { notificationSettingsSchema, type NotificationSettings } from './notifications';

function literals<T extends number>(values: readonly T[]) {
  return z.union(
    values.map((value) => z.literal(value)) as unknown as [
      z.ZodLiteral<T>,
      z.ZodLiteral<T>,
      ...z.ZodLiteral<T>[],
    ],
  );
}

/** Interface scale steps; 1 is the size the UI kit is drawn at. */
export const zoomLevels = [0.8, 0.9, 1, 1.1, 1.25, 1.5] as const;
export type ZoomLevel = (typeof zoomLevels)[number];
export const zoomSchema = literals(zoomLevels);

/** How long the pointer rests before a hint shows; 0 turns hints off. 2 s by default (D-118). */
export const hintDelays = [0, 500, 1000, 2000] as const;
export type HintDelay = (typeof hintDelays)[number];
export const hintDelaySchema = literals(hintDelays);
export const DEFAULT_HINT_DELAY: HintDelay = 2000;

/** Width of the app's own scroll bars in px (D-141). */
export const scrollbarSizes = [4, 6, 8, 12] as const;
export type ScrollbarSize = (typeof scrollbarSizes)[number];
export const scrollbarSizeSchema = literals(scrollbarSizes);
export const DEFAULT_SCROLLBAR_SIZE: ScrollbarSize = 8;

export const terminalFontSizes = [11, 12, 13, 14, 16, 18] as const;
export type TerminalFontSize = (typeof terminalFontSizes)[number];
export const terminalFontSizeSchema = literals(terminalFontSizes);
export const DEFAULT_TERMINAL_FONT_SIZE: TerminalFontSize = 13;

/** A program name or path; empty means the user's own shell. */
export const terminalShellSchema = z.string().trim().max(500);

export function parseOr<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const result = schema.safeParse(value);
  return result.success ? result.data : fallback;
}

/** What the settings tab edits, besides the language (D-133). */
export interface AppSettings {
  zoom: ZoomLevel;
  hintDelay: HintDelay;
  scrollbarSize: ScrollbarSize;
  notifications: NotificationSettings;
  terminalFontSize: TerminalFontSize;
  terminalShell: string;
  /** Chosen next to the microphone, not in the settings tab (D-174). */
  dictationLanguage: DictationLanguage;
  /** The first-run setup in Launcher was skipped or finished (D-149). */
  setupDismissed: boolean;
}

export const appSettingsSchema = z.object({
  zoom: zoomSchema,
  hintDelay: hintDelaySchema,
  scrollbarSize: scrollbarSizeSchema,
  notifications: notificationSettingsSchema,
  terminalFontSize: terminalFontSizeSchema,
  terminalShell: terminalShellSchema,
  dictationLanguage: dictationLanguageSchema,
  setupDismissed: z.boolean(),
});

export const defaultAppSettings: Omit<AppSettings, 'notifications'> = {
  zoom: 1,
  hintDelay: DEFAULT_HINT_DELAY,
  scrollbarSize: DEFAULT_SCROLLBAR_SIZE,
  terminalFontSize: DEFAULT_TERMINAL_FONT_SIZE,
  terminalShell: '',
  dictationLanguage: 'en',
  setupDismissed: false,
};
