import { describe, expect, it } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { analyzeAwsCloudInit, renderAwsCeCloudInit } from '../../src/ce/cloud-init';

describe('AWS CE cloud-init safety', () => {
  it('preserves issued material and adds the explicit node hostname', () => {
    const token = randomBytes(24).toString('base64url');
    const body = renderAwsCeCloudInit({
      nodeName: 'ce-demo-1',
      material: `#cloud-config\nwrite_files:\n  - path: /etc/vpm/user_data\n    content: |\n      token: ${token}\n`,
    });
    expect(body).toContain(token);
    expect(body).toContain('hostname: ce-demo-1');
    expect(body).not.toContain('/var/lib/f5xc/bootstrap.json');
    const result = analyzeAwsCloudInit(body, [token]);
    expect(result.valid).toBe(true);
    expect(JSON.stringify(result)).not.toContain(token);
  });
  it.each([
    '#cloud-config\nwrite_files: [\n',
    '#cloud-config\n[1, 2]\n',
    '#cloud-config\nfalse\n',
    '#cloud-config\nnull\n',
    '#cloud-config\nplain scalar\n',
  ])('rejects malformed or non-mapping cloud-config', (source) => {
    expect(analyzeAwsCloudInit(source).valid).toBe(false);
  });

  it('keeps parser errors free of sensitive input', () => {
    const secret = randomBytes(24).toString('base64url');
    const result = analyzeAwsCloudInit(`#cloud-config\npassword: ${secret}\nwrite_files: [\n`);
    expect(result.valid).toBe(false);
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('accepts a valid general Linux mapping and an explicit empty mapping', () => {
    expect(analyzeAwsCloudInit('#cloud-config\npackages:\n  - jq\n').valid).toBe(true);
    expect(analyzeAwsCloudInit('#cloud-config\n{}\n').valid).toBe(true);
  });
});
