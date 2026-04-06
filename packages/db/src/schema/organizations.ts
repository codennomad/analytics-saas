import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  integer,
  jsonb,
  pgEnum,
} from 'drizzle-orm/pg-core';

export const planEnum = pgEnum('plan', ['free', 'pro', 'enterprise']);

export interface OrganizationSettings {
  allowedDomains?: string[];
  notificationEmail?: string;
  webhookUrl?: string;
  timezone?: string;
  features?: Record<string, boolean>;
}

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 63 }).notNull().unique(),
  name: varchar('name', { length: 255 }).notNull(),
  plan: planEnum('plan').notNull().default('free'),
  stripeCustomerId: varchar('stripe_customer_id', { length: 255 }),
  stripeSubscriptionId: varchar('stripe_subscription_id', { length: 255 }),
  stripeSubscriptionItemId: varchar('stripe_subscription_item_id', { length: 255 }),
  billingEmail: varchar('billing_email', { length: 255 }).notNull(),
  settings: jsonb('settings').$type<OrganizationSettings>().notNull().default({}),
  monthlyEventQuota: integer('monthly_event_quota').notNull().default(100_000),
  retentionDays: integer('retention_days').notNull().default(30),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  deletedAt: timestamp('deleted_at'),
});

export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
