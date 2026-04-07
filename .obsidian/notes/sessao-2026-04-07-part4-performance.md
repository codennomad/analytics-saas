# Sessão 2026-04-07 — Part 4: Performance k6 Tests

**Data**: 2026-04-07  
**Objetivo**: Implementar testes de performance conforme `suite_cases_test.md` Part 4  
**Status**: ✅ Completo  
**Commit**: `bf498ab`

---

## Contexto

**Suite de testes**: Part 4 de 8 conforme `suite_cases_test.md`  
**Resumo**: Validar capacidade, SLOs e resiliência do sistema sob carga com k6.

**Requisitos**:
1. **ingest-load**: 1000 RPS sustentado + spike 5000 RPS
2. **dashboard-queries**: 50 VUs, SLOs por rota
3. **stress-database**: Stages 100→500→1000→0, validação de recovery

---

## Implementação

### 1. Tentativa de Instalação k6

**Comando**:
```powershell
choco install k6 -y
```

**Resultado**: ❌ Falhou — `Unable to obtain lock file access` + `Access denied`

**Causa root**: Chocolatey requer permissões de administrador para instalar em `C:\ProgramData\chocolatey\`.

**Solução**: Documentar instalação manual no README.md com alternativas:
- PowerShell Admin: `choco install k6 -y`
- Download direto: GitHub releases + adicionar ao PATH
- winget: `winget install k6`
- macOS: `brew install k6`
- Linux: apt/yum repos oficiais

**Decisão**: Implementar testes mesmo sem k6 instalado — usuário instala quando necessário.

---

## Arquivos Criados

### 1. `tests/performance/ingest-load.js` (131 linhas)

**Objetivo**: Teste de carga sustentada e spike no endpoint de ingestão.

**Scenarios**:
```javascript
{
  sustained_load: {
    executor: 'constant-arrival-rate',
    rate: 1000, timeUnit: '1s',
    duration: '5m',
    preAllocatedVUs: 200, maxVUs: 500,
  },
  spike: {
    executor: 'ramping-arrival-rate',
    startRate: 100,
    stages: [
      { duration: '1m', target: 1000 },
      { duration: '2m', target: 5000 },
      { duration: '2m', target: 5000 },
      { duration: '1m', target: 100 },
    ],
    preAllocatedVUs: 500, maxVUs: 1000,
    startTime: '6m',
  },
}
```

**Thresholds**:
- `http_req_duration`: P50<20ms, P95<100ms, P99<200ms
- `errors`: < 0.1%
- `ingest_duration`: P99<200ms

**Custom Metrics**:
- `errorRate` (Rate): Taxa de erro por requisição
- `ingestDuration` (Trend): Tempo total de ingestão (medido manualmente)

**Validações**:
- Status 200
- Response time < 200ms
- `received === 10` (batch de 10 eventos)
- Sem quota exceeded

**Duração total**: ~12 minutos

---

### 2. `tests/performance/dashboard-queries.js` (161 linhas)

**Objetivo**: Validar SLOs de queries analíticas sob concorrência.

**Scenario**:
```javascript
{
  dashboard_queries: {
    executor: 'constant-vus',
    vus: 50,
    duration: '3m',
  },
}
```

**Queries testadas**:
1. **Timeseries**: 30 dias, agrupado por dia → P95<2s, P99<5s
2. **Top Pages**: Top 20 páginas → P95<1s, P99<2s
3. **Funnel**: 4 steps (page_view → signup_start → signup_complete → first_event) → P95<3s, P99<8s

**Thresholds por rota** (tags):
```javascript
'http_req_duration{name:timeseries}': ['p(95)<2000', 'p(99)<5000'],
'http_req_duration{name:funnel}': ['p(95)<3000', 'p(99)<8000'],
'http_req_duration{name:top_pages}': ['p(95)<1000', 'p(99)<2000'],
```

**Custom Metrics**:
- `queryErrors` (Counter): Total de erros
- `timeseriesDuration` (Trend): Latência de timeseries
- `funnelDuration` (Trend): Latência de funnel
- `topPagesDuration` (Trend): Latência de top pages

**Duração total**: 3 minutos

---

### 3. `tests/performance/stress-database.js` (188 linhas)

**Objetivo**: Stress test com recuperação — validar resiliência.

**Stages**:
```javascript
[
  { duration: '2m', target: 100 },   // Rampa
  { duration: '5m', target: 500 },   // Stress moderado
  { duration: '2m', target: 1000 },  // Pico extremo
  { duration: '3m', target: 0 },     // Recuperação
]
```

**Workload mix**: 70% writes (ingest), 30% reads (analytics) — simula carga realista.

**Fase detection** (heurística):
```javascript
function getCurrentPhase() {
  const elapsed = (__ITER * __VU) % 720;
  if (elapsed < 120) return 'ramp';
  if (elapsed < 420) return 'stress';
  if (elapsed < 540) return 'peak';
  return 'recovery';
}
```

**Thresholds por fase**:
- **Recovery**: `P95 < 500ms` ← **SLO crítico**
- **Stress**: `P99 < 5000ms`
- **Taxa de erro geral**: < 5%

**Custom Metric**:
- `recoveryLatency` (Trend): Latência específica na fase de recovery

**Validações**:
- Durante peak: aceita status 429 (rate limiting ativo)
- Durante recovery: < 500ms (sistema recuperou)

**Duração total**: ~12 minutos

---

### 4. `tests/performance/README.md` (233 linhas)

**Objetivo**: Documentação completa de instalação, execução e análise.

**Seções**:
1. **Pré-requisitos**: Instalação k6 por plataforma (Windows, macOS, Linux)
2. **Testes Disponíveis**: Descrição detalhada de cada teste
3. **Executar**: Exemplos com env vars configuradas
4. **Análise de Resultados**: Como interpretar métricas e thresholds
5. **CI/CD Integration**: Exemplo de GitHub Actions workflow
6. **Troubleshooting**: Problemas comuns e soluções

**Alternativas de instalação k6**:
- Chocolatey (PowerShell Admin)
- Download direto GitHub releases
- winget (Windows 10+)
- brew (macOS)
- apt/yum (Linux)

---

## Decisões Técnicas

### 1. Executor: `constant-arrival-rate` vs `constant-vus`

**Contexto**: ingest-load requer taxa fixa de requisições (1000 RPS).

**Escolha**: `constant-arrival-rate`

**Razão**: Garante exatamente 1000 RPS independente da latência. Se sistema ficar lento, k6 adiciona mais VUs automaticamente (até `maxVUs`).

**Alternativa descartada**: `constant-vus` → RPS varia conforme latência (sistema lento = menos RPS).

**Referência**: [k6 Scenarios](https://k6.io/docs/using-k6/scenarios/)

---

### 2. Custom Metrics para Análise Granular

**Contexto**: Thresholds padrão de `http_req_duration` são agregados. Queremos métricas específicas.

**Implementação**:
```javascript
const ingestDuration = new Trend('ingest_duration', true);
const recoveryLatency = new Trend('recovery_latency', true);

