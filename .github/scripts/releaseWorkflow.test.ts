// Holds the parts of release.yml that only show their worth when a release goes wrong.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Step = { name?: string; uses?: string; run?: string; if?: string; shell?: string };
type Job = { needs?: string | string[]; if?: string; steps: Step[] };

const { jobs } = Bun.YAML.parse(readFileSync(join(import.meta.dir, '../workflows/release.yml'), 'utf8')) as {
  jobs: Record<string, Job>;
};
const runs = (job: Job) => job.steps.map((step) => step.run ?? '');

test.each(['windows', 'linux'])('a failed or cancelled %s build deletes its own files', (platform) => {
  const last = jobs[`build-${platform}`].steps.at(-1);
  expect(last?.run).toBe(`bash .github/scripts/withdraw-platform.sh "$TAG" ${platform}`);
  expect(last?.if).toBe('${{ failure() || cancelled() }}');
  expect(last?.shell).toBe('bash');
});

test('only publish makes a release public, and never in a rehearsal', () => {
  const publishing = Object.entries(jobs).flatMap(([name, job]) =>
    job.steps.filter((step) => step.run?.includes('--draft=false')).map((step) => [name, step.if]),
  );
  expect(publishing).toEqual([['publish', "github.event_name == 'push'"]]);
});

test('publish checks main and writes the manifest before the release is public', () => {
  const order = ['require-green-main.sh', 'write-updater-manifest.ts', '--draft=false', 'verify-updater-manifest.ts'];
  const positions = order.map((text) => runs(jobs.publish).findIndex((run) => run.includes(text)));
  expect(positions).not.toContain(-1);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
});

test('a failed lookup of the release state stops publishing', () => {
  const step = runs(jobs.publish).find((run) => run.includes('--draft=false'));
  // Inside [ ... ] the failure would read as "not a draft" and the step would pass without publishing.
  expect(step).toContain('is_draft="$(gh release view');
});
