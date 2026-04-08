import { Job } from 'bullmq';
import type { DrizzleClient } from '@analytics/db';
import { alerts, projects, organizations } from '@analytics/db/schema';
import { eq, and, lte } from 'drizzle-orm';
import { AnalyticsEngine } from '@analytics/analytics-engine';
import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY);
const analyticsEngine = new AnalyticsEngine(process.env.CLICKHOUSE_URL || 'http://localhost:8123');

interface AlertEvaluationJobData {
  type: 'alert-evaluation';
}

export async function evaluateAlertsJob(job: Job<AlertEvaluationJobData>, db: DrizzleClient) {
  const now = new Date();
  
  // Buscar todos os alertas ativos que precisam ser avaliados
  const alertsToEvaluate = await db.query.alerts.findMany({
    where: and(
      eq(alerts.isActive, true),
      lte(alerts.nextEvaluationAt, now)
    ),
    with: {
      project: {
        with: {
          organization: true,
        },
      },
    },
  });

  console.log(`[AlertEvaluation] Found ${alertsToEvaluate.length} alerts to evaluate`);

  const results = await Promise.allSettled(
    alertsToEvaluate.map(async (alert) => {
      try {
        // Calcular valor atual da métrica
        const currentValue = await calculateMetricValue(alert, analyticsEngine);
        
        // Avaliar condição do alerta
        const triggered = evaluateCondition(currentValue, alert.operator, alert.threshold);
        
        console.log(
          `[AlertEvaluation] Alert ${alert.id} (${alert.name}): ${alert.metric} ${alert.operator} ${alert.threshold} | Current: ${currentValue} | Triggered: ${triggered}`
        );

        // Atualizar status se mudou
        if (triggered && alert.status !== 'triggered') {
          await db.update(alerts)
            .set({
              status: 'triggered',
              lastTriggeredAt: now,
            })
            .where(eq(alerts.id, alert.id));
          
          // Enviar notificação
          await sendAlertNotification(alert, currentValue);
          
        } else if (!triggered && alert.status === 'triggered') {
          await db.update(alerts)
            .set({
              status: 'ok',
            })
            .where(eq(alerts.id, alert.id));
        }

        // Agendar próxima avaliação
        const nextEval = new Date(now.getTime() + alert.intervalMinutes * 60 * 1000);
        await db.update(alerts)
          .set({
            nextEvaluationAt: nextEval,
          })
          .where(eq(alerts.id, alert.id));
        
      } catch (error) {
        console.error(`[AlertEvaluation] Failed to evaluate alert ${alert.id}:`, error);
        throw error;
      }
    })
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const failed = results.filter((r) => r.status === 'rejected').length;
  
  console.log(`[AlertEvaluation] Completed: ${succeeded} succeeded, ${failed} failed`);
}

async function calculateMetricValue(alert: any, engine: AnalyticsEngine): Promise<number> {
  const dateTo = new Date();
  const dateFrom = new Date(dateTo.getTime() - alert.windowMinutes * 60 * 1000);

  const result = await engine.getTimeseriesMetrics({
    organizationId: alert.project.organizationId,
    projectId: alert.projectId,
    metric: alert.metric,
    interval: 'hour',
    dateFrom,
    dateTo,
  });

  // Agregar valores do período
  const total = result.reduce((sum, point) => sum + (point.value || 0), 0);
  return total;
}

function evaluateCondition(value: number, operator: string, threshold: number): boolean {
  switch (operator) {
    case '>':
      return value > threshold;
    case '>=':
      return value >= threshold;
    case '<':
      return value < threshold;
    case '<=':
      return value <= threshold;
    case '==':
      return value === threshold;
    default:
      return false;
  }
}

async function sendAlertNotification(alert: any, currentValue: number) {
  if (!alert.notificationEmailTo) return;

  try {
    await resend.emails.send({
      from: 'Alerts <alerts@analytics-saas.com>',
      to: alert.notificationEmailTo,
      subject: `🚨 Alert Triggered: ${alert.name}`,
      html: `
        <h2>Alert Triggered</h2>
        <p><strong>${alert.name}</strong> has been triggered.</p>
        <p><strong>Condition:</strong> ${alert.metric} ${alert.operator} ${alert.threshold}</p>
        <p><strong>Current Value:</strong> ${currentValue}</p>
        <p><strong>Project:</strong> ${alert.project.name}</p>
        <p><strong>Organization:</strong> ${alert.project.organization.name}</p>
      `,
    });
    
    console.log(`[AlertEvaluation] Notification sent for alert ${alert.id}`);
  } catch (error) {
    console.error(`[AlertEvaluation] Failed to send notification for alert ${alert.id}:`, error);
  }
}
