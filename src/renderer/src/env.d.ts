import type { FidgetApi } from '../../shared/ipc';

declare global {
  interface Window {
    fidget: FidgetApi;
  }
}
