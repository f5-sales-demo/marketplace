import { sanitizeAwsValue } from './aws/evidence';
import type { PluginInterface } from './aws/types';
import { awsAccountProfile, awsPersonCollector } from './person';
import { presentTool as enrichTool } from './presentation';
import { type AwsSetupApi, awsSetup } from './setup';
import { detectErrorType, errorResult, renderError } from './tools/shared';

export { awsInstallArgv, retryAfterMsFromHeaders } from './setup';

interface AwsExtensionApi extends PluginInterface, AwsSetupApi {
  presentation: import('@f5-sales-demo/xcsh/presentation').PresentationAPI;
  setLabel(label: string): void;
  registerTool?(tool: unknown): void;
  integrations: { register(definition: unknown): unknown };
  personProfile?: { registerCollector?(collector: ReturnType<typeof awsPersonCollector>): void };
}

type ExtensionFactory = (pi: AwsExtensionApi) => void | Promise<void>;

/**
 * Wrap a factory tool so any error that still propagates out of its execute()
 * is converted into a structured error result carrying details.errorType.
 *
 * The per-tool handlers already catch AWS errors and return a friendly
 * errorResult (a normal result); those never reach this wrapper. A genuine
 * cancellation (AbortError / ToolAbortError) is re-thrown so the agent loop
 * can distinguish user cancellation from a real tool failure.
 */
export function withErrorType<T extends { name: string; execute: (...args: never[]) => Promise<unknown> }>(tool: T): T {
  const originalExecute = tool.execute.bind(tool) as (...args: unknown[]) => Promise<unknown>;
  return {
    ...tool,
    execute: (async (...args: unknown[]) => {
      try {
        return sanitizeAwsValue(await originalExecute(...args));
      } catch (err) {
        if (args[2] instanceof AbortSignal) args[2].throwIfAborted();
        const name = (err as { name?: string } | null | undefined)?.name;
        if (name === 'AbortError' || name === 'ToolAbortError') throw err;
        return errorResult(renderError(err), {
          tool: tool.name,
          errorType: detectErrorType(err),
        });
      }
    }) as T['execute'],
  };
}

const factory: ExtensionFactory = async (pi) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('AWS');

  const setup = awsSetup(pi);
  const collector = pi.personProfile?.registerCollector;
  pi.integrations.register({
    id: 'aws',
    name: 'AWS',
    plugin: 'aws',
    kind: 'network',
    successTtlMs: 1_000,
    ...setup,
    ...(collector ? {} : { profile: awsAccountProfile }),
  });
  if (collector) pi.personProfile?.registerCollector?.(awsPersonCollector(setup.probe));

  // Check if aws CLI is available
  const awsAvailable = Boolean(Bun.which('aws', { PATH: process.env.PATH }));

  // Only register tools when aws CLI is present
  if (awsAvailable && typeof pi.registerTool === 'function') {
    const { createAwsStsWhoamiTool } = await import('./tools/aws-sts-whoami');
    const { createAwsS3LsTool } = await import('./tools/aws-s3-ls');
    const { createAwsEc2DescribeInstancesTool } = await import('./tools/aws-ec2-describe-instances');
    const { createAwsExecTool } = await import('./tools/aws-exec');
    const { createAwsHelpTool } = await import('./tools/aws-help');
    const { createAwsComputeDiscoverTool } = await import('./tools/aws-compute-discover');
    const { createAwsCePlanTool } = await import('./tools/aws-ce-plan');
    const { createAwsCeApplyTool } = await import('./tools/aws-ce-apply');
    const { createAwsCeStatusTool } = await import('./tools/aws-ce-status');
    const { createAwsCeDiagnoseTool } = await import('./tools/aws-ce-diagnose');
    const { createAwsCloudInitAnalyzeTool } = await import('./tools/aws-cloud-init-analyze');

    pi.registerTool(presentTool(withErrorType(createAwsStsWhoamiTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsS3LsTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsEc2DescribeInstancesTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsExecTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsHelpTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsComputeDiscoverTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCePlanTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCeApplyTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCeStatusTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCeDiagnoseTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCloudInitAnalyzeTool(pi))));
  }
};

export default factory;
