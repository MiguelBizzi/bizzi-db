// Usage: bun run ci:usage <since> [until]   (ISO dates)
// Reports where GitHub Actions minutes go, at list price. Public repositories are not charged for standard runners,
// so this measures the work done, not the invoice. See docs/ci-costs.md.

export type Job = {
  workflow: string;
  event: string;
  name: string;
  labels: string[];
  startedAt: string;
  completedAt: string;
  conclusion: string;
};

export type Row = {
  workflow: string;
  event: string;
  name: string;
  count: number;
  medianMinutes: number;
  billedMinutes: number;
  /** null when the job ran on a runner whose price is not known here. */
  listCost: number | null;
};

const STANDARD_RUNNERS: [RegExp, number][] = [
  [/^ubuntu-(latest|\d+\.\d+)$/, 0.006],
  [/^windows-(latest|\d+)$/, 0.01],
  [/^macos-(latest|\d+)(-intel)?$/, 0.062],
];

export function listRate(labels: string[]): number | null {
  for (const label of labels) {
    const match = STANDARD_RUNNERS.find(([pattern]) => pattern.test(label));
    if (match) return match[1];
  }
  return null;
}

const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000;

function percentile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (share === 0.5 && sorted.length % 2 === 0) {
    return (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  }
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)];
}

export function summarize(jobs: Job[]): Row[] {
  const groups = Map.groupBy(
    jobs.filter((job) => job.conclusion !== 'skipped'),
    (job) => JSON.stringify([job.workflow, job.event, job.name]),
  );
  const rows = [...groups.values()].map((group): Row => {
    const { workflow, event, name } = group[0];
    const durations = group.map((job) => minutes(job.startedAt, job.completedAt));
    let listCost: number | null = 0;
    group.forEach((job, i) => {
      const rate = listRate(job.labels);
      listCost = rate === null || listCost === null ? null : listCost + Math.ceil(durations[i]) * rate;
    });
    return {
      workflow,
      event,
      name,
      count: group.length,
      medianMinutes: percentile(durations, 0.5),
      billedMinutes: durations.reduce((sum, duration) => sum + Math.ceil(duration), 0),
      listCost,
    };
  });
  return rows.sort((a, b) => (b.listCost ?? Infinity) - (a.listCost ?? Infinity));
}

type ApiRun = {
  id: number;
  name: string;
  event: string;
  conclusion: string | null;
  run_started_at: string;
};
type ApiJob = {
  name: string;
  labels: string[];
  run_attempt: number;
  started_at: string;
  completed_at: string | null;
  conclusion: string | null;
};

async function api<T>(path: string): Promise<T> {
  const child = Bun.spawn(['gh', 'api', path], { stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`gh api ${path}: ${err.trim()}`);
  return JSON.parse(out) as T;
}

async function report(since: string, until: string): Promise<void> {
  const search = `repos/{owner}/{repo}/actions/runs?created=${encodeURIComponent(`${since}..${until}`)}&per_page=100`;
  const runs: ApiRun[] = [];
  for (let page = 1; ; page++) {
    const batch = await api<{ total_count: number; workflow_runs: ApiRun[] }>(`${search}&page=${page}`);
    // GitHub never returns more than 1,000 results for one search, so the report would be silently short.
    if (batch.total_count > 1000) throw new Error(`${batch.total_count} runs match; choose a shorter range`);
    runs.push(...batch.workflow_runs);
    if (batch.workflow_runs.length < 100) break;
  }

  const jobs: Job[] = [];
  const waits: number[] = [];
  const queue = [...runs];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let run = queue.pop(); run; run = queue.pop()) {
        const path = `repos/{owner}/{repo}/actions/runs/${run.id}/jobs?filter=all&per_page=100`;
        const { jobs: runJobs } = await api<{ jobs: ApiJob[] }>(path);
        const { name: workflow, event } = run;
        for (const { name, labels, started_at, completed_at, conclusion } of runJobs) {
          if (!completed_at || !conclusion) continue;
          jobs.push({ workflow, event, name, labels, startedAt: started_at, completedAt: completed_at, conclusion });
        }
        const attempt = Math.max(...runJobs.map((job) => job.run_attempt));
        const finished = (name: string) =>
          runJobs.find((job) => job.name === name && job.run_attempt === attempt && job.conclusion === 'success');
        const gate = finished('ci-required');
        if (event === 'pull_request' && run.conclusion === 'success' && finished('unit') && gate?.completed_at) {
          waits.push(minutes(run.run_started_at, gate.completed_at));
        }
      }
    }),
  );

  const rows = summarize(jobs);
  const money = (cost: number | null) => (cost === null ? 'unknown' : `$${cost.toFixed(2)}`);
  console.log(`${runs.length} runs from ${since} to ${until}, at list price\n`);
  console.log('| Workflow | Trigger | Job | Runs | Median min | Billed min | List cost |');
  console.log('| --- | --- | --- | --- | --- | --- | --- |');
  for (const row of rows) {
    const cells = [row.workflow, row.event, row.name, row.count, row.medianMinutes.toFixed(1), row.billedMinutes];
    console.log(`| ${cells.join(' | ')} | ${money(row.listCost)} |`);
  }

  console.log('\n| System | Billed min | List cost |\n| --- | --- | --- |');
  const system = (job: Job) => /^(ubuntu|windows|macos)-/.exec(job.labels[0] ?? '')?.[1] ?? 'other';
  let total = 0;
  for (const [name, group] of Map.groupBy(jobs, system)) {
    const parts = summarize(group);
    if (parts.length === 0) continue;
    const cost = parts.reduce((sum, row) => sum + (row.listCost ?? 0), 0);
    total += cost;
    console.log(`| ${name} | ${parts.reduce((sum, row) => sum + row.billedMinutes, 0)} | ${money(cost)} |`);
  }
  console.log(`| total | | ${money(total)} |`);
  if (waits.length > 0) {
    const [median, p90] = [0.5, 0.9].map((share) => percentile(waits, share).toFixed(1));
    console.log(`\nWait for a green pull request (${waits.length} runs): median ${median} min, 90th percentile ${p90} min`);
  }
}

if (import.meta.main) {
  const [since, until = new Date().toISOString()] = process.argv.slice(2);
  if (!since) {
    console.error('usage: bun run ci:usage <since> [until]');
    process.exit(2);
  }
  await report(since, until).catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
  });
}
