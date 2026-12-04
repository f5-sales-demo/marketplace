/** Keep the AWS document body, excluding navigation and page-build metadata.
 * Material markup and links remain byte-bound; missing/duplicate bodies fail.
 */
export function extractAwsResearchDocument(
  body: string,
  bodyId: 'main-col-body' | 'search-agreements' = 'main-col-body',
): string {
  if (!['main-col-body', 'search-agreements'].includes(bodyId)) throw new Error('Unsupported AWS document body');
  const bodyPattern =
    bodyId === 'search-agreements'
      ? /\s+id\s*=\s*(?:"search-agreements"|'search-agreements')(?=\s|>)/i
      : /\s+id\s*=\s*(?:"main-col-body"|'main-col-body')(?=\s|>)/i;
  if (!/<html[\s>]/i.test(body)) throw new Error('AWS guide did not contain an HTML document');
  const tokens =
    /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<\/?div\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  const documents: string[] = [];
  let start = -1;
  let depth = 0;
  for (const match of body.matchAll(tokens)) {
    const tag = match[0];
    if (!/^<\/?div\b/i.test(tag)) continue;
    const closing = /^<\/div\b/i.test(tag);
    if (start >= 0 && !closing && bodyPattern.test(tag)) {
      throw new Error('AWS guide document body is incomplete or ambiguous');
    }
    if (start < 0) {
      if (!closing && bodyPattern.test(tag)) {
        start = (match.index ?? 0) + tag.length;
        depth = 1;
      }
      continue;
    }
    depth += closing ? -1 : 1;
    if (depth === 0) {
      documents.push(body.slice(start, match.index));
      start = -1;
    }
  }
  if (start >= 0 || documents.length !== 1) throw new Error('AWS guide document body is incomplete or ambiguous');
  return documents[0];
}
