// Background worker: assessments run as BullMQ jobs so a large profile never blocks the app.
//   REDIS_URL=redis://127.0.0.1:6379 ANTHROPIC_API_KEY=... node --experimental-strip-types src/worker.ts

import { Queue, Worker } from 'bullmq';
import { GitHub } from './github.ts';
import { signals } from './signals.ts';
import { assess, claude } from './assess.ts';

export type AssessmentJob = { candidateId: string; githubUser: string; cv: string; role: string };

const connection = { url: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379' };
export const queue = new Queue<AssessmentJob>('assessments', { connection });

/** Enqueue from the app; the job id makes a double click harmless. */
export function enqueue(job: AssessmentJob) {
  return queue.add('assess', job, {
    jobId: `assess-${job.candidateId}`,
    attempts: 3,
    backoff: { type: 'exponential', delay: 30_000 },
    removeOnComplete: 1000,
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const github = new GitHub();
  const model = claude(process.env.ANTHROPIC_API_KEY ?? '');
  const worker = new Worker<AssessmentJob>('assessments', async (job) => {
    await job.updateProgress(10);
    const repos = await github.repos(job.data.githubUser);
    await job.updateProgress(40);
    const s = signals(repos, job.data.cv);
    const result = await assess(model, job.data.role, job.data.cv, repos, s);
    await job.updateProgress(100);
    return { signals: s, assessment: result };
  }, { connection, concurrency: 2 });

  worker.on('failed', (job, err) => console.error(`assessment ${job?.id} failed: ${err.message}`));
  process.on('SIGTERM', () => worker.close().then(() => process.exit(0)));
}
