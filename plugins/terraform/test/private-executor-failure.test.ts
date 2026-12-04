import { expect, test } from 'bun:test';
import { privateExecutorFailure } from '../src/private-executor-failure';

test('causal cycles terminate while repeated independent leaves remain visible', () => {
  const leaf = new Error('synthetic independent identity mismatch');
  const wrapper = new Error('synthetic wrapper', { cause: leaf });
  Object.defineProperty(leaf, 'cause', { value: wrapper });
  const result = privateExecutorFailure(new AggregateError([wrapper, wrapper], 'synthetic collection failure'));
  expect(result.errors?.map((error) => error.message)).toEqual([wrapper.message, wrapper.message]);
  expect(result.errors?.[0].cause?.cause?.type).toBe('causal-cycle');
  expect(result.truncated).toBe(true);
  expect(() => JSON.stringify(result)).not.toThrow();
});

test('deep oversized aggregate failures have bounded private evidence and explicit truncation', () => {
  let deep = new Error('synthetic leaf');
  for (let index = 0; index < 20; index++) deep = new Error('synthetic wrapper', { cause: deep });
  const oversized = '\u0000'.repeat(100_000);
  const wide = new AggregateError(
    [deep, ...Array.from({ length: 1000 }, () => new Error(oversized))],
    'synthetic oversized failure',
  );
  const result = privateExecutorFailure(wide);
  expect(result.message).toBe(wide.message);
  expect(result.errors).toHaveLength(8);
  expect(result.truncated).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(131_072);
});

test('an unavailable error property preserves the original failure without breaking retention', () => {
  const error = new Error('synthetic original failure');
  Object.defineProperty(error, 'cause', {
    get: () => {
      throw new Error('synthetic property refusal');
    },
  });
  const result = privateExecutorFailure(error);
  expect(result.message).toBe(error.message);
  expect(result.truncated).toBe(true);
  expect(result.cause).toBeUndefined();
});

test('non-error thrown objects disclose only their type and strings remain bounded', () => {
  const result = privateExecutorFailure({ privateConfiguration: 'synthetic private value' });
  expect(JSON.stringify(result)).toBe('{"type":"object"}');
  const string = privateExecutorFailure('x'.repeat(100_000));
  expect(string.value).toHaveLength(2048);
  expect(string.truncated).toBe(true);
});
