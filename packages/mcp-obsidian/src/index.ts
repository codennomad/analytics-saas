#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { readFile, writeFile, readdir, stat } from 'fs/promises';
import { join, relative } from 'path';
import { z } from 'zod';

// Vault path - pode ser configurado via env var
const VAULT_PATH = process.env.OBSIDIAN_VAULT_PATH || join(process.cwd(), '.obsidian');

// Schemas para validação
const GetFileSchema = z.object({
  filepath: z.string().describe('Path to the file relative to vault root'),
});

const AppendContentSchema = z.object({
  filepath: z.string().describe('Path to the file relative to vault root'),
  content: z.string().describe('Content to append to the file'),
});

const PatchContentSchema = z.object({
  filepath: z.string().describe('Path to the file relative to vault root'),
  oldContent: z.string().describe('Content to replace'),
  newContent: z.string().describe('New content to replace with'),
});

const SearchSchema = z.object({
  query: z.string().describe('Search query (case-insensitive substring match)'),
  includeContent: z.boolean().optional().describe('Include file contents in results'),
});

// Definição das ferramentas
const TOOLS: Tool[] = [
  {
    name: 'obsidian_get_file_contents',
    description: 'Read the contents of a file from the Obsidian vault',
    inputSchema: {
      type: 'object',
      properties: {
        filepath: {
          type: 'string',
          description: 'Path to the file relative to vault root (e.g., "MOC-analytics-saas.md")',
        },
      },
      required: ['filepath'],
    },
  },
  {
    name: 'obsidian_append_content',
    description: 'Append content to a file in the Obsidian vault (creates file if it does not exist)',
    inputSchema: {
      type: 'object',
      properties: {
        filepath: {
          type: 'string',
          description: 'Path to the file relative to vault root',
        },
        content: {
          type: 'string',
          description: 'Content to append to the file',
        },
      },
      required: ['filepath', 'content'],
    },
  },
  {
    name: 'obsidian_patch_content',
    description: 'Replace content in a file (find and replace)',
    inputSchema: {
      type: 'object',
      properties: {
        filepath: {
          type: 'string',
          description: 'Path to the file relative to vault root',
        },
        oldContent: {
          type: 'string',
          description: 'Content to find and replace',
        },
        newContent: {
          type: 'string',
          description: 'New content to replace with',
        },
      },
      required: ['filepath', 'oldContent', 'newContent'],
    },
  },
  {
    name: 'obsidian_search',
    description: 'Search for files containing a query string',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query (case-insensitive)',
        },
        includeContent: {
          type: 'boolean',
          description: 'Include file contents in results (default: false)',
        },
      },
      required: ['query'],
    },
  },
];

// Helper: buscar arquivos recursivamente
async function searchFiles(dir: string, query: string, includeContent = false): Promise<any[]> {
  const results: any[] = [];
  const entries = await readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    
    if (entry.isDirectory()) {
      // Recursivo
      const subResults = await searchFiles(fullPath, query, includeContent);
      results.push(...subResults);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      const content = await readFile(fullPath, 'utf-8');
      const queryLower = query.toLowerCase();
      
      if (content.toLowerCase().includes(queryLower) || entry.name.toLowerCase().includes(queryLower)) {
        const relativePath = relative(VAULT_PATH, fullPath).replace(/\\/g, '/');
        results.push({
          path: relativePath,
          name: entry.name,
          ...(includeContent ? { content } : {}),
        });
      }
    }
  }

  return results;
}

// Criar servidor MCP
const server = new Server(
  {
    name: 'analytics-saas-obsidian',
    version: '0.1.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Handler: listar ferramentas
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools: TOOLS };
});

// Handler: executar ferramentas
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'obsidian_get_file_contents': {
        const { filepath } = GetFileSchema.parse(args);
        const fullPath = join(VAULT_PATH, filepath);
        const content = await readFile(fullPath, 'utf-8');
        
        return {
          content: [
            {
              type: 'text',
              text: content,
            },
          ],
        };
      }

      case 'obsidian_append_content': {
        const { filepath, content } = AppendContentSchema.parse(args);
        const fullPath = join(VAULT_PATH, filepath);
        
        // Ler conteúdo existente ou criar vazio
        let existing = '';
        try {
          existing = await readFile(fullPath, 'utf-8');
        } catch {
          // Arquivo não existe, será criado
        }
        
        await writeFile(fullPath, existing + content, 'utf-8');
        
        return {
          content: [
            {
              type: 'text',
              text: `Content appended to ${filepath}`,
            },
          ],
        };
      }

      case 'obsidian_patch_content': {
        const { filepath, oldContent, newContent } = PatchContentSchema.parse(args);
        const fullPath = join(VAULT_PATH, filepath);
        
        const content = await readFile(fullPath, 'utf-8');
        
        if (!content.includes(oldContent)) {
          throw new Error(`Content not found in ${filepath}`);
        }
        
        const updated = content.replace(oldContent, newContent);
        await writeFile(fullPath, updated, 'utf-8');
        
        return {
          content: [
            {
              type: 'text',
              text: `Content updated in ${filepath}`,
            },
          ],
        };
      }

      case 'obsidian_search': {
        const { query, includeContent = false } = SearchSchema.parse(args);
        const results = await searchFiles(VAULT_PATH, query, includeContent);
        
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(results, null, 2),
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      content: [
        {
          type: 'text',
          text: `Error: ${message}`,
        },
      ],
      isError: true,
    };
  }
});

// Iniciar servidor stdio
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  
  console.error(`Analytics SaaS Obsidian MCP Server running`);
  console.error(`Vault path: ${VAULT_PATH}`);
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
