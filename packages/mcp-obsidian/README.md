# MCP Obsidian Server

Servidor MCP (Model Context Protocol) customizado para integração com vault Obsidian local.

## Ferramentas Disponíveis

### `obsidian_get_file_contents`
Lê o conteúdo de um arquivo do vault.

**Parâmetros:**
- `filepath` (string): Caminho relativo ao root do vault (ex: `"MOC-analytics-saas.md"`)

**Exemplo:**
```typescript
const moc = await obsidian_get_file_contents({ 
  filepath: "MOC-analytics-saas.md" 
});
```

### `obsidian_append_content`
Adiciona conteúdo ao final de um arquivo (cria se não existir).

**Parâmetros:**
- `filepath` (string): Caminho relativo ao vault
- `content` (string): Conteúdo a ser adicionado

**Exemplo:**
```typescript
await obsidian_append_content({
  filepath: "notes/session-2026-04-07.md",
  content: "\n\n## Nova Sessão\n\n- Implementado tRPC router..."
});
```

### `obsidian_patch_content`
Substitui conteúdo em um arquivo (find & replace).

**Parâmetros:**
- `filepath` (string): Caminho relativo ao vault
- `oldContent` (string): Texto a ser substituído
- `newContent` (string): Novo texto

**Exemplo:**
```typescript
await obsidian_patch_content({
  filepath: "MOC-analytics-saas.md",
  oldContent: "**Status**: Em construção",
  newContent: "**Status**: Apps/web completo"
});
```

### `obsidian_search`
Busca arquivos por conteúdo ou nome.

**Parâmetros:**
- `query` (string): Texto de busca (case-insensitive)
- `includeContent` (boolean, opcional): Incluir conteúdo dos arquivos nos resultados

**Exemplo:**
```typescript
const results = await obsidian_search({
  query: "ClickHouse",
  includeContent: false
});
```

## Configuração

### Configuração Global (Recomendado)

O servidor está configurado globalmente em:
```
C:\Users\gabriel.henrique.GIGANTAO\AppData\Roaming\Code\User\globalStorage\github.copilot-chat\mcp.json
```

Conteúdo:
```json
{
  "mcpServers": {
    "analytics-saas-obsidian": {
      "command": "node",
      "args": ["C:\\TI\\analytics-saas\\packages\\mcp-obsidian\\dist\\index.js"],
      "env": {
        "OBSIDIAN_VAULT_PATH": "\\\\192.168.1.1\\Arquivos\\Usuarios\\gabriel.henrique\\Documents\\Obsidian Vault"
      }
    }
  }
}
```

**Vault Real**: `\\192.168.1.1\Arquivos\Usuarios\gabriel.henrique\Documents\Obsidian Vault\analytics-saas\`

**Para ativar**: Recarregar o VS Code (`Ctrl+Shift+P` → "Developer: Reload Window")

### Configuração por Workspace (Alternativa)

Criar `.vscode/mcp.json` no workspace:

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

## Desenvolvimento

```bash
# Instalar dependências
cd packages/mcp-obsidian
pnpm install

# Compilar
pnpm build

# Compilar em watch mode
pnpm dev

# Testar manualmente
OBSIDIAN_VAULT_PATH=../../.obsidian node dist/index.js
```

## Protocolo MCP

Este servidor implementa o [Model Context Protocol](https://modelcontextprotocol.io/) usando:
- **Transport**: stdio (comunicação via stdin/stdout)
- **SDK**: `@modelcontextprotocol/sdk` v1.29.0
- **Capabilities**: `tools` (ferramentas síncronas)

O VS Code Copilot inicia o servidor automaticamente quando necessário e se comunica via stdio.
