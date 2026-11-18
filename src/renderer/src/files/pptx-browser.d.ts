/** The part of pptx-browser the slides preview uses; the package ships no types. */
declare module 'pptx-browser' {
  export class PptxRenderer {
    readonly slideCount: number;
    load(
      source: File | Blob | ArrayBuffer | Uint8Array,
      onProgress?: (progress: number, message: string) => void,
    ): Promise<void>;
    renderSlide(index: number, canvas: HTMLCanvasElement, width?: number): Promise<void>;
    destroy(): void;
  }
}
