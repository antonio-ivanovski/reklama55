declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  export interface LibheifImageData {
    width: number
    height: number
    data: Uint8ClampedArray<ArrayBuffer>
  }

  export interface LibheifImage {
    get_width(): number
    get_height(): number
    is_primary(): boolean
    display(
      imageData: LibheifImageData,
      callback: (imageData: LibheifImageData | null) => void,
    ): void
    free(): void
  }

  export interface LibheifDecoder {
    decoder: unknown
    decode(buffer: Uint8Array): LibheifImage[]
  }

  export interface LibheifDecoderConstructor {
    new (): LibheifDecoder
  }

  export interface LibheifModule {
    HeifDecoder: LibheifDecoderConstructor
    heif_context_free(context: unknown): void
  }

  export default function createLibheif(options?: {
    wasmBinary?: Uint8Array
  }): Promise<LibheifModule>
}
