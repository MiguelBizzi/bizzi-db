import type { AppSettings } from '@db/shared';

/**
 * The backend saves the whole object, so each change is applied to what is stored at that
 * moment, one at a time. A copy held by the UI can be stale, or only the defaults when
 * loading failed at startup.
 */
export function createSettingsUpdater(
  load: () => Promise<AppSettings>,
  save: (settings: AppSettings) => Promise<AppSettings>,
) {
  let queue: Promise<unknown> = Promise.resolve();
  return (change: Partial<AppSettings>): Promise<AppSettings> => {
    const result = queue.then(async () => save({ ...(await load()), ...change }));
    queue = result.catch(() => {});
    return result;
  };
}
