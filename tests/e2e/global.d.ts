import type { FidgetApi } from '../../src/shared/ipc';

declare global {
  interface Window {
    fidget: FidgetApi;
  }
}
