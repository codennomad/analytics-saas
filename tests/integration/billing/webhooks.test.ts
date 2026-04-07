import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { organizations, stripeWebhookEvents } from '@analytics/db';
import Stripe from 'stripe';
import { buildApp } from '../../../apps/api/src/app';
import { getDb, createTestOrganization, cleanupTestData } from '../../helpers/db';
import type { FastifyInstance } from 'fastify';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '@analytics/db';

const WEBHOOK_SECRET = 'whsec_test_secret'; // matches containers.ts setup
const stripe = new Stripe('sk_test_fake', { apiVersion: '2025-02-24.acacia' });

let app: FastifyInstance;
let db: NodePgDatabase<typeof schema>;

/**
 * Builds a minimal valid Stripe event object for testing.
 * The `data` parameter is used as `event.data.object`.
 */
function buildStripeEvent(type: string, data: Record<string, unknown>): Stripe.Event {
  return {
    id: `evt_test_${crypto.randomUUID().replace(/-/g, '')}`,
    object: 'event',
    api_version: '2025-02-24.acacia',
    created: Math.floor(Date.now() / 1000),
    type: type as Stripe.Event['type'],
    data: { object: data as unknown as Stripe.Event['data']['object'] },
    livemode: false,
    pending_webhooks: 0,
    request: null,
  } as Stripe.Event;
}

beforeEach(async () => {
  db = getDb();
  app = await buildApp({ testing: true, db: db as any });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  await cleanupTestData(db);
});

describe('Stripe Webhooks — idempotência e consistência', () => {
  it('processa checkout.session.completed e ativa plano Pro', async () => {
    const org = await createTestOrganization(db, { plan: 'free' });

    const event = buildStripeEvent('checkout.session.completed', {
      id: `cs_test_${Date.now()}`,
      object: 'checkout.session',
      metadata: { organizationId: org.id },
      subscription: 'sub_test123',
    });

    const payload = JSON.stringify(event);
    const sig = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: WEBHOOK_SECRET,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: { 'stripe-signature': sig, 'content-type': 'application/json' },
      payload,
    });

    expect(res.statusCode).toBe(200);

    const updated = await db.query.organizations.findFirst({
      where: eq(organizations.id, org.id),
    });
    expect(updated!.plan).toBe('pro');
    expect(updated!.stripeSubscriptionId).toBe('sub_test123');
  });

  it('webhook duplicado é ignorado (idempotência)', async () => {
    const event = buildStripeEvent('invoice.paid', {
      id: `in_test_${Date.now()}`,
      object: 'invoice',
      amount_paid: 9900,
    });

    const payload = JSON.stringify(event);
    const sig = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: WEBHOOK_SECRET,
    });

    const send = () =>
      app.inject({
        method: 'POST',
        url: '/api/webhooks/stripe',
        headers: { 'stripe-signature': sig, 'content-type': 'application/json' },
        payload,
      });

    // Send same webhook concurrently — idempotency must handle race condition
    const [r1, r2] = await Promise.all([send(), send()]);

    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);

    const processed = await db.query.stripeWebhookEvents.findMany({
      where: eq(stripeWebhookEvents.stripeEventId, event.id),
    });
    expect(processed.length).toBe(1); // Processado apenas uma vez
  });

  it('rejeita webhook com assinatura inválida', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: {
        'stripe-signature': 'invalid-sig',
        'content-type': 'application/json',
      },
      payload: JSON.stringify({ type: 'test.event' }),
    });

    expect(res.statusCode).toBe(400);
  });
});
