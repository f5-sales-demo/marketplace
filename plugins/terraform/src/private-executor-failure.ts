/** Bounded causal diagnostics for owner-only executor receipts. These values
 * never belong in public execution results or approval records. */
export interface PrivateExecutorFailure {
  name?: string;
  message?: string;
  stack?: string;
  type?: string;
  value?: string;
  cause?: PrivateExecutorFailure;
  errors?: PrivateExecutorFailure[];
  truncated?: true;
}

export function privateExecutorFailure(error: unknown): PrivateExecutorFailure {
  let remainingCharacters = 16_384;
  let remainingNodes = 64;
  let truncated = false;
  const text = (value: unknown, limit: number): string | undefined => {
    if (typeof value !== 'string') return undefined;
    const length = Math.min(value.length, limit, remainingCharacters);
    remainingCharacters -= length;
    if (length < value.length) truncated = true;
    return value.slice(0, length);
  };
  const property = (value: Error, key: string): unknown => {
    try {
      return Reflect.get(value, key);
    } catch {
      truncated = true;
      return undefined;
    }
  };
  const visit = (value: unknown, ancestors: Set<object>, depth: number): PrivateExecutorFailure => {
    if (depth >= 8 || remainingNodes <= 0) {
      truncated = true;
      return { type: 'causal-limit', truncated: true };
    }
    remainingNodes -= 1;
    if (!(value instanceof Error)) return { type: typeof value, value: text(value, 2048) };
    if (ancestors.has(value)) {
      truncated = true;
      return { type: 'causal-cycle', truncated: true };
    }
    const path = new Set(ancestors).add(value);
    const result: PrivateExecutorFailure = {
      name: text(property(value, 'name'), 128),
      message: text(property(value, 'message'), 2048),
      stack: text(property(value, 'stack'), 8192),
    };
    const cause = property(value, 'cause');
    if (cause !== undefined) result.cause = visit(cause, path, depth + 1);
    if (value instanceof AggregateError) {
      const errors = property(value, 'errors');
      if (Array.isArray(errors)) {
        if (errors.length > 8) truncated = true;
        result.errors = errors.slice(0, 8).map((entry) => visit(entry, path, depth + 1));
      } else truncated = true;
    }
    return result;
  };
  const result = visit(error, new Set(), 0);
  if (truncated) result.truncated = true;
  return result;
}
