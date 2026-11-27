import { z } from 'zod';

/** Stored in app settings from 0.3.5; the settings tab shows them in 0.3.6 (D-133). */
export const notificationSettingsSchema = z.object({
  permission: z.boolean(),
  finished: z.boolean(),
  error: z.boolean(),
  sound: z.boolean(),
  trayBadge: z.boolean(),
  onlyUnfocused: z.boolean(),
});

export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export const defaultNotificationSettings: NotificationSettings = {
  permission: true,
  finished: true,
  error: true,
  sound: true,
  trayBadge: true,
  onlyUnfocused: true,
};

/** Fields saved by an older version fall back to their defaults. */
export function parseNotificationSettings(value: unknown): NotificationSettings {
  const saved = notificationSettingsSchema.partial().safeParse(value);
  return { ...defaultNotificationSettings, ...(saved.success ? saved.data : {}) };
}
