import vm from 'node:vm';

/**
 * Reading a page is synchronous (regular expressions over up to 768 KB of someone else's HTML).
 * A page that makes one of them slow (quadratic backtracking on an odd page) used to block the
 * whole process: no request answered, not even /health, until a restart, and the run resumed into
 * the same page again. Each step that reads a fetched page runs through `withinTime`: V8 stops it
 * after the limit (vm's timeout also interrupts a running regular expression) and it throws
 * `TooSlow`, so only that domain fails.
 */
export class TooSlow extends Error {
  constructor(readonly step: string, readonly ms: number) {
    super(`reading the page took longer than ${ms / 1000} s (${step})`);
  }
}

export const PAGE_TIME_LIMIT_MS = 3000;

const context = vm.createContext({});
const call = new vm.Script('run()');

export function withinTime<T>(step: string, fn: () => T, ms = PAGE_TIME_LIMIT_MS): T {
  let out: T | undefined;
  const previous = (context as { run?: () => void }).run;
  (context as { run?: () => void }).run = () => {
    out = fn();
  };
  try {
    call.runInContext(context, { timeout: ms });
  } catch (err) {
    if ((err as { code?: string }).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw new TooSlow(step, ms);
    throw err;
  } finally {
    (context as { run?: () => void }).run = previous;
  }
  return out as T;
}
