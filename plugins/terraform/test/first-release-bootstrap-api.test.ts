import { expect, test } from 'bun:test';
import * as bootstrap from '../src/gcp-bootstrap-evidence';

test('first release exposes one current bootstrap collector without predecessor variants', () => {
  expect(Object.keys(bootstrap).sort()).toEqual([
    'collectOriginalGcpTerraformBootstrap',
    'readOriginalGcpTerraformBootstrapJwt',
  ]);
});
