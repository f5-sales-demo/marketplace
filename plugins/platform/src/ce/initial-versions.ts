/** Create-time baseline; later version changes require the upgrade lifecycle. */
export interface InitialSiteVersions {
  software: string;
  os: string;
}
/** Vendor-recommended create-time selection; explicit lifecycle pairs remain strict. */
export function defaultSoftwareSettings(): Record<string, unknown> {
  return { sw: { default_sw_version: {} }, os: { default_os_version: {} } };
}

export function initialSoftwareSettings(value: InitialSiteVersions): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !['software', 'os'].includes(key)) ||
    typeof value.software !== 'string' ||
    !/^crt-\d{8}-\d{4}$/.test(value.software) ||
    typeof value.os !== 'string' ||
    !/^\d+\.\d{4}\.\d+$/.test(value.os)
  )
    throw new Error('Initial software and OS versions must be an explicit version pair');
  return { os: { operating_system_version: value.os }, sw: { volterra_software_version: value.software } };
}
