'use client';

import { AppLayout } from '@/components/layout/AppLayout';
import { SettingsLayout } from '@/components/layout/SettingsLayout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { trpc } from '@/lib/trpc/client';

export default function BillingSettingsPage() {
  const { data: org } = trpc.organizations.get.useQuery();
  const { data: usage } = trpc.organizations.usage.useQuery();
  const createCheckout = trpc.billing.createCheckoutSession.useMutation();
  const createPortal = trpc.billing.createPortalSession.useMutation();

  const handleUpgrade = async () => {
    try {
      const result = await createCheckout.mutateAsync({
        priceId: process.env.NEXT_PUBLIC_STRIPE_PRO_PRICE_ID || 'price_pro',
        successUrl: `${window.location.origin}/settings/billing?success=true`,
        cancelUrl: `${window.location.origin}/settings/billing`,
      });

      // Redirect to Stripe Checkout
      if (result.url) {
        window.location.href = result.url;
      }
    } catch (error) {
      console.error('Failed to create checkout session:', error);
    }
  };

  const handleManageBilling = async () => {
    try {
      const result = await createPortal.mutateAsync({
        returnUrl: `${window.location.origin}/settings/billing`,
      });

      // Redirect to Stripe Customer Portal
      if (result.url) {
        window.location.href = result.url;
      }
    } catch (error) {
      console.error('Failed to create portal session:', error);
    }
  };

  return (
    <AppLayout>
      <div className="container mx-auto px-4 py-8">
        <SettingsLayout>
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Current Plan</CardTitle>
                <CardDescription>Your subscription and billing information</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Plan</span>
                    <span className="text-lg font-bold capitalize">{org?.plan}</span>
                  </div>
                  {org?.plan === 'free' && (
                    <p className="text-sm text-muted-foreground">
                      Upgrade to Pro for more events and features
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Monthly Event Quota</span>
                    <span className="text-sm">{org?.monthlyEventQuota.toLocaleString()} events</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Data Retention</span>
                    <span className="text-sm">{org?.retentionDays} days</span>
                  </div>
                </div>

                {org?.plan === 'free' && (
                  <Button onClick={handleUpgrade} disabled={createCheckout.isPending}>
                    {createCheckout.isPending ? 'Loading...' : 'Upgrade to Pro'}
                  </Button>
                )}

                {org?.plan === 'pro' && org.stripeCustomerId && (
                  <Button variant="outline" onClick={handleManageBilling} disabled={createPortal.isPending}>
                    {createPortal.isPending ? 'Loading...' : 'Manage Billing'}
                  </Button>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Usage This Month</CardTitle>
                <CardDescription>
                  Current billing period: {usage?.currentPeriodStart ? new Date(usage.currentPeriodStart).toLocaleDateString() : 'N/A'} - {usage?.currentPeriodEnd ? new Date(usage.currentPeriodEnd).toLocaleDateString() : 'N/A'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Events Used</span>
                    <span className="text-sm">
                      {usage?.eventsUsed.toLocaleString()} / {usage?.eventsLimit.toLocaleString()}
                    </span>
                  </div>
                  <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-primary transition-all"
                      style={{
                        width: `${Math.min(((usage?.eventsUsed || 0) / (usage?.eventsLimit || 1)) * 100, 100)}%`,
                      }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {((((usage?.eventsUsed || 0) / (usage?.eventsLimit || 1)) * 100).toFixed(1))}% used
                  </p>
                </div>

                {((usage?.eventsUsed || 0) / (usage?.eventsLimit || 1)) > 0.8 && (
                  <div className="rounded-md bg-yellow-50 border border-yellow-200 p-3">
                    <p className="text-sm text-yellow-800">
                      ⚠️ You&apos;re nearing your monthly quota. Consider upgrading to avoid service interruption.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {org?.stripeCustomerId && (
              <Card>
                <CardHeader>
                  <CardTitle>Billing Details</CardTitle>
                  <CardDescription>Manage your payment methods and invoices</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">Stripe Customer ID</span>
                      <code className="text-xs">{org.stripeCustomerId}</code>
                    </div>
                    {org.stripeSubscriptionId && (
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Subscription ID</span>
                        <code className="text-xs">{org.stripeSubscriptionId}</code>
                      </div>
                    )}
                  </div>

                  <Button variant="outline">Manage Billing</Button>
                </CardContent>
              </Card>
            )}
          </div>
        </SettingsLayout>
      </div>
    </AppLayout>
  );
}
