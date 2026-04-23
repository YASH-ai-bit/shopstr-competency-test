/**
 * Copied verbatim from utils/timeout.ts in the shopstr repo.
 * Pure Node.js — no browser or Next.js dependencies.
 */

export type PromiseWithTimeoutCallback<T> = (
  resolve: (val: T) => void,
  reject: (err: Error) => void,
  abortSignal: AbortSignal
) => any;

export async function newPromiseWithTimeout<T>(
  callback: PromiseWithTimeoutCallback<T>,
  { timeout = 60000 }: { timeout?: number } = {}
): Promise<T> {
  return await new Promise<T>(
    (resolve: (val: T) => void, reject: (err: Error) => void) => {
      const abortController = new AbortController();
      const abortSignal = abortController.signal;

      const timeoutId = setTimeout(() => {
        abortController.abort();
        reject(new Error("Timeout"));
      }, timeout);

      function wrap<X>(f: (val: X) => void): (val: X) => void {
        return (val: X) => {
          clearTimeout(timeoutId);
          f(val);
        };
      }
      const p = callback(wrap<T>(resolve), wrap<Error>(reject), abortSignal);
      if (p && p instanceof Promise) {
        p.catch((err) => wrap<Error>(reject)(err));
      }
    }
  );
}
