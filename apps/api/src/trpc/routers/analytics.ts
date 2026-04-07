import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { protectedProcedure, router } from '../trpc';
import { AnalyticsEngine } from '@analytics/analytics-engine';
import { projects } from '@analytics/db';
import { eq, and } from 'drizzle-orm';

export const analyticsRouter = router({
  /**
   * Timeseries query — returns aggregated metrics over time
   */
  timeseries: protectedProcedure
    .input(
      z.object({
        projectId: z.string().uuid(),
        metric: z.enum(['pageviews', 'unique_visitors', 'sessions']),
        interval: z.enum(['1h', '1d']),
        dateFrom: z.coerce.date(),
        dateTo: z.coerce.date(),
        filters: z
          .array(
            z.object({
              field: z.string(),
              operator: z.enum(['eq', 'neq']),
              value: z.string(),
            }),
          )
          .optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Verify user has access to this project
      const project = await ctx.db.query.projects.findFirst({
        where: and(
          eq(projects.id, input.projectId),
          eq(projects.organizationId, ctx.user.organizationId),
        ),
      });

      if (!project || project.deletedAt !== null) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Project not found or access denied',
        });
      }

      const clickhouseUrl = process.env['CLICKHOUSE_URL'];
      if (!clickhouseUrl) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'ClickHouse URL not configured',
        });
      }

      const engine = new AnalyticsEngine(clickhouseUrl);

      const result = await engine.getTimeseriesMetrics({
        orgId: ctx.user.organizationId,
        projectId: input.projectId,
        metric: input.metric,
        interval: input.interval,
        dateFrom: input.dateFrom,
        dateTo: input.dateTo,
        filters: input.filters || [],
      });

      return result;
    }),

  /**
   * Top pages query — returns most visited pages
   */
  topPages: protectedProcedure
    .input(
      z.object({
        projectId: z.string().uuid(),
        dateFrom: z.coerce.date(),
        dateTo: z.coerce.date(),
        limit: z.number().int().min(1).max(100).default(10),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Verify access
      const project = await ctx.db.query.projects.findFirst({
        where: and(
          eq(projects.id, input.projectId),
          eq(projects.organizationId, ctx.user.organizationId),
        ),
      });

      if (!project || project.deletedAt !== null) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Project not found or access denied',
        });
      }

      // TODO: Implement topPages query in AnalyticsEngine
      // For now, return placeholder
      return [
        { page: '/home', pageviews: 1250, uniqueVisitors: 890 },
        { page: '/about', pageviews: 340, uniqueVisitors: 280 },
        { page: '/pricing', pageviews: 220, uniqueVisitors: 195 },
      ];
    }),
});