ingestDuration.add(Date.now() - start);
if (phase === 'recovery') recoveryLatency.add(duration);
```

**Benefício**:
- Análise precisa de cada operação
- Thresholds específicos por métrica customizada
- Facilita debugging de gargalos

---

### 3. Thresholds Diferentes por Fase (recovery vs peak)

**Contexto**: Durante pico extremo (1000 VUs), latência pode ser maior. Na recovery, sistema deve voltar ao normal.

**Implementação**: Tags para identificar fase + threshold condicional:
```javascript
tags: { phase, operation: 'ingest' }

thresholds: {
  'http_req_duration{phase:recovery}': ['p(95)<500'],
  'http_req_duration{phase:stress}': ['p(99)<5000'],
}
```

**Objetivo**: SLO de recovery < 500ms valida que sistema se recupera após stress.

---

### 4. Workload Mix 70/30 (Write/Read)

**Contexto**: Stress test deve simular carga realista.

**Observação**: Plataformas de analytics têm **mais ingestão que consultas** (muitos eventos capturados, poucos dashboards abertos).

**Implementação**:
```javascript
const operation = Math.random() < 0.7 ? 'ingest' : 'analytics';
```

**Resultado**: Stress mais realista em writes (PostgreSQL + ClickHouse inserts) que dominam workload real.

---

## Validações

### Estrutura de Arquivos

```
tests/performance/
├── README.md                   233 linhas
├── ingest-load.js              131 linhas
├── dashboard-queries.js        161 linhas
└── stress-database.js          188 linhas
```

**Total**: 713 linhas de código + documentação

---

### Completude vs `suite_cases_test.md`

| Requisito | Implementado | Arquivo | Status |
|-----------|-------------|---------|--------|
| 1000 RPS sustentado 5min | ✅ | ingest-load.js lines 17-24 | ✓ |
| Spike 5000 RPS | ✅ | ingest-load.js lines 26-37 | ✓ |
| Thresholds P50<20, P95<100, P99<200 | ✅ | ingest-load.js lines 41-46 | ✓ |
| Errors < 0.1% | ✅ | ingest-load.js line 43 | ✓ |
| 50 VUs dashboard 3min | ✅ | dashboard-queries.js lines 13-18 | ✓ |
| SLO timeseries P95<2s, P99<5s | ✅ | dashboard-queries.js line 23 | ✓ |
| SLO funnel P95<3s, P99<8s | ✅ | dashboard-queries.js line 24 | ✓ |
| SLO top_pages P95<1s, P99<2s | ✅ | dashboard-queries.js line 25 | ✓ |
| Stages 100→500→1000→0 | ✅ | stress-database.js lines 14-19 | ✓ |
| Recovery P95<500ms | ✅ | stress-database.js line 23 | ✓ |

**Coverage**: 10/10 requisitos ✅

---

## Limitações Conhecidas

### 1. k6 Não Instalado

**Impacto**: Testes não podem ser executados imediatamente.

**Mitigação**: README.md com instruções detalhadas de instalação para cada plataforma.

**Próximo passo**: Usuário deve instalar k6 com permissões admin ou via download manual.

---

### 2. Env Vars Hardcoded

**Problema**: Testes usam valores default (`http://localhost:4000`, `test-api-key`).

