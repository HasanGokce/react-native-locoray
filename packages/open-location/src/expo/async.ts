export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Runs the given steps one after another; a failed step does not stop the next one. */
export function createQueue(): <T>(step: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (step) => {
    const result = last.then(step);
    last = result.catch(() => undefined);
    return result;
  };
}
