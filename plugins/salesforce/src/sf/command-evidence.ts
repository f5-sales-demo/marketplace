import { AsyncLocalStorage } from 'node:async_hooks';
import { salesforceArgvEvidence } from './sanitize';

export interface CommandEvidence {
  commands: string[][];
  withheld: number;
}
export const commandScope = new AsyncLocalStorage<CommandEvidence>();
export const commandEvidenceText = (evidence: CommandEvidence) =>
  `Executed Salesforce CLI argv (JSON):\n${JSON.stringify(evidence)}`;

/** Record an invocation at the executor boundary, never from inferred tool parameters. */
export function recordSalesforceCommand(args: readonly string[]): void {
  const evidence = commandScope.getStore();
  if (!evidence) return;
  // Passthrough commands can carry credential flags or HTTP headers. Withhold the
  // complete invocation rather than describing a redacted command as exact.
  if (salesforceArgvEvidence(args).withheld) {
    evidence.withheld++;
    return;
  }
  evidence.commands.push(['sf', ...args]);
}
