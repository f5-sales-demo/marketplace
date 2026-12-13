import { fileURLToPath } from 'node:url';

interface ExtensionApi {
  integrations: { register<_T>(definition: unknown): unknown };
}

export default function firecrawlIntegration(pi: ExtensionApi) {
  pi.integrations.register({
    id: 'firecrawl',
    name: 'Firecrawl',
    plugin: 'firecrawl',
    kind: 'local',
    setup: {
      pluginDependencies: [],
      requiredEnvironment: [],
      profileFields: [],
      steps: [],
      verification: [
        {
          argv: ['python3', fileURLToPath(new URL('../scripts/firecrawl_status.py', import.meta.url)), '--check'],
          timeoutMs: 15_000,
        },
      ],
    },
    async probe(signal?: AbortSignal) {
      let url: URL;
      try {
        url = new URL(process.env.FIRECRAWL_API_URL ?? 'http://127.0.0.1:3002/');
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
          throw new Error('Invalid endpoint');
        url.pathname = `${url.pathname.replace(/\/+$/, '')}/`;
      } catch {
        return { state: 'setup_required', reason: 'invalid_configuration' };
      }
      const timeout = AbortSignal.timeout(5_000);
      try {
        const response = await fetch(url.toString(), {
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          redirect: 'error',
        });
        if (response.status === 401 || response.status === 403)
          return { state: 'unavailable', reason: 'permission_denied' };
        if (response.status === 429) return { state: 'rate_limited', reason: 'rate_limited' };
        if (response.status >= 500) return { state: 'unavailable', reason: 'network' };
        if (!response.ok) return { state: 'error', reason: 'invalid_response' };
        try {
          const body = await response.json();
          return body?.message === 'Firecrawl API' && body?.documentation_url === 'https://docs.firecrawl.dev'
            ? { state: 'ready' }
            : { state: 'error', reason: 'invalid_response' };
        } catch {
          signal?.throwIfAborted();
          if (timeout.aborted) return { state: 'unavailable', reason: 'network' };
          return { state: 'error', reason: 'invalid_response' };
        }
      } catch {
        signal?.throwIfAborted();
        return { state: 'unavailable', reason: 'network' };
      }
    },
  });
}
