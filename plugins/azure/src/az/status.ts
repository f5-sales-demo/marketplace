export function retryAfterMsFromHeaders(text: string, now = Date.now()): number | undefined {
  const retryAfter = text.match(/(?:^|\r?\n)retry-after:\s*([^\r\n]+)/i)?.[1]?.trim();
  if (retryAfter && /^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
  if (retryAfter) {
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.max(0, retryAt - now);
  }
  const reset = text.match(/(?:^|\r?\n)x-ratelimit-reset:\s*(\d+)/i)?.[1];
  return reset ? Math.max(0, Number(reset) * 1000 - now) : undefined;
}

export function azureFailure(stderr: string) {
  if (/rate limit|too many requests|throttl|\b429\b/i.test(stderr))
    return { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: retryAfterMsFromHeaders(stderr) } as const;
  if (/authorizationfailed|insufficient privileges|denied|forbidden|\b403\b/i.test(stderr))
    return { state: 'unavailable', reason: 'permission_denied' } as const;
  if (/connect|network|timed? out|could not resolve|temporary failure/i.test(stderr))
    return { state: 'unavailable', reason: 'network' } as const;
  if (/expired|aadsts(?:50058|50173|70043|700082)|interaction_required|invalid_grant/i.test(stderr))
    return { state: 'setup_required', reason: 'expired' } as const;
  if (/az login|no subscriptions? found|not authenticated|\b401\b/i.test(stderr))
    return { state: 'setup_required', reason: 'not_authenticated' } as const;
  return { state: 'error', reason: 'invalid_response' } as const;
}
