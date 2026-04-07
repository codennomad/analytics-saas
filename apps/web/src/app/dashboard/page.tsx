'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth/AuthProvider';
import { trpc } from '@/lib/trpc/client';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { subDays, format } from 'date-fns';

type DateRange = '7d' | '30d' | '90d';

export default function Dashboard() {
  const { user } = useAuth();
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [dateRange, setDateRange] = useState<DateRange>('7d');

  const { data: projects } = trpc.projects.list.useQuery(undefined, { enabled: !!user });

  const dateRangeMap: Record<DateRange, number> = {
    '7d': 7,
    '30d': 30,
    '90d': 90,
  };

  const startDate = subDays(new Date(), dateRangeMap[dateRange]);
  const endDate = new Date();

  const { data: metrics, isLoading: metricsLoading } = trpc.analytics.timeseries.useQuery(
    {
      projectId: selectedProjectId!,
      metric: 'pageviews',
      interval: dateRange === '7d' ? '1h' : '1d',
      dateFrom: startDate,
      dateTo: endDate,
    },
    { enabled: !!selectedProjectId }
  );

  const { data: visitorsMetrics } = trpc.analytics.timeseries.useQuery(
    {
      projectId: selectedProjectId!,
      metric: 'unique_visitors',
      interval: dateRange === '7d' ? '1h' : '1d',
      dateFrom: startDate,
      dateTo: endDate,
    },
    { enabled: !!selectedProjectId }
  );

  useEffect(() => {
    if (projects && projects.length > 0 && !selectedProjectId) {
      setSelectedProjectId(projects[0]!.id);
    }
  }, [projects, selectedProjectId]);

  const totalPageviews = metrics?.reduce((acc, point) => acc + point.value, 0) || 0;
  const totalVisitors = visitorsMetrics?.reduce((acc, point) => acc + point.value, 0) || 0;

  const chartData = metrics?.map((point, index) => ({
    timestamp: format(new Date(point.period), dateRange === '7d' ? 'MMM dd HH:mm' : 'MMM dd'),
    pageviews: point.value,
    visitors: visitorsMetrics?.[index]?.value || 0,
  })) || [];

  return (
    <AppLayout>
      <div className="container mx-auto px-4 py-8">
        <Breadcrumbs items={[{ label: 'Dashboard' }]} className="mb-4" />
        <div className="mb-8">
          <h2 className="text-3xl font-bold">Analytics Dashboard</h2>
          <p className="mt-2 text-muted-foreground">
            Track your website performance in real-time
          </p>
        </div>

        {!projects || projects.length === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>No Projects Yet</CardTitle>
              <CardDescription>Create your first project to start tracking analytics</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/projects/new">
                <Button>Create Project</Button>
              </Link>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Project:</span>
                <Select 
                  value={selectedProjectId ?? ''} 
                  onValueChange={(val) => setSelectedProjectId(val || null)}
                >
                  <SelectTrigger className="w-[250px]">
                    <SelectValue placeholder="Select project" />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        {project.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Period:</span>
                <Select value={dateRange} onValueChange={(val) => setDateRange(val as DateRange)}>
                  <SelectTrigger className="w-[150px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="7d">Last 7 days</SelectItem>
                    <SelectItem value="30d">Last 30 days</SelectItem>
                    <SelectItem value="90d">Last 90 days</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="mb-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle>Total Pageviews</CardTitle>
                  <CardDescription>
                    {dateRange === '7d' ? 'Last 7 days' : dateRange === '30d' ? 'Last 30 days' : 'Last 90 days'}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {metricsLoading ? (
                    <div className="h-8 w-20 animate-pulse rounded bg-muted"></div>
                  ) : (
                    <>
                      <div className="text-3xl font-bold">{totalPageviews.toLocaleString()}</div>
                      {totalPageviews === 0 && (
                        <p className="text-xs text-muted-foreground">No events yet</p>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Unique Visitors</CardTitle>
                  <CardDescription>
                    {dateRange === '7d' ? 'Last 7 days' : dateRange === '30d' ? 'Last 30 days' : 'Last 90 days'}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {metricsLoading ? (
                    <div className="h-8 w-20 animate-pulse rounded bg-muted"></div>
                  ) : (
                    <>
                      <div className="text-3xl font-bold">{totalVisitors.toLocaleString()}</div>
                      {totalVisitors === 0 && (
                        <p className="text-xs text-muted-foreground">No visitors yet</p>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Avg. per Day</CardTitle>
                  <CardDescription>Average daily pageviews</CardDescription>
                </CardHeader>
                <CardContent>
                  {metricsLoading ? (
                    <div className="h-8 w-20 animate-pulse rounded bg-muted"></div>
                  ) : (
                    <>
                      <div className="text-3xl font-bold">
                        {Math.round(totalPageviews / dateRangeMap[dateRange]).toLocaleString()}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card className="mt-8">
              <CardHeader>
                <CardTitle>Traffic Overview</CardTitle>
                <CardDescription>Pageviews and unique visitors over time</CardDescription>
              </CardHeader>
              <CardContent>
                {metricsLoading ? (
                  <div className="h-[400px] w-full animate-pulse rounded bg-muted"></div>
                ) : chartData.length === 0 ? (
                  <div className="flex h-[400px] items-center justify-center">
                    <div className="text-center">
                      <p className="text-muted-foreground">No data available for this period</p>
                      <p className="mt-2 text-sm text-muted-foreground">
                        Start sending events to see your analytics
                      </p>
                    </div>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={400}>
                    <LineChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis
                        dataKey="timestamp"
                        tick={{ fontSize: 12 }}
                        angle={-45}
                        textAnchor="end"
                        height={80}
                      />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Legend />
                      <Line
                        type="monotone"
                        dataKey="pageviews"
                        stroke="#8884d8"
                        strokeWidth={2}
                        name="Pageviews"
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="visitors"
                        stroke="#82ca9d"
                        strokeWidth={2}
                        name="Unique Visitors"
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card className="mt-8">
              <CardHeader>
                <CardTitle>Quick Actions</CardTitle>
                <CardDescription>Manage your analytics setup</CardDescription>
              </CardHeader>
              <CardContent className="flex gap-4">
                <Link href="/projects">
                  <Button variant="outline">Manage Projects</Button>
                </Link>
                <Link href="/projects/new">
                  <Button>Create New Project</Button>
                </Link>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </AppLayout>
  );
}
