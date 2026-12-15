import handler from '@tanstack/react-start/server-entry'

export { Reklama5ProxyContainer } from './server/reklama5-proxy.server'

export default {
  fetch(request: Request) {
    return handler.fetch(request)
  },
} satisfies ExportedHandler<Env>
