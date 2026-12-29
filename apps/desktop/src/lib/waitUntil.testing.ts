/** One macrotask turn: every microtask already queued runs first. */
export const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function waitUntil(condition: () => boolean): Promise<void> {
  for (let turn = 0; turn < 200; turn += 1) {
    await nextTurn();
    if (condition()) return;
  }
  throw new Error('condition never held');
}

/** For asserting that nothing happened: lets whatever the code chained onto `work` run first. */
export async function handled(...work: Promise<unknown>[]): Promise<void> {
  await Promise.allSettled(work);
  await nextTurn();
}
