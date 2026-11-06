export const IpcChannel = {
  GetDiagnostics: 'app:get-diagnostics',
} as const;

export interface Diagnostics {
  appVersion: string;
  electronVersion: string;
  platform: string;
  claudePath: string | null;
}

export interface FidgetApi {
  getDiagnostics(): Promise<Diagnostics>;
}
