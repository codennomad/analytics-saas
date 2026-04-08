# Analytics SaaS — Infrastructure & Deployment

Production-grade infrastructure for Analytics SaaS platform.

## 📋 Stack Summary

- **Frontend**: Next.js 14, tRPC, Tailwind CSS
- **Backend**: Fastify, Drizzle ORM, PostgreSQL 16, Redis 7, ClickHouse 23
- **Workers**: BullMQ (alert evaluation, usage reports, data exports)
- **Infrastructure**: Terraform, Kubernetes (EKS), Docker
- **Observability**: OpenTelemetry → Grafana Cloud
- **CI/CD**: GitHub Actions (quality gates, automated deploys)

---

## 🚀 Quick Start (Local Development)

### Prerequisites

- Node.js 20+
- pnpm 9+
- Docker + Docker Compose

### Setup

```bash
# Install dependencies
pnpm install

# Start infrastructure (PostgreSQL, Redis, ClickHouse)
pnpm docker:up

# Run database migrations
pnpm db:migrate

# Start all services in dev mode
pnpm dev

# Run tests
pnpm test:unit
pnpm test:integration
pnpm test:e2e
```

### Services

- **API**: http://localhost:3000
- **Ingest**: http://localhost:3001
- **Web Dashboard**: http://localhost:3002
- **PostgreSQL**: localhost:5432
- **Redis**: localhost:6379
- **ClickHouse**: localhost:8123

---

## 🏗️ Infrastructure (Terraform)

### Provision AWS Resources

```bash
cd infrastructure/terraform

# Initialize Terraform
terraform init

# Plan changes
terraform plan -var-file=production.tfvars

# Apply changes
terraform apply -var-file=production.tfvars
```

### Resources Created

- **VPC**: Multi-AZ with public/private subnets
- **RDS PostgreSQL 16**: Multi-AZ, automated backups, Performance Insights
- **ElastiCache Redis 7**: Multi-AZ replication group
- **EC2 ClickHouse**: c6i.2xlarge with 500GB GP3 storage
- **EKS Cluster**: Kubernetes 1.29 with autoscaling node groups

### Outputs

```bash
terraform output rds_endpoint
terraform output redis_endpoint
terraform output clickhouse_private_ip
terraform output eks_cluster_endpoint
```

---

## ☸️ Kubernetes Deployment

### Configure kubectl

```bash
aws eks update-kubeconfig --name production-analytics-saas --region us-east-1
```

### Deploy Services

```bash
cd infrastructure/kubernetes

# Create namespace
kubectl apply -f namespace.yaml

# Create secrets (update secrets.yaml first)
kubectl apply -f secrets.yaml

# Deploy services
kubectl apply -f api-deployment.yaml
kubectl apply -f ingest-deployment.yaml
kubectl apply -f web-deployment.yaml
kubectl apply -f workers-deployment.yaml

# Deploy ingress (requires nginx-ingress-controller)
kubectl apply -f ingress.yaml
```

### Check Status

```bash
kubectl -n analytics-saas get pods
kubectl -n analytics-saas get svc
kubectl -n analytics-saas logs deployment/api -f
```

### Scale Services

```bash
# Manual scaling
kubectl -n analytics-saas scale deployment/ingest --replicas=10

# Autoscaling (HPA already configured for ingest)
kubectl -n analytics-saas get hpa
```

---

## 🔄 CI/CD Pipeline

### GitHub Actions Workflows

1. **ci.yml**: Lint, type-check, unit tests, integration tests, build
2. **e2e.yml**: Playwright E2E tests (chromium + mobile)
3. **security.yml**: OWASP tests, dependency scan, CodeQL, secret scan
4. **performance.yml**: k6 load tests (weekly)
5. **deploy.yml**: Build Docker images, deploy to staging/production

### Quality Gates (Must Pass)

- ✅ Lint + TypeScript type-check
- ✅ Unit tests (≥80% coverage)
- ✅ Integration tests (21/21 passing)
- ✅ Regression & contract tests (31/31 passing)
- ✅ E2E tests (12/12 passing)
- ✅ Security tests (OWASP Top 10, no High/Critical vulnerabilities)
- ✅ Build success (all apps compile)

### Manual Deploy

```bash
# Trigger deploy to staging
gh workflow run deploy.yml -f environment=staging

# Trigger deploy to production
gh workflow run deploy.yml -f environment=production
```

---

## 📊 Observability

### Metrics (Prometheus)

Each service exposes Prometheus metrics at `:9464/metrics`:

```bash
# Scrape metrics
curl http://localhost:9464/metrics
```

Key metrics:
- `http_request_duration_seconds` (P50, P95, P99)
- `events_ingested_total`
- `analytics_query_duration_seconds`
- `quota_exceeded_total`

