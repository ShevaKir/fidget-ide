import { create } from 'zustand';
import {
  DEFAULT_SCROLLBAR_SIZE,
  defaultAppSettings,
  type AppSettings,
  type ScrollbarSize,
} from '../../../shared/app-settings';
import { defaultNotificationSettings } from '../../../shared/notifications';

/** The sections of the settings tab, in the order of its menu (D-147). */
export const settingsSections = [
  'general',
  'notifications',
  'terminal',
  'environment',
  'variables',
] as const;
export type SettingsSection = (typeof settingsSections)[number];

interface AppSettingsState {
  /** Null until main answers. */
  value: AppSettings | null;
  /** The section the settings tab shows; kept while the app runs. */
  section: SettingsSection;
  /** A part of the section the tab scrolls to once, then forgets. */
  focusSection: 'claude' | null;
  update(change: Partial<AppSettings>): void;
}

/** App-wide settings from main: the same in every window. */
export const useAppSettings = create<AppSettingsState>((set, get) => ({
  value: null,
  section: 'general',
  focusSection: null,
  update: (change) => {
    const current = get().value ?? {
      ...defaultAppSettings,
      notifications: defaultNotificationSettings,
    };
    const next = { ...current, ...change };
    set({ value: next });
    void window.fidget.setAppSettings(next);
  },
}));

let connected = false;

/** `scrollbars.css` reads these; a thin bar keeps less transparent space around its thumb. */
function applyScrollbarSize(size: ScrollbarSize): void {
  const inset = size <= 6 ? 1 : size >= 12 ? 3 : 2;
  const root = document.documentElement.style;
  root.setProperty('--scrollbar-size', `${size}px`);
  root.setProperty('--scrollbar-inset', `${inset}px`);
}

/** Subscribes once per window; later calls do nothing. */
export function connectAppSettings(): void {
  if (connected) return;
  connected = true;
  useAppSettings.subscribe((state) =>
    applyScrollbarSize(state.value?.scrollbarSize ?? DEFAULT_SCROLLBAR_SIZE),
  );
  window.fidget.onAppSettingsChanged((value) => useAppSettings.setState({ value }));
  void window.fidget.getAppSettings().then((value) => useAppSettings.setState({ value }));
}
