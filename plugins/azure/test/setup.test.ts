import { expect, it } from 'bun:test';
import { azureSetupPlan } from '../src/index';

it('prepares only missing Azure prerequisites and checks again before each step', async () => {
  for (const cli of [false, true]) {
    for (const extension of [false, true]) {
      for (const account of [false, true]) {
        const checks = {
          cli: async () => cli,
          extension: async () => cli && extension,
          account: async () => cli && account,
        };
        const plan = await azureSetupPlan(checks);
        expect(plan.steps.map((step) => (step.argv[0] === 'az' ? step.argv[1] : 'installer'))).toEqual([
          ...(!cli ? ['installer'] : []),
          ...(!cli || !extension ? ['extension'] : []),
          ...(!cli || !account ? ['login'] : []),
        ]);
        for (const step of plan.steps) expect(await step.isSatisfied()).toBe(false);
      }
    }
  }
});
