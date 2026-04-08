import { Job } from 'bullmq';
import type { DrizzleClient } from '@analytics/db';
import { AnalyticsEngine } from '@analytics/analytics-engine';
import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY);
const analyticsEngine = new AnalyticsEngine(process.env.CLICKHOUSE_URL || 'http://localhost:8123');

interface ExportDataJobData {
  type: 'export-data';
  organizationId: string;
  projectId: string;
  userId: string;
  dateFrom: string;
  dateTo: string;
}

export async function exportDataJob(job: Job<ExportDataJobData>, db: DrizzleClient) {
  const { organizationId, projectId, userId, dateFrom, dateTo } = job.data;

  console.log(`[Export] Starting export for project ${projectId} from ${dateFrom} to ${dateTo}`);

  // Query ClickHouse para exportar eventos
  const clickhouseUrl = process.env.CLICKHOUSE_URL || 'http://localhost:8123';
  
  const query = `
    SELECT
      event_id,
      event_at,
      event_name,
      event_type,
      page_url,
      page_title,
      referrer,
      country_code,
      device_type,
      browser,
      os,
      properties
    FROM events
    WHERE
      organization_id = '${organizationId}'
      AND project_id = '${projectId}'
      AND event_at BETWEEN '${dateFrom}' AND '${dateTo}'
    ORDER BY event_at DESC
    FORMAT CSVWithNames
  `;

  const response = await fetch(clickhouseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain',
    },
    body: query,
  });

  if (!response.ok) {
    throw new Error(`ClickHouse query failed: ${response.statusText}`);
  }

  const csvData = await response.text();
  const eventCount = csvData.split('\n').length - 1; // -1 for header

  console.log(`[Export] Exported ${eventCount} events (${csvData.length} bytes)`);

  // Em produção: upload para S3/R2 e enviar link por email
  // Por enquanto, apenas log
  
  // TODO: Upload to S3/R2
  // const uploadUrl = await uploadToS3(csvData, `exports/${organizationId}/${projectId}-${Date.now()}.csv`);

  // Enviar email com link de download
  try {
    await resend.emails.send({
      from: 'Analytics SaaS <exports@analytics-saas.com>',
      to: userId, // Em produção: buscar email do usuário no DB
      subject: `📦 Your data export is ready`,
      html: `
        <h2>Data Export Complete</h2>
        <p>Your export from ${dateFrom} to ${dateTo} is ready.</p>
        <p><strong>Total Events:</strong> ${eventCount.toLocaleString()}</p>
        <p><strong>File Size:</strong> ${(csvData.length / 1024).toFixed(2)} KB</p>
        
        <p><em>Note: In production, this would include a download link to S3/R2.</em></p>
      `,
    });

    console.log(`[Export] Notification sent to ${userId}`);
  } catch (error) {
    console.error(`[Export] Failed to send notification:`, error);
  }
}
