# Obsidian MCP — Setup e Uso

**Status**: Configurado mas não conectado | **Data**: 2026-04-07

## Configuração Atual

### MCP Server Registrado
```powershell
PS> docker mcp server list
fetch, git, google-flights, memory, obsidian, youtube_transcript
```

✅ Servidor `obsidian` está registrado no Docker MCP.

### Ferramentas Disponíveis (quando gateway ativo)
- `obsidian_append_content` — Adicionar ao arquivo
- `obsidian_batch_get_file_contents` — Ler múltiplos arquivos
- `obsidian_complex_search` — Busca JsonLogic
- `obsidian_delete_file` — Deletar arquivo
- `obsidian_get_file_contents` — Ler arquivo
- `obsidian_get_periodic_note` — Nota periódica
- `obsidian_get_recent_changes` — Mudanças recentes
- `obsidian_list_files` — Listar arquivos
- `obsidian_patch_content` — Atualizar conteúdo
- `obsidian_search` — Busca simples

## Como Ativar o MCP Gateway

### 1. Iniciar Gateway Docker MCP
```powershell
docker mcp gateway run
```

**Nota**: Este comando deve ficar rodando em background. O gateway expõe os servidores MCP via stdio para o VS Code.

### 2. Recarregar VS Code
- Pressionar `Ctrl+Shift+P`
- Executar: `Developer: Reload Window`

### 3. Verificar Conexão
Após reload, as ferramentas MCP devem estar disponíveis no Copilot:
```
tool_search_tool_regex pattern="obsidian"
```

Deve retornar ferramentas como `mcp_mcp_docker_obsidian_get_file_contents`, etc.

## Configuração do Vault

**Local do Obsidian MCP config** (inferido):
- Windows: `%LOCALAPPDATA%` ou `%ProgramData%` (ver `mcp.json`)
- Vault path: Configurado no Docker MCP server `obsidian`

### Ver Configuração do Vault
```powershell
docker mcp server inspect obsidian
```

Procurar por:
- `vaultPath` — Caminho do vault Obsidian
- `env` — Variáveis de ambiente

## Uso no Agente analytics-saas-builder

### Passo Zero Obrigatório (quando MCP ativo)

```typescript
// 1. Carregar MOC
mcp_mcp_docker_obsidian_get_file_contents({
  filepath: "MOC-analytics-saas.md"
})

// 2. Reconstruir contexto
// - Ler últimos commits
// - Ler bugs conhecidos
// - Ler decisões técnicas

// 3. Executar tarefa

// 4. Registrar resultados
mcp_mcp_docker_obsidian_append_content({
  filepath: "notes/sessao-2026-04-07.md",
  content: "## Sessão\n\n- Implementado X\n- Decisão Y\n..."
})
```

## Estrutura do Vault analytics-saas

Criada localmente em `.obsidian/` até MCP estar ativo:

```
.obsidian/
├── MOC-analytics-saas.md              — Map of Content principal
└── notes/
    ├── bug-*.md                       — Bugs encontrados
    ├── decision-*.md                  — Decisões técnicas
    ├── commit-*.md                    — Commits documentados
    ├── divergence-*.md                — Divergências spec vs impl
    ├── arch-*.md                      — Arquitetura de componentes
    ├── stack-*.md                     — Conhecimento de stack
    └── todo-*.md                      — Pendências
```

## Migração para Obsidian Real

Quando gateway estiver ativo:

1. **Copiar notas locais** (`.obsidian/`) para vault Obsidian real
2. **Validar links** — Todos os `[[wikilinks]]` devem resolver
3. **Atualizar MOC** — Reindexar com novos arquivos
4. **Testar ferramentas** — Criar nota de teste via MCP

## Troubleshooting

### Gateway não inicia
```powershell
# Ver logs
docker mcp gateway run --verbose

# Verificar portas em uso
netstat -ano | findstr :PORTA
```

### Ferramentas não aparecem no VS Code
1. Garantir que `mcp.json` está em `%APPDATA%\Code\User\mcp.json`
2. Recarregar janela do VS Code
3. Verificar logs do Copilot Chat

### Vault não encontrado
```powershell
# Inspecionar config
docker mcp server inspect obsidian | Select-String "vault"

# Reconfigurar vault path se necessário
docker mcp server configure obsidian
```

## Status Atual

- [x] MCP Docker instalado
- [x] Servidor `obsidian` registrado
- [ ] Gateway MCP rodando
- [ ] VS Code conectado ao gateway
- [x] Estrutura de notas locais criada (`.obsidian/`)
- [ ] Notas migradas para vault Obsidian real

## Próximos Passos

1. Iniciar `docker mcp gateway run` em terminal separado
2. Recarregar VS Code
3. Testar criação de nota via `mcp_mcp_docker_obsidian_append_content`
4. Migrar `.obsidian/` para vault Obsidian configurado
5. Validar protocolo de memória funcionando end-to-end

## Links

- [[MOC-analytics-saas]]
- `.github/agents/analytics-saas-builder.agent.md` — Agente com protocolo Obsidian