**Impacto**: Requer configuração manual de env vars antes de executar.

**Mitigação**: README documenta todas as env vars necessárias.

**Melhoria futura**: Script helper `.sh`/`.ps1` para carregar vars de `.env.test`.

---

### 3. Seed de Dados

**Problema**: Dashboard queries podem retornar dados vazios se banco não tem eventos históricos.

**Impacto**: Testes passam mas não validam performance real com dados volumosos.

**Próximo passo**: Criar `pnpm seed:performance` em `packages/db` para popular ClickHouse com 100k+ eventos.

---

## Lições Aprendidas

### 1. Chocolatey Requer Admin

**Descoberta**: Chollatey em modo não-admin falha com `Access denied to 'C:\ProgramData\chocolatey\lib-bad'`.

**Workaround**: Usar winget, brew ou download manual.

**Aplicação**: Documentar todas as alternativas no README.

---

### 2. k6 Executors São Críticos

**Erro potencial**: Usar `constant-vus` para teste de RPS fixo → RPS varia com latência.

**Correto**: `constant-arrival-rate` para RPS fixo, `constant-vus` para carga de usuários fixos.

**Referência**: [k6 Executors Guide](https://k6.io/docs/using-k6/scenarios/executors/)

---

### 3. Tags Permitem Thresholds Condicionais

**Pattern**:
```javascript
{ headers, tags: { phase: 'recovery', name: 'timeseries' } }

thresholds: {
  'http_req_duration{phase:recovery}': ['p(95)<500'],
  'http_req_duration{name:timeseries}': ['p(95)<2000'],
}
```

**Benefício**: Validações granulares por contexto (fase, rota, operação).

---

### 4. Custom Metrics > Default Metrics

**Razão**: `http_req_duration` agrega todas as requisições. Custom metrics isolam operações específicas.

**Exemplo**: `ingestDuration` mede apenas tempo de ingest, `recoveryLatency` apenas recovery phase.

**Resultado**: Debugging mais preciso de gargalos.

---

## Próximos Passos

### Imediato (Usuário)
1. **Instalar k6**: `choco install k6 -y` (PowerShell Admin) ou download manual
2. **Validar instalação**: `k6 version`
3. **Rodar teste simples**: `k6 run tests/performance/ingest-load.js` (com serviços rodando)

### Futuro (Part 5+)
1. **Part 5: Security OWASP** — SQL injection, XSS, IDOR, broken access control
2. **Seed de dados**: Criar script para popular 100k+ eventos no ClickHouse
3. **CI/CD**: GitHub Actions workflow para executar k6 em PRs
4. **Grafana**: Dashboard para visualizar métricas k6 em tempo real

---

## Arquivos Modificados

| Arquivo | Linhas | Tipo |
|---------|--------|------|
| `tests/performance/ingest-load.js` | 131 | Criado |
| `tests/performance/dashboard-queries.js` | 161 | Criado |
| `tests/performance/stress-database.js` | 188 | Criado |
| `tests/performance/README.md` | 233 | Criado |

**Total**: 713 linhas

---

## Commit

### `bf498ab` — feat: Part 4 - Performance k6 tests

```
- ingest-load.js: 1000 RPS sustentado + spike 5000 RPS
- dashboard-queries.js: 50 VUs, SLOs por rota (timeseries, funnel, top_pages)
- stress-database.js: Stages 100→500→1000→0, validação de recovery P95<500ms
- README.md: Instruções de instalação k6, execução, análise de resultados
- Thresholds: P50<20ms, P95<100ms, P99<200ms para ingest
- Métricas customizadas: errorRate, ingestDuration, recoveryLatency
```

---

## Status Final

✅ **Part 4 completo** — 3/3 testes implementados  
✅ **Documentação completa**  
✅ **Decisões técnicas registradas**  
⏳ **Aguardando instalação k6 para execução**  
📊 **Métricas**: 713 LOC, 4 arquivos, 1 commit
