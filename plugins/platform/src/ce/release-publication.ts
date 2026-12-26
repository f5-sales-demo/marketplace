export const SMSV2_RELEASE = Object.freeze({
  repository: 'f5-sales-demo/api-specs-enriched',
  tag: 'v12.5.4',
  commit: '02cd65f02dccbc76f5f7a65097a0d6b84478f8c3',
  version: '12.5.4',
  contractVersion: '7.4.0',
  assets: Object.freeze({
    'api-catalog.json': 'sha256:b814c6d52bb0944fa9fad0d27850ae003aeac05ae9df7027e89b9e19ed25adb1',
    'concurrency_contracts.json': 'sha256:7808e868d2f18d97a9098c95021b151dbd892c98a1fff3fcc056a1b92482135e',
    'enrichment-coverage.json': 'sha256:a01a52b5859a77b9b1e1d025ff9b3ff2598fe28cde2e9d0e54ae947beef24cb3',
    'f5xc-api-specs-v12.5.4.zip': 'sha256:df2da2a39909e46d574fa48b72a1c5002dbe1dd372a90f2621b3cf4373fe60ef',
    'gcp-operational-health-v2.json': 'sha256:3fe0708d3a602a2b8fc5c73aaa636e6843fd3ab755e500c44b80f2fd9d414f0e',
    'gcp-operational-qualification-v2.json': 'sha256:a908e8644fbc246382518f5632089cf44acffc1cbc147d0feb0c845345897b8b',
    'index.json': 'sha256:2d50d430161953f227b6af5a61565a41bd85740ec63c27b95ef5f52d66e588a5',
    'minimal-export-defaults.json': 'sha256:bb793158a827e0b60900e0e89031660015f3ab5729583c2b01968a85215a2404',
    'openapi.json': 'sha256:658c9001c1aa350c3aee11cc759b7048e554b1965e36fe399f02c9da419bd897',
    'smsv2-contract-manifest.json': 'sha256:5bac6e0f6ec93d5c3524542d4955375677e7101cd168b37785210a0e17e37bfc',
    'smsv2-contract.json': 'sha256:26b482365c5eb039dbece5caffc5c9fb941c55f46f7289cd670624bf2e4e4d26',
    'smsv2-evidence-receipt.json': 'sha256:a19494cc47c42c539f9c7f329744a8a7676b9ab5864b69ced9975e1d16c456a6',
    'smsv2_parity_manifest.json': 'sha256:e2a7c02bd85061b469e7f3f168d9411cdd4588079f883360a4bff70396c4e9ee',
    'upstream-contract-changes.json': 'sha256:44f5ea708969bca3c65a96d13f6f9262abe7f055ab0b42dd24f3363007887149',
    'upstream-contract-removals.json': 'sha256:26e8fc3db8267e9cacc6476a1091ec5d2626d83f9d5922bcea7805ab6f9bccae',
  }),
});

const REPOSITORY = SMSV2_RELEASE.repository;
const RELEASE_TAG = SMSV2_RELEASE.tag;
const RELEASE_URL = `https://api.github.com/repos/${REPOSITORY}/releases/tags/${RELEASE_TAG}`;
const TAG_URL = `https://api.github.com/repos/${REPOSITORY}/commits/${RELEASE_TAG}`;
type Fetcher = typeof fetch;

/** Credentials stay in memory and go only to pinned, nonredirecting metadata GETs. */
export function createSmsv2ReleaseFetch(
  fetcher: Fetcher = fetch,
  env: Record<string, string | undefined> = process.env,
): Fetcher {
  return (async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const base = `https://api.github.com/repos/${REPOSITORY}`;
    const metadata =
      [RELEASE_URL, TAG_URL, `${base}/git/ref/tags/${RELEASE_TAG}`].includes(url.href) ||
      (url.origin === 'https://api.github.com' &&
        !url.search &&
        !url.hash &&
        new RegExp(`^/repos/${REPOSITORY}/git/tags/[a-f0-9]{40}$`).test(url.pathname));
    if (!metadata || url.username || url.password) return fetcher(input, init);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (
      method !== 'GET' ||
      init?.body != null ||
      (input instanceof Request && input.body !== null) ||
      headers.has('Authorization')
    )
      throw new Error('Exact unauthenticated metadata GET required');
    const token = env.GH_TOKEN ?? env.GITHUB_TOKEN;
    if (token !== undefined) {
      if (!/^[A-Za-z0-9_]{16,8192}$/.test(token)) throw new Error('Invalid GitHub read credential');
      headers.set('Authorization', `Bearer ${token}`);
    }
    const caller = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const timeout = AbortSignal.timeout(60_000);
    const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
    signal.throwIfAborted();
    return fetcher(input, { ...init, headers, redirect: 'error', signal });
  }) as Fetcher;
}
