// Live smoke for the ARTEX plugin: runs one suite against a real target and
// prints the report the tool returns. Requires a reachable ARTEX instance.
//
//   ARTEX_PASSWORD=... bun run scripts/live-smoke.ts https://host waf
//
// The payloads are the shipped catalog, so this is the same run `artex_verify`
// performs: one baseline request, then every payload, then recorded traffic and
// XC telemetry when the tenant variables are set.

import { ALL_SUITES, PAYLOADS, selectedSuites } from '../src/catalog/v2';
import { ArtexClient, resolveCredentials } from '../src/client';
import { renderReport } from '../src/report';
import { runVerification } from '../src/run';
import { RunStore } from '../src/runs';

const target = process.argv[2];
const suiteArgument = process.argv[3] ?? ALL_SUITES;

if (!target) {
  console.error('usage: bun run scripts/live-smoke.ts <host-or-url> [suite|all]');
  process.exit(2);
}

const suites = selectedSuites(suiteArgument);
const client = new ArtexClient(resolveCredentials(process.env));
const result = await runVerification({
  client,
  environment: process.env,
  target,
  payloads: PAYLOADS.filter((payload) => suites.includes(payload.suite)),
  suites,
  xcTelemetry: process.env.XCSH_API_URL !== undefined,
});

// Save the run so `artex_verify_results` can re-read its window later.
const file = new RunStore().save({
  ...result,
  savedAt: new Date().toISOString(),
  suiteVerdicts: result.suiteVerdicts,
});

process.stdout.write(`${renderReport(result)}\n`);
process.stdout.write(`\nRun stored at ${file}\n`);
const mismatched = result.rows.filter((row) => !row.matched).length;
process.stdout.write(`\n${mismatched} payload(s) differ from their expected verdict.\n`);
