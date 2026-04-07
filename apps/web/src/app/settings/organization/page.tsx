'use client';

import { useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { SettingsLayout } from '@/components/layout/SettingsLayout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { trpc } from '@/lib/trpc/client';

export default function OrganizationSettingsPage() {
  const { data: org, isLoading, refetch } = trpc.organizations.get.useQuery();
  const [name, setName] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [isEditing, setIsEditing] = useState(false);

  const updateOrg = trpc.organizations.update.useMutation({
    onSuccess: () => {
      refetch();
      setIsEditing(false);
    },
  });

  const handleEdit = () => {
    setName(org?.name || '');
    setBillingEmail(org?.billingEmail || '');
    setIsEditing(true);
  };

  const handleSave = async () => {
    await updateOrg.mutateAsync({
      name: name !== org?.name ? name : undefined,
      billingEmail: billingEmail !== org?.billingEmail ? billingEmail : undefined,
    });
  };

  const handleCancel = () => {
    setIsEditing(false);
    setName('');
    setBillingEmail('');
  };

  return (
    <AppLayout>
      <div className="container mx-auto px-4 py-8">
        <SettingsLayout>
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent"></div>
            </div>
          ) : (
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Organization Information</CardTitle>
                  <CardDescription>
                    Manage your organization details and settings
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {!isEditing ? (
                    <>
                      <div className="space-y-2">
                        <Label>Organization Name</Label>
                        <p className="text-sm">{org?.name}</p>
                      </div>
                      <div className="space-y-2">
                        <Label>Billing Email</Label>
                        <p className="text-sm">{org?.billingEmail}</p>
                      </div>
                      <div className="space-y-2">
                        <Label>Slug</Label>
                        <code className="block rounded bg-muted px-3 py-2 text-sm">
                          {org?.slug}
                        </code>
                      </div>
                      <div className="space-y-2">
                        <Label>Plan</Label>
                        <p className="text-sm capitalize">{org?.plan}</p>
                      </div>
                      <div className="space-y-2">
                        <Label>Monthly Event Quota</Label>
                        <p className="text-sm">{org?.monthlyEventQuota.toLocaleString()} events</p>
                      </div>
                      <div className="space-y-2">
                        <Label>Data Retention</Label>
                        <p className="text-sm">{org?.retentionDays} days</p>
                      </div>
                      <Button onClick={handleEdit}>Edit Organization</Button>
                    </>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="name">Organization Name</Label>
                        <Input
                          id="name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="My Organization"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="billingEmail">Billing Email</Label>
                        <Input
                          id="billingEmail"
                          type="email"
                          value={billingEmail}
                          onChange={(e) => setBillingEmail(e.target.value)}
                          placeholder="billing@example.com"
                        />
                      </div>
                      {updateOrg.error && (
                        <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                          {updateOrg.error.message}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <Button onClick={handleSave} disabled={updateOrg.isPending}>
                          {updateOrg.isPending ? 'Saving...' : 'Save Changes'}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={handleCancel}
                          disabled={updateOrg.isPending}
                        >
                          Cancel
                        </Button>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Created</CardTitle>
                  <CardDescription>Organization creation date</CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-sm">
                    {org?.createdAt ? new Date(org.createdAt).toLocaleString() : 'N/A'}
                  </p>
                </CardContent>
              </Card>
            </div>
          )}
        </SettingsLayout>
      </div>
    </AppLayout>
  );
}
