import { describe, expect, it } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { analyzeCloudInit, renderCeCloudInit } from '../../src/ce/cloud-init';

describe('cloud-init safety', () => {
  it('renders a CE bootstrap without exposing the token in diagnostics', () => {
    const token = randomBytes(24).toString('hex');
    const rendered = renderCeCloudInit({ siteName: 'ce-demo', nodeName: 'ce-demo-1', token });
    const encoded = rendered.match(/content: (\S+)/)?.[1] ?? '';
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toContain(token);
    expect(rendered).not.toContain(token);
    const analysis = analyzeCloudInit(rendered, [token]);
    expect(JSON.stringify(analysis)).not.toContain(token);
    expect(analysis.valid).toBe(true);
  });

  it('explains general Linux cloud-init stages and rejects control characters', () => {
    const analysis = analyzeCloudInit('#cloud-config\npackages:\n  - jq\n');
    expect(analysis.stages).toEqual(['init-local', 'init-network', 'config', 'final']);
    expect(analyzeCloudInit('#cloud-config\nfoo: bad\u0000value').valid).toBe(false);
  });
  it.each([
    '#cloud-config\nwrite_files: [\n',
    '#cloud-config\n[1, 2]\n',
    '#cloud-config\nfalse\n',
    '#cloud-config\nnull\n',
    '#cloud-config\nplain scalar\n',
  ])('rejects malformed or non-mapping cloud-config', (source) => {
    expect(analyzeCloudInit(source).valid).toBe(false);
  });

  it('keeps parser errors free of sensitive input', () => {
    const secret = randomBytes(24).toString('hex');
    const result = analyzeCloudInit(`#cloud-config\npassword: ${secret}\nwrite_files: [\n`);
    expect(result.valid).toBe(false);
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('accepts a valid general Linux mapping and an explicit empty mapping', () => {
    expect(analyzeCloudInit('#cloud-config\npackages:\n  - jq\n').valid).toBe(true);
    expect(analyzeCloudInit('#cloud-config\n{}\n').valid).toBe(true);
  });
});
