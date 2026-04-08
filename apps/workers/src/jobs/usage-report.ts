import { Job } from 'bullmq';
import type { DrizzleClient } from '@analytics/db';
import { organizations, users } from '@analytics/db/schema';
import { eq } from 'drizzle-orm';
import { BillingService } from '@analytics/billing';
import { Resend } from 'resend';
import Redis from 'ioredis';

const resend = new Resend(process.env.RESEND_API_KEY);
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

interface UsageReportJobData {
  type: 'usage-report';
  organizationId: string;
  month: string; // YYYY-MM
}

export async function usageReportJob(job: Job<UsageReportJobData>, db: DrizzleClient) {
  const { organizationId, month } = job.data;

  // Buscar organização e owner
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
    with: {
      members: {
        where: eq(users.role, 'owner'),
        limit: 1,
      },
    },
  });

  if (!org || org.members.length === 0) {
    throw new Error(`Organization ${organizationId} not found or has no owner`);
  }

  const owner = org.members[0];

  // Buscar usage do mês
  const usageKey = `usage:${organizationId}:${month}`;
  const usage = await redis.get(usageKey);
  const totalEvents = parseInt(usage || '0', 10);

  // Buscar quota
  const billingService = new BillingService(db, redis);
  const quota = await billingService.getMonthlyQuota(organizationId);

  // Calcular percentual
  const percentage = (totalEvents / quota) * 100;

  console.log(`[UsageReport] Org ${org.name}: ${totalEvents}/${quota} events (${percentage.toFixed(1)}%)`);

  // Enviar email de relatório
  try {
    await resend.emails.send({
      from: 'Analytics SaaS <reports@analytics-saas.com>',
      to: owner.email,
      subject: `📊 Monthly Usage Report - ${month}`,
      html: `
        <h2>Monthly Usage Report</h2>
        <p>Hi ${owner.name},</p>
        <p>Here's your usage summary for <strong>${month}</strong>:</p>
        
        <table style="border-collapse: collapse; width: 100%; max-width: 500px; margin: 20px 0;">
          <tr style="background: #f5f5f5;">
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Total Events</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${totalEvents.toLocaleString()}</td>
          </tr>
          <tr>
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Monthly Quota</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${quota.toLocaleString()}</td>
          </tr>
          <tr style="background: #f5f5f5;">
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Usage</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${percentage.toFixed(1)}%</td>
          </tr>
          <tr>
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Plan</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${org.plan}</td>
          </tr>
        </table>
        
        ${percentage >= 80 ? `
          <p style="color: #d97706; font-weight: bold;">
            ⚠️ You've used ${percentage.toFixed(1)}% of your quota. Consider upgrading your plan.
          </p>
        ` : ''}
        
        <p>Thanks for using Analytics SaaS!</p>
      `,
    });

    console.log(`[UsageReport] Report sent to ${owner.email}`);
  } catch (error) {
    console.error(`[UsageReport] Failed to send report to ${owner.email}:`, error);
    throw error;
  }
}
