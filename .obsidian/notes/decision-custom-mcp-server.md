# Decisão: MCP Server Customizado em vez de Docker MCP

**Status**: [DECISÃO TÉCNICA] | **Data**: 2026-04-07 | **Commit**: `bd4d555`

## Contexto

Tentamos integrar o Docker MCP + Obsidian com VS Code Copilot, mas enfrentamos problemas:
- Docker MCP usa `docker mcp gateway run` que gera um servidor stdio
- VS Code Copilot está configurado para iniciar um servidor stdio como child process
- Quando iniciamos o gateway manualmente, o VS Code não consegue se comunicar (stdio requer controle do processo)
- Quando o VS Code tenta iniciar via config, o gateway não inicia corretamente

## Decisão

Criar um **MCP server customizado** em TypeScript dentro do monorepo (`packages/mcp-obsidian`).

### Implementação

```typescript
@analytics/mcp-obsidian
├── src/index.ts          — Servidor MCP com stdio transport
├── package.json          — @modelcontextprotocol/sdk v1.29.0
└── tsconfig.json         — NodeNext (para ESM + require)
```

**Ferramentas implementadas:**
- `obsidian_get_file_contents` — Ler arquivo do vault
- `obsidian_append_content` — Adicionar conteúdo (cria se não existe)
- `obsidian_patch_content` — Find & replace
- `obsidian_search` — Buscar por conteúdo/nome

**Configuração** (`%APPDATA%\Code\User\mcp.json`):
```json
{
  "servers": {
    "analytics-saas-obsidian": {
      "command": "node",
      "args": ["C:\\TI\\analytics-saas\\packages\\mcp-obsidian\\dist\\index.js"],
      "env": {
        "OBSIDIAN_VAULT_PATH": "C:\\TI\\analytics-saas\\.obsidian"
      }
    }
  }
}
```

## Raciocínio

1. **Controle total**: Implementação própria permite debug e customização
2. **Integração nativa**: Servidor stdio que VS Code entende nativamente
3. **Sem dependências externas**: Não depende do Docker MCP gateway
4. **Simplicidade**: Filesystem local direto, sem API HTTP do Obsidian
5. **Monorepo**: Código versionado junto com o projeto

## Impacto

### Positivo
- ✅ Integração direta com VS Code Copilot
- ✅ Código TypeScript type-safe
- ✅ Sem containers Docker rodando
- ✅ Vault local (`.obsidian/`) versionado no Git

### Trade-offs
- ⚠️ Não conecta com Obsidian app (vault é pasta separada)
- ⚠️ Sem recursos avançados (graph view, backlinks automáticos)
- ⚠️ Precisaríamos migrar para Obsidian app se quisermos UI visual

## Alternativas Consideradas

1. **Docker MCP Gateway** — Descartado (problema de integração stdio)
2. **Obsidian Local REST API** — Requer plugin + Obsidian app rodando
3. **Filesystem direto sem MCP** — Descartado (perde protocolo padrão)
4. **MCP Server customizado** — ✅ **ESCOLHIDA**

## Validação

```powershell
# Testar servidor manualmente
$env:OBSIDIAN_VAULT_PATH = "C:\TI\analytics-saas\.obsidian"
node packages\mcp-obsidian\dist\index.js
# Output: "Analytics SaaS Obsidian MCP Server running"
```

Após reload do VS Code, ferramentas `obsidian_*` devem aparecer em `tool_search_tool_regex`.

## Links

- [[MOC-analytics-saas]] — Map of Content principal
- [[commit-bd4d555-custom-mcp-server]] — Commit com implementação
- Spec MCP: https://modelcontextprotocol.io/
- Obsidian vault: `.obsidian/` (local, versionado)

## Arquivos Afetados

```
packages/mcp-obsidian/
├── src/index.ts             — 250 linhas, implementação do servidor
├── package.json             — @modelcontextprotocol/sdk
├── tsconfig.json
├── README.md                — Documentação completa
└── dist/index.js            — Compilado

%APPDATA%\Code\User\mcp.json — Configuração do VS Code
```

## Próximos Passos

1. Reload do VS Code para carregar servidor MCP
2. Testar `tool_search_tool_regex pattern="obsidian"`
3. Executar Passo Zero via MCP: `obsidian_get_file_contents({ filepath: "MOC-analytics-saas.md" })`
4. Validar protocolo completo de conhecimento
