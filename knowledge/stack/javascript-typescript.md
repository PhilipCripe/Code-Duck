# JavaScript and TypeScript guide

On Windows PowerShell call `npm.cmd` / `npx.cmd` (plain `npm` may hit the script execution policy).

## Modern JavaScript
- `const` by default, `let` when reassigned, never `var`.
- `async`/`await` with `try/catch`; never leave a promise unhandled. Run independent work in parallel with `await Promise.all([...])`.
- Optional chaining `a?.b`, nullish `a ?? b` (only null/undefined; `||` also replaces 0 and '').
- `structuredClone(obj)` for deep copies. `Object.groupBy`, `Array.prototype.toSorted/findLast/at`.
- Built-in `fetch`, `AbortSignal.timeout(ms)`, `crypto.randomUUID()`.
- Modules: ESM (`import`/`export`, `"type": "module"` in package.json) or CommonJS (`require`). Do not mix in one file.

## TypeScript
- `strict: true`. Prefer `type` aliases and `interface` for object shapes; `unknown` over `any`; narrow with type guards.
- Discriminated unions: `type Result = { ok: true; value: T } | { ok: false; error: string }`.
- `satisfies` checks a value against a type without widening: `const cfg = {...} satisfies Config`.
- Utility types: `Partial`, `Pick`, `Omit`, `Record<K, V>`, `ReturnType`, `Awaited`.
- Check without building: `npx.cmd tsc --noEmit -p .`.

## Testing
- Node built-in: `node --test` runs `*.test.js`; `import test from 'node:test'; import assert from 'node:assert/strict';`.
  ```ts
  import { describe, it, expect, vi } from 'vitest';
  vi.mock('./db', () => ({ getUser: vi.fn().mockResolvedValue({ id: 1 }) }));
  describe('billing', () => { it('adds VAT', () => { expect(addVat(100)).toBe(124); }); });
  ```
  `vi.fn()`, `vi.spyOn(obj, 'm')`, `vi.useFakeTimers()`, `expect(...).toMatchObject`, `rejects.toThrow`.
- Jest is similar (`jest.fn`, `jest.mock`).

## Common bugs
- `forEach` with `async` callbacks does not wait: use `for...of` with `await` or `Promise.all(map)`.
- Floating point money: use integer cents.
- `==` vs `===`: always `===`.
- Dates: `new Date('2026-11-27')` is UTC midnight, `new Date(2026, 10, 27)` is local (month is 0-based).
- JSON.parse on untrusted input inside try/catch.
- Node on Windows paths: use `path.join`, never string-concatenate with '/'.

## React 19
- Function components and hooks. `useState`, `useEffect` (with correct dependency list), `useMemo`, `useCallback`, `useRef`.
- New: `use(promise)`, Actions with `useActionState`, `useOptimistic`, `<form action={fn}>`; ref as a normal prop (no `forwardRef` needed).
- Keys in lists must be stable ids, not array indexes when items move.
- Don't set state during render; derive values instead.
