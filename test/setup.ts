import { afterEach } from 'bun:test'

import { GlobalRegistrator } from '@happy-dom/global-registrator'

GlobalRegistrator.register({ url: 'https://reklama55.test/mk' })

// Import RTL only after the DOM globals exist, otherwise `screen` binds before document.body.
const { cleanup } = await import('@testing-library/react')

afterEach(() => {
  cleanup()
})
