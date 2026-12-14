import type { MorphixApi } from '../shared/contracts';

declare global {
  interface Window {
    morphix: MorphixApi;
  }
}

export {};
