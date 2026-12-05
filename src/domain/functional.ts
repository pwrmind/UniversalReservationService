// ================================================================
// ДОМЕН: функциональные помощники из наброска (compose/pipe/curry)
// ================================================================

import type { BinaryFunction, TernaryFunction, UnaryFunction } from './types.ts';

export const compose =
  <T, U, V>(f: UnaryFunction<U, V>, g: UnaryFunction<T, U>): UnaryFunction<T, V> =>
  (x: T) =>
    f(g(x));

export const pipe =
  <T, U, V>(value: T, f: UnaryFunction<T, U>, g: UnaryFunction<U, V>): V =>
    g(f(value));

export function curry<A, B, C>(f: BinaryFunction<A, B, C>): (a: A) => (b: B) => C;
export function curry<A, B, C, D>(f: TernaryFunction<A, B, C, D>): (a: A) => (b: B) => (c: C) => D;
export function curry(f: (...args: unknown[]) => unknown): (...args: unknown[]) => unknown {
  return function curried(...args: unknown[]): unknown {
    if (args.length >= f.length) return f(...args);
    return (...next: unknown[]) => curried(...args, ...next);
  };
}