### Traces (OpenTelemetry → Grafana Cloud)

Configure in `.env`:

```env
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp-gateway-prod.grafana.net/otlp
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic <base64-credentials>
```

Traces are automatically sent to Grafana Cloud for:
- HTTP requests (Fastify)
- Database queries (PostgreSQL)
- Redis operations
- ClickHouse queries

### Logs

Production logs are JSON-formatted:

```bash
# View logs in Kubernetes
kubectl -n analytics-saas logs -f deployment/api

# Filter for errors
kubectl -n analytics-saas logs deployment/api | jq 'select(.level == "error")'
```

---

## 🔐 Security

### Secrets Management

Production secrets are stored in:
- **AWS Secrets Manager** (database passwords, API keys)
- **Kubernetes Secrets** (deployment-time secrets)

Never commit secrets to Git. Use `.env.production.example` as template.

### Security Headers

All responses include:
- `Content-Security-Policy`
- `Strict-Transport-Security` (HSTS)
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`

### Circuit Breaker

Configured for external services (Stripe) to prevent cascading failures:

```bash
# Check circuit breaker status
curl http://localhost:3000/health/circuit-breaker
```

---

## 📖 Runbook

### Common Operations

#### Deploy New Version

```bash
# 1. Merge PR to main (triggers CI)
# 2. Tag release
git tag -a v1.2.3 -m "Release v1.2.3"
git push origin v1.2.3

# 3. GitHub Actions automatically:
#    - Builds Docker images
#    - Pushes to GHCR
#    - Deploys to production (rolling update)
```

#### Rollback Deployment

```bash
# Kubernetes rollback
kubectl -n analytics-saas rollout undo deployment/api
kubectl -n analytics-saas rollout undo deployment/ingest
kubectl -n analytics-saas rollout undo deployment/web

# Or via deploy workflow (manual trigger with previous tag)
gh workflow run deploy.yml -f environment=production
```

#### Scale for Traffic Spike

```bash
# Ingest service (handles event ingestion)
kubectl -n analytics-saas scale deployment/ingest --replicas=20

# API service (handles dashboard queries)
kubectl -n analytics-saas scale deployment/api --replicas=10
```

#### Database Maintenance

```bash
# Run migration
kubectl -n analytics-saas run migration \
  --image=ghcr.io/OWNER/REPO/api:latest \
  --restart=Never \
  --env="DATABASE_URL=$DATABASE_URL" \
  -- node apps/api/dist/migrate.js

# Check migration status
kubectl -n analytics-saas logs migration
```

#### View Real-Time Metrics

```bash
# Prometheus metrics
kubectl -n analytics-saas port-forward deployment/api 9464:9464
curl http://localhost:9464/metrics

# Grafana Cloud (via browser)
open https://yourorg.grafana.net/d/analytics-saas-overview
```

---

## 🔥 Incident Response

### High Latency (P95 > 2s)

1. Check autoscaling status: `kubectl -n analytics-saas get hpa`
2. Check pod resource usage: `kubectl -n analytics-saas top pods`
3. Check ClickHouse query performance: query slow log
4. Scale ingest horizontally: `kubectl scale deployment/ingest --replicas=15`

### Database Connection Pool Exhausted

1. Check active connections:
   ```sql
   SELECT count(*) FROM pg_stat_activity WHERE state = 'active';
   ```
2. Kill long-running queries:
   ```sql
   SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state = 'idle in transaction' AND query_start < NOW() - INTERVAL '5 minutes';
   ```
3. Increase connection pool in deployment: update `DATABASE_URL` max connections

### Circuit Breaker Open (Stripe)

1. Check circuit breaker status: `curl /health/circuit-breaker`
2. Wait for automatic reset (60s timeout)
3. If persistent, check Stripe API status: https://status.stripe.com
4. Manual intervention: restart API pods to reset circuit breaker

---

## 🎯 SLOs (Service Level Objectives)

| Metric | SLO | Monitoring |
|--------|-----|------------|
| API P95 latency | < 2s | Grafana dashboard |
| Ingest P99 latency | < 200ms | Grafana dashboard |
| Availability | > 99.9% | Uptime monitoring |
| Error rate | < 0.1% | Error tracking (Sentry) |

---

## 📚 References

- [Terraform AWS Modules](https://registry.terraform.io/namespaces/terraform-aws-modules)
- [Kubernetes Best Practices](https://kubernetes.io/docs/concepts/configuration/overview/)
- [OpenTelemetry Docs](https://opentelemetry.io/docs/)
- [Fastify Documentation](https://fastify.dev/)

---

**For support**: Contact DevOps team or open an incident in PagerDuty.
