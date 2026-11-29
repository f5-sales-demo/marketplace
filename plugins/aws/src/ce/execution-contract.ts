import { CE_TERRAFORM_VERSION } from '../../../terraform/src/ce-execution-contract';

export const AWS_CE_TERRAFORM_VERSION = CE_TERRAFORM_VERSION;
export const AWS_CE_TERRAFORM_PROVIDER_VERSION = '6.74.0';
export const AWS_CE_PROVIDER_LOCK_SHA256 = 'fc4b5a045cf4de4e8ec5089d78ead50b0ae5abb00d1d1f7db62b548b332ea55e';

import type { AwsCeIntent } from './types';

/** Power operations need coordinated withdrawal/restoration, not just EC2 power actions. */
export function assertAwsDeploymentCompilerOperation(intent: Pick<AwsCeIntent, 'operation'>): void {
  if (intent.operation === 'start' || intent.operation === 'stop')
    throw new Error(
      `Whole-site ${intent.operation} requires aws_ce_power with the exact original deployment and saved power plan; the deployment compiler lacks immutable service and maintenance bindings`,
    );
}
