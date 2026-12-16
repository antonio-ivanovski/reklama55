import { afterEach } from 'bun:test'
import * as nativeWebStreams from 'node:stream/web'

import { GlobalRegistrator } from '@happy-dom/global-registrator'

GlobalRegistrator.register({ url: 'https://reklama55.test/mk' })

// Keep standards-compliant native web streams for the AI SDK's import-time
// TransformStream subclasses (happy-dom's stream classes are incompatible).
Object.assign(globalThis, {
  ReadableStream: nativeWebStreams.ReadableStream,
  TransformStream: nativeWebStreams.TransformStream,
  TextDecoderStream: nativeWebStreams.TextDecoderStream,
})

// Import RTL only after the DOM globals exist, otherwise `screen` binds before document.body.
const { cleanup } = await import('@testing-library/react')

afterEach(() => {
  cleanup()
})
