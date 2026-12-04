import { CE_TERRAFORM_VERSION } from '../../../terraform/src/ce-execution-contract';

export const AWS_CE_TERRAFORM_VERSION = CE_TERRAFORM_VERSION;
export const AWS_CE_TERRAFORM_PROVIDER_VERSION = '6.74.0';
export const AWS_CE_PROVIDER_LOCK_SHA256 = '28f0863263e4b081c585434d1c0d3d1b90435f94926af84476b989c551556092';

import type { AwsCeIntent } from './types';

/** Power operations need coordinated withdrawal/restoration, not just EC2 power actions. */
export function assertAwsDeploymentCompilerOperation(intent: Pick<AwsCeIntent, 'operation'>): void {
  if (intent.operation === 'start' || intent.operation === 'stop')
    throw new Error(
      `Whole-site ${intent.operation} requires aws_ce_power with the exact original deployment and saved power plan; the deployment compiler lacks immutable service and maintenance bindings`,
    );
}
