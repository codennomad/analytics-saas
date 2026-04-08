# Performance Tests — k6

Testes de carga, SLO e stress conforme **Part 4** de `suite_cases_test.md`.

---

## Pré-requisitos

### 1. Instalar k6

**Windows (PowerShell como Administrador)**:
```powershell
choco install k6 -y
```

**Windows (sem Chocolatey)** — Download direto:
```powershell
# Baixar última versão
Invoke-WebRequest -Uri "https://github.com/grafana/k6/releases/download/v0.48.0/k6-v0.48.0-windows-amd64.zip" -OutFile "k6.zip"

# Extrair
Expand-Archive -Path "k6.zip" -DestinationPath "$env:USERPROFILE\k6"

# Adicionar ao PATH (sessão atual)
$env:PATH += ";$env:USERPROFILE\k6"

# Validar
k6 version
```

**macOS**:
```bash
brew install k6
```

**Linux**:
```bash
sudo gpg -k
sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" | sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update
sudo apt-get install k6
```

### 2. Preparar Ambiente

**Serviços necessários**:
- `apps/api` rodando em `http://localhost:3001`
- `apps/ingest` rodando em `http://localhost:4000`
- PostgreSQL, Redis, ClickHouse (via Testcontainers ou Docker Compose)

**Dados de teste** (opcional para testes realistas):
```bash
# Seed com dados históricos
pnpm --filter @analytics/db seed:performance
```

---

## Testes Disponíveis

### 1. `ingest-load.js` — Carga Sustentada + Spike

**Objetivo**: Validar capacidade de ingestão sob carga.

**Cenários**:
- 1000 RPS sustentado por 5 minutos
- Spike de 5000 RPS por 2 minutos

**SLOs**:
- P50 < 20ms
- P95 < 100ms
- P99 < 200ms
- Taxa de erro < 0.1%

**Executar**:
```powershell
# Com API key de teste
$env:INGEST_URL = "http://localhost:4000"
$env:API_KEY = "ak_test_performance_key"

k6 run tests/performance/ingest-load.js
```

**Duração**: ~12 minutos (5min sustentado + 6min spike + 1min cool-down)

---

### 2. `dashboard-queries.js` — SLO de Queries Analíticas

**Objetivo**: Validar latência de queries do dashboard sob concorrência.

**Cenários**:
- 50 VUs (virtual users) concorrentes por 3 minutos
- Mix de queries: timeseries, top pages, funnel

**SLOs**:
- Timeseries: P95 < 2s, P99 < 5s
- Top Pages: P95 < 1s, P99 < 2s
- Funnel: P95 < 3s, P99 < 8s

**Executar**:
```powershell
# Com autenticação
$env:API_URL = "http://localhost:3001"
$env:AUTH_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
$env:PROJECT_ID = "proj_test123"

k6 run tests/performance/dashboard-queries.js
```

**Duração**: 3 minutos

---

### 3. `stress-database.js` — Stress Test com Recuperação

**Objetivo**: Validar resiliência do sistema sob pressão extrema.

**Cenários**:
- Rampa: 100 → 500 → 1000 VUs
- Mix: 70% writes (ingest), 30% reads (analytics)
- Fase de recuperação (0 VUs)

**SLOs**:
- Recovery: P95 < 500ms
- Durante stress: P99 < 5s
- Taxa de erro < 5%

**Executar**:
```powershell
$env:INGEST_URL = "http://localhost:4000"
$env:API_URL = "http://localhost:3001"
$env:API_KEY = "ak_test_performance_key"
$env:AUTH_TOKEN = "..."
$env:PROJECT_ID = "proj_test123"

k6 run tests/performance/stress-database.js
```

**Duração**: ~12 minutos (2min + 5min + 2min + 3min)

**⚠️ ATENÇÃO**: Este teste gera pressão extrema. Monitorar:
- PostgreSQL: `SELECT count(*) FROM pg_stat_activity;`
- ClickHouse: Query log e slow queries
- Redis: Memory usage (`INFO memory`)

---

## Análise de Resultados

### Métricas Chave

**Latência**:
```
http_req_duration..............: avg=45ms  p(95)=120ms  p(99)=250ms
```
✅ OK se `p(95) < 100ms` (ingest) ou `p(95) < 2000ms` (dashboard)

**Taxa de Erro**:
```
errors.........................: 0.05%  (50/100000)
```
✅ OK se `< 0.1%` (ingest) ou `< 5%` (stress)

**Throughput**:
```
http_reqs......................: 100000 /s
```

### Thresholds

k6 mostra automaticamente se thresholds foram atingidos:
```
✓ http_req_duration{name:timeseries}...: avg=1.2s p(95)=1.8s p(99)=4.2s
✗ errors...............................: 1.2% > 0.1%
```

❌ = SLO não atingido → investigar logs, queries lentas, gargalos.

---

## CI/CD Integration

**GitHub Actions** (`.github/workflows/performance.yml`):
```yaml
name: Performance Tests
on:
  schedule:
    - cron: '0 2 * * 1' # Segunda-feira 2AM
  workflow_dispatch:

jobs:
  k6:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: grafana/setup-k6-action@v1
      
      - name: Start services
        run: docker-compose up -d
      
      - name: Run ingest load test
        run: |
          export INGEST_URL=http://localhost:4000
          export API_KEY=${{ secrets.PERF_TEST_API_KEY }}
          k6 run tests/performance/ingest-load.js
      
      - name: Upload results
        uses: actions/upload-artifact@v3
        with:
          name: k6-results
          path: summary.json
```

---

## Troubleshooting

### k6: command not found

**Windows**: Recarregar terminal ou adicionar ao PATH permanentemente:
```powershell
[Environment]::SetEnvironmentVariable("Path", $env:Path + ";C:\ProgramData\chocolatey\lib\k6\tools", "User")
```

### Connection refused

Validar que serviços estão rodando:
```powershell
curl http://localhost:4000/health  # Ingest
curl http://localhost:3001/api/health  # API
```

### Thresholds não atingidos

1. **Banco lento**: Verificar índices no PostgreSQL/ClickHouse
2. **CPU alta**: Reduzir VUs ou rate
3. **Redis memory**: Aumentar `maxmemory` ou usar eviction policy
4. **Network**: Testar localmente antes de CI

### Rate limiting ativado

Se você vê muitos `429` (Too Many Requests):
```javascript
// Ajustar rate no teste
rate: 500, // em vez de 1000
```

Ou desabilitar rate limiting em ambiente de teste.

---

## Próximos Passos

- [ ] Implementar seeds de dados realistas (`pnpm seed:performance`)
- [ ] Adicionar workflow de CI/CD
- [ ] Configurar Grafana dashboards para visualizar métricas k6
- [ ] Implementar testes de regressão de performance (comparar com baseline)

---

## Referências

- [k6 Documentation](https://k6.io/docs/)
- [k6 Thresholds](https://k6.io/docs/using-k6/thresholds/)
- [k6 Scenarios](https://k6.io/docs/using-k6/scenarios/)
- [suite_cases_test.md](../suite_cases_test.md#parte-4-testes-de-performance-k6)
