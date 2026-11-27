import { create } from 'zustand';
import { defaultAppSettings, type AppSettings } from '../../../shared/app-settings';
import { defaultNotificationSettings } from '../../../shared/notifications';

interface AppSettingsState {
  /** Null until main answers. */
  value: AppSettings | null;
  /** A section the settings tab scrolls to once, then forgets. */
  focusSection: 'claude' | null;
  update(change: Partial<AppSettings>): void;
}

/** App-wide settings from main: the same in every window. */
export const useAppSettings = create<AppSettingsState>((set, get) => ({
  value: null,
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

/** Subscribes once per window; later calls do nothing. */
export function connectAppSettings(): void {
  if (connected) return;
  connected = true;
  window.fidget.onAppSettingsChanged((value) => useAppSettings.setState({ value }));
  void window.fidget.getAppSettings().then((value) => useAppSettings.setState({ value }));
}
