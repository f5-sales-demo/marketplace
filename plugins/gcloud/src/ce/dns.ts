/** Google's documented per-instance override for zonal internal DNS.
 * https://docs.cloud.google.com/compute/docs/networking/migrate-to-zonal-dns
 */
export const GCP_CE_VM_DNS_SETTING = 'ZonalOnly' as const;
