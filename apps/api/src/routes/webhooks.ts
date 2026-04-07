import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import Stripe from 'stripe';
import { organizations, stripeWebhookEvents } from '@analytics/db';
import { eq } from 'drizzle-orm';

export async function webhookRoutes(app: FastifyInstance): Promise<void> {
  const db = (app as any).db as import('@analytics/db').DbClient;
  const stripeSecret = process.env['STRIPE_SECRET_KEY'] ?? '';
  const webhookSecret = process.env['STRIPE_WEBHOOK_SECRET'] ?? '';
  const stripe = new Stripe(stripeSecret, { apiVersion: '2025-02-24.acacia' });

  // Capture raw body for Stripe signature verification BEFORE JSON parsing
  // Stripe HMAC is computed over the raw UTF-8 body bytes (OWASP integrity)
  const rawBodies = new WeakMap<FastifyRequest, string>();
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (req, body, done) => {
      rawBodies.set(req, body as string);
      done(null, JSON.parse(body as string));
    },
  );

  // POST /api/webhooks/stripe
  app.post(
    '/stripe',
    {},
    async (request: FastifyRequest, reply: FastifyReply) => {
      const sig = request.headers['stripe-signature'] as string | undefined;
      if (!sig) {
        return reply.code(400).send({ error: 'Missing stripe-signature header' });
      }

      const rawBody = rawBodies.get(request) ?? JSON.stringify(request.body);

      let event: Stripe.Event;
      try {
        event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
      } catch {
        return reply.code(400).send({ error: 'Invalid webhook signature' });
      }

      // Idempotency guard — ignore previously processed events
      const existing = await db.query.stripeWebhookEvents.findFirst({
        where: eq(stripeWebhookEvents.stripeEventId, event.id),
      });

      if (existing) {
        return reply.code(200).send({ received: true, idempotent: true });
      }

      // Insert idempotency record — ON CONFLICT DO NOTHING handles concurrent duplicates
      // Returns empty array if another concurrent request already inserted this event
      const inserted = await db
        .insert(stripeWebhookEvents)
        .values({
          stripeEventId: event.id,
          type: event.type,
          processedAt: new Date(),
        })
        .onConflictDoNothing()
        .returning({ id: stripeWebhookEvents.id });

      if (inserted.length === 0) {
        // Concurrent duplicate — already being processed by another request
        return reply.code(200).send({ received: true, idempotent: true });
      }

      try {
        await handleStripeEvent(db, stripe, event);
      } catch (err) {
        app.log.error({ err, eventId: event.id, eventType: event.type }, 'Stripe event handler failed');
      }

      return reply.code(200).send({ received: true });
    },
  );
}

async function handleStripeEvent(
  db: import('@analytics/db').DbClient,
  stripe: Stripe,
  event: Stripe.Event,
): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      const orgId = session.metadata?.['organizationId'];
      if (!orgId) break;

      await db
        .update(organizations)
        .set({
          plan: 'pro',
          stripeSubscriptionId: session.subscription as string,
          updatedAt: new Date(),
        })
        .where(eq(organizations.id, orgId));
      break;
    }

    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      const orgId = (sub.metadata as Record<string, string>)?.['organizationId'];
      if (!orgId) break;

      await db
        .update(organizations)
        .set({ plan: 'free', stripeSubscriptionId: null, updatedAt: new Date() })
        .where(eq(organizations.id, orgId));
      break;
    }

    case 'invoice.paid':
    case 'invoice.payment_failed':
      // Handled async via BullMQ workers; webhook just records idempotency
      break;

    default:
      break;
  }
}
