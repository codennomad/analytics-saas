import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  text,
  boolean,
  integer,
  real,
  pgEnum,
} from 'drizzle-orm/pg-core';
import { projects } from './projects';

export const alertOperatorEnum = pgEnum('alert_operator', ['gt', 'lt', 'eq', 'gte', 'lte']);
export const alertStatusEnum = pgEnum('alert_status', ['ok', 'triggered', 'muted']);
export const alertMetricEnum = pgEnum('alert_metric', [
  'pageviews',
  'unique_visitors',
  'sessions',
  'bounce_rate',
  'error_rate',
  'custom',
]);

export const alerts = pgTable('alerts', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }).notNull(),
  metric: alertMetricEnum('metric').notNull(),
  operator: alertOperatorEnum('operator').notNull(),
  threshold: real('threshold').notNull(),
  intervalMinutes: integer('interval_minutes').notNull().default(5),
  isActive: boolean('is_active').notNull().default(true),
  status: alertStatusEnum('status').notNull().default('ok'),
  notificationChannels: text('notification_channels').array().notNull().default([]),
  webhookUrl: text('webhook_url'),
  lastTriggeredAt: timestamp('last_triggered_at'),
  nextEvaluationAt: timestamp('next_evaluation_at').notNull().defaultNow(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export type Alert = typeof alerts.$inferSelect;
export type NewAlert = typeof alerts.$inferInsert;
export type AlertOperator = 'gt' | 'lt' | 'eq' | 'gte' | 'lte';
