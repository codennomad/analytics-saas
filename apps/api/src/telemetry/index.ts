import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { Resource } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { FastifyInstrumentation } from '@opentelemetry/instrumentation-fastify';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { RedisInstrumentation } from '@opentelemetry/instrumentation-redis-4';

// --- Metrics Exporter (Prometheus) ---
const prometheusExporter = new PrometheusExporter(
  {
    port: 9464,
    endpoint: '/metrics',
  },
  () => {
    console.log('[Telemetry] Prometheus metrics available at http://localhost:9464/metrics');
  }
);

// --- Trace Exporter (OTLP → Grafana Cloud) ---
const traceExporter = new OTLPTraceExporter({
  url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318/v1/traces',
  headers: parseHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS || ''),
});

// --- Resource Attributes ---
const resource = new Resource({
  [ATTR_SERVICE_NAME]: 'analytics-api',
  [ATTR_SERVICE_VERSION]: process.env.npm_package_version || '0.0.1',
  environment: process.env.NODE_ENV || 'development',
});

// --- SDK Configuration ---
const sdk = new NodeSDK({
  resource,
  traceExporter,
  metricReader: prometheusExporter,
  instrumentations: [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: (req) => {
        // Ignore health checks from traces
        return req.url?.includes('/health') || req.url?.includes('/metrics');
      },
    }),
    new FastifyInstrumentation(),
    new PgInstrumentation({
      enhancedDatabaseReporting: true,
    }),
    new RedisInstrumentation(),
  ],
});

// --- Graceful Shutdown ---
process.on('SIGTERM', async () => {
  try {
    await sdk.shutdown();
    console.log('[Telemetry] SDK shut down successfully');
  } catch (error) {
    console.error('[Telemetry] Error shutting down SDK:', error);
  } finally {
    process.exit(0);
  }
});

// --- Start SDK ---
sdk.start();
console.log('[Telemetry] OpenTelemetry SDK started');

// --- Helper Functions ---
function parseHeaders(headersString: string): Record<string, string> {
  if (!headersString) return {};
  
  const headers: Record<string, string> = {};
  const pairs = headersString.split(',');
  
  for (const pair of pairs) {
    const [key, value] = pair.split('=');
    if (key && value) {
      headers[key.trim()] = value.trim();
    }
  }
  
  return headers;
}

export { sdk };
