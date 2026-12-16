import { expect, it } from 'bun:test';
import { translateGcpNativeCompute, translateGcpTerraformCompute } from '../../src/ce/compute-plan';
import { intent } from './fixtures';

it('native candidate preserves ordered NICs, scoped argv and private bootstrap input', () => {
  const i = intent();
  i.routing.destinationCidrs = [];
  const plan = translateGcpNativeCompute(i);
  expect(plan.executable).toBe(false);
  const vm = plan.actions.find((a) => a.kind === 'instance');
  if (!vm) throw new Error('missing VM candidate');
  expect(vm.argv.filter((a) => a.startsWith('--network-interface'))).toEqual([
    '--network-interface=network=outside,subnet=outside',
    '--network-interface=network=inside,subnet=inside,no-address',
  ]);
  expect(vm.argv).toContain('--can-ip-forward');
  expect(vm.argv).toContain('--no-service-account');
  expect(vm.argv).toContain('--async');
  expect(vm.sensitiveInput).toBe('restricted-node-metadata-file');
  expect(vm.dependencies).toEqual(['subnetwork-outside', 'subnetwork-inside']);
  expect(JSON.stringify(plan)).not.toContain('user-data=');
});
it('Terraform candidate pins provider, sensitive node input and identical NIC order', () => {
  const i = intent();
  i.routing.destinationCidrs = [];
  i.engine = 'terraform';
  const plan = translateGcpTerraformCompute(i, '7.0.0');
  expect(plan.executable).toBe(false);
  expect(plan.configuration.terraform.required_providers.google.version).toBe('= 7.0.0');
  const vm = plan.configuration.resource.google_compute_instance.node_a as {
    network_interface: Array<{ access_config?: unknown }>;
    service_account?: unknown;
  };
  expect(vm.network_interface).toHaveLength(2);
  expect(vm.network_interface[0].access_config).toEqual([{}]);
  expect(vm.network_interface[1].access_config).toBeUndefined();
  expect(vm.service_account).toBeUndefined();
  expect(plan.configuration.variable.node_a_user_data).toMatchObject({ sensitive: true });
  expect(Object.hasOwn(plan.configuration, 'output')).toBe(false);
});
it('compute translators reject wrong engine and unimplemented egress profiles', () => {
  const i = intent();
  i.routing.destinationCidrs = [];
  expect(() => translateGcpTerraformCompute(i, '7.0.0')).toThrow('ownership');
  i.engine = 'terraform';
  expect(() => translateGcpNativeCompute(i)).toThrow('ownership');
  i.egress.mode = 'cloud-nat';
  expect(() => translateGcpTerraformCompute(i, '7.0.0')).toThrow('external-IP');
});

it('compute translation rejects requested routes and load-balancer ingress instead of silently omitting them', () => {
  const i = intent();
  expect(() => translateGcpNativeCompute(i)).toThrow('destination routes');
  i.engine = 'terraform';
  expect(() => translateGcpTerraformCompute(i, '8.7.0')).toThrow('destination routes');
  i.routing.destinationCidrs = [];
  i.ingress.profile = 'internal-passthrough-lb';
  expect(() => translateGcpTerraformCompute(i, '8.7.0')).toThrow('ingress');
});

it('site compute qualification binds each node token to its site with sensitive metadata and no token inputs or outputs', async () => {
  const { translateGcpTerraformSiteCompute } = await import('../../src/ce/compute-plan');
  const i = intent();
  i.engine = 'terraform';
  i.routing.destinationCidrs = [];
  const result = translateGcpTerraformSiteCompute(i, { google: '8.7.0', xcsh: '15.10.5', terraform: '1.16.6' });
  expect(result.configuration.terraform.required_providers.xcsh.version).toBe('= 15.10.5');
  expect(result.configuration.resource.xcsh_token.node_a).toMatchObject({
    type: 1,
    site_name: `\${xcsh_securemesh_site_v2.ce_site.name}`,
  });
  expect(result.configuration.resource.google_compute_instance.node_a).toMatchObject({
    metadata: { 'user-data': expect.stringContaining('sensitive(') },
  });
  expect(Object.hasOwn(result.configuration, 'variable')).toBe(false);
  expect(Object.hasOwn(result.configuration, 'output')).toBe(false);
  expect(result.executable).toBe(false);
});
it('preserves explicit initial versions without treating caller values as qualified upgrade evidence', async () => {
  const { translateGcpTerraformSiteCompute } = await import('../../src/ce/compute-plan');
  const i = intent();
  i.engine = 'terraform';
  i.routing.destinationCidrs = [];
  i.initialVersions = { software: 'crt-20260801-0205', os: '9.2026.20' };
  const result = translateGcpTerraformSiteCompute(i, { google: '8.7.0', xcsh: '15.10.5', terraform: '1.16.6' });
  expect(result.configuration.resource.xcsh_securemesh_site_v2.ce_site).toMatchObject({
    software_settings: {
      sw: { volterra_software_version: 'crt-20260801-0205' },
      os: { operating_system_version: '9.2026.20' },
    },
  });
  expect(result.executable).toBe(false);
  i.initialVersions.software = 'latest';
  expect(() => translateGcpTerraformSiteCompute(i, { google: '8.7.0', xcsh: '15.10.5', terraform: '1.16.6' })).toThrow(
    'version pair',
  );
});

it('new native and Terraform VM plans use the documented per-instance zonal DNS override', async () => {
  const i = intent();
  i.routing.destinationCidrs = [];
  const native = translateGcpNativeCompute(i);
  expect(
    native.actions
      .filter((action) => action.kind === 'instance')
      .every((action) => action.argv.includes('--metadata=VmDnsSetting=ZonalOnly')),
  ).toBe(true);
  i.engine = 'terraform';
  const terraform = translateGcpTerraformCompute(i, '8.12.0');
  expect(
    Object.values(terraform.configuration.resource.google_compute_instance).every(
      (vm) => (vm as { metadata: { VmDnsSetting: string } }).metadata.VmDnsSetting === 'ZonalOnly',
    ),
  ).toBe(true);
  const { translateGcpTerraformSiteCompute } = await import('../../src/ce/compute-plan');
  const site = translateGcpTerraformSiteCompute(i, { google: '8.12.0', xcsh: '15.17.16', terraform: '1.17.3' });
  expect(
    Object.values(site.configuration.resource.google_compute_instance).every(
      (vm) => (vm as { metadata: { VmDnsSetting: string } }).metadata.VmDnsSetting === 'ZonalOnly',
    ),
  ).toBe(true);
  expect(Object.hasOwn(site.configuration.resource, 'google_compute_project_metadata_item')).toBe(false);
});
