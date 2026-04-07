'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth/AuthProvider';
import { trpc } from '@/lib/trpc/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function ProjectDetailPage() {
  const router = useRouter();
  const params = useParams();
  const projectId = params.id as string;
  const { user, isLoading: authLoading } = useAuth();
  const [newApiKey, setNewApiKey] = useState<string | null>(null);
  const [keyName, setKeyName] = useState('');

  const { data: project, isLoading: projectLoading, refetch } = trpc.projects.get.useQuery(
    { projectId },
    { enabled: !!user && !!projectId }
  );

  const createApiKey = trpc.projects.createApiKey.useMutation({
    onSuccess: (data) => {
      setNewApiKey(data.key);
      setKeyName('');
      refetch();
    },
  });

  const revokeApiKey = trpc.projects.revokeApiKey.useMutation({
    onSuccess: () => {
      refetch();
    },
  });

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
    }
  }, [user, authLoading, router]);

  if (authLoading || projectLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent"></div>
          <p className="mt-4 text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user || !project) {
    return null;
  }

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    await createApiKey.mutateAsync({
      projectId,
      name: keyName || undefined,
    });
  };

  const handleRevokeKey = async (apiKeyId: string) => {
    if (confirm('Are you sure you want to revoke this API key? This action cannot be undone.')) {
      await revokeApiKey.mutateAsync({ apiKeyId });
    }
  };

  const handleCopyKey = (key: string) => {
    navigator.clipboard.writeText(key);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b bg-white">
        <div className="container mx-auto flex items-center justify-between px-4 py-4">
          <Link href="/dashboard">
            <h1 className="text-2xl font-bold cursor-pointer hover:text-primary">Analytics Platform</h1>
          </Link>
          <div className="flex items-center gap-4">
            <Link href="/projects">
              <Button variant="ghost">← Back to Projects</Button>
            </Link>
            <span className="text-sm text-muted-foreground">{user.email}</span>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <div className="mb-8">
          <h2 className="text-3xl font-bold">{project.name}</h2>
          <p className="mt-2 text-muted-foreground">{project.description || 'No description'}</p>
          <div className="mt-4 flex items-center gap-4 text-sm">
            <div>
              <span className="text-muted-foreground">Slug: </span>
              <code className="rounded bg-muted px-2 py-1">{project.slug}</code>
            </div>
            <div>
              <span className="text-muted-foreground">Created: </span>
              <span>{new Date(project.createdAt).toLocaleDateString()}</span>
            </div>
          </div>
        </div>

        {/* New API Key Display */}
        {newApiKey && (
          <Card className="mb-8 border-yellow-200 bg-yellow-50">
            <CardHeader>
              <CardTitle>New API Key Created</CardTitle>
              <CardDescription className="text-yellow-800">
                ⚠️ Copy this key now - you won&apos;t be able to see it again
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex gap-2">
                <Input
                  value={newApiKey}
                  readOnly
                  className="font-mono text-sm"
                />
                <Button variant="outline" onClick={() => handleCopyKey(newApiKey)}>
                  Copy
                </Button>
                <Button variant="outline" onClick={() => setNewApiKey(null)}>
                  Dismiss
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Create New API Key */}
        <Card className="mb-8">
          <CardHeader>
            <CardTitle>Create New API Key</CardTitle>
            <CardDescription>Generate a new API key for this project</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateApiKey} className="flex gap-2">
              <div className="flex-1">
                <Label htmlFor="keyName" className="sr-only">
                  Key Name
                </Label>
                <Input
                  id="keyName"
                  placeholder="Key name (optional)"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  disabled={createApiKey.isPending}
                />
              </div>
              <Button type="submit" disabled={createApiKey.isPending}>
                {createApiKey.isPending ? 'Creating...' : 'Create Key'}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* API Keys List */}
        <Card>
          <CardHeader>
            <CardTitle>API Keys</CardTitle>
            <CardDescription>
              Manage API keys for this project. Active keys: {project.apiKeys.filter((k) => k.isActive).length}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {project.apiKeys.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">No API keys yet</p>
            ) : (
              <div className="space-y-4">
                {project.apiKeys.map((key) => (
                  <div
                    key={key.id}
                    className="flex items-center justify-between rounded-lg border p-4"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{key.name}</span>
                        {!key.isActive && (
                          <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">
                            Revoked
                          </span>
                        )}
                      </div>
                      <code className="text-sm text-muted-foreground">{key.keyPrefix}...</code>
                      <div className="mt-1 flex items-center gap-4 text-xs text-muted-foreground">
                        <span>Created: {new Date(key.createdAt).toLocaleDateString()}</span>
                        {key.lastUsedAt && (
                          <span>Last used: {new Date(key.lastUsedAt).toLocaleDateString()}</span>
                        )}
                      </div>
                    </div>
                    {key.isActive && (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => handleRevokeKey(key.id)}
                        disabled={revokeApiKey.isPending}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
