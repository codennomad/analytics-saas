import { Worker, Job, Queue } from 'bullmq';
import Redis from 'ioredis';
import { createDbClient } from '@analytics/db';
import { evaluateAlertsJob } from './jobs/alert-evaluation';
import { usageReportJob } from './jobs/usage-report';
import { exportDataJob } from './jobs/export-data';

// --- Redis Connection ---
const redisConnection = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});

// --- Database Connection ---
const db = createDbClient();

// --- Job Definitions ---
interface AlertEvaluationJobData {
  type: 'alert-evaluation';
}

interface UsageReportJobData {
  type: 'usage-report';
  organizationId: string;
  month: string; // YYYY-MM
}

interface ExportDataJobData {
  type: 'export-data';
  organizationId: string;
  projectId: string;
  userId: string;
  dateFrom: string;
  dateTo: string;
}

// --- Workers ---
const alertWorker = new Worker<AlertEvaluationJobData>(
  'alert-evaluation',
  async (job: Job<AlertEvaluationJobData>) => {
    console.log(`[AlertWorker] Processing job ${job.id}`);
    await evaluateAlertsJob(job, db);
  },
  {
    connection: redisConnection,
    concurrency: 5,
    autorun: true,
  }
);

const usageReportWorker = new Worker<UsageReportJobData>(
  'usage-report',
  async (job: Job<UsageReportJobData>) => {
    console.log(`[UsageReportWorker] Processing job ${job.id} for org ${job.data.organizationId}`);
    await usageReportJob(job, db);
  },
  {
    connection: redisConnection,
    concurrency: 3,
    autorun: true,
  }
);

const exportWorker = new Worker<ExportDataJobData>(
  'export-data',
  async (job: Job<ExportDataJobData>) => {
    console.log(`[ExportWorker] Processing job ${job.id} for project ${job.data.projectId}`);
    await exportDataJob(job, db);
  },
  {
    connection: redisConnection,
    concurrency: 2,
    autorun: true,
  }
);

// --- Worker Events ---
[alertWorker, usageReportWorker, exportWorker].forEach((worker) => {
  worker.on('completed', (job) => {
    console.log(`[${worker.name}] Job ${job.id} completed`);
  });

  worker.on('failed', (job, err) => {
    console.error(`[${worker.name}] Job ${job?.id} failed:`, err);
  });
});

// --- Recurring Jobs Setup ---
const alertQueue = new Queue<AlertEvaluationJobData>('alert-evaluation', { connection: redisConnection });

// Avaliação de alertas a cada 5 minutos
await alertQueue.add(
  'evaluate-all-alerts',
  { type: 'alert-evaluation' },
  {
    repeat: {
      pattern: '*/5 * * * *', // Every 5 minutes
    },
  }
);

console.log('[Workers] All workers started successfully');
console.log('[Workers] Alert evaluation scheduled every 5 minutes');

// --- Graceful Shutdown ---
const shutdown = async (signal: string) => {
  console.log(`\n[Workers] ${signal} received, closing workers gracefully...`);
  
  await Promise.all([
    alertWorker.close(),
    usageReportWorker.close(),
    exportWorker.close(),
    redisConnection.quit(),
  ]);
  
  console.log('[Workers] All workers closed successfully');
  process.exit(0);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
