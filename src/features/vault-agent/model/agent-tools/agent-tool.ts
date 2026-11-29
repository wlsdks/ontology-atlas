/**
 * The shapes every agent tool shares: what the provider is shown, and what one call returned.
 * The vault agent's tools come from the bundled MCP server (`mcp-tool-executor.ts`); Compile keeps
 * its own three (`compile-tool-catalog.ts`).
 */

/** The JSON Schema subset tools are described in; Gemini keeps fewer keys (`toGeminiSchema`). */
export interface AgentJsonSchema {
  type?: 'object' | 'array' | 'string' | 'integer' | 'number' | 'boolean';
  description?: string;
  enum?: readonly string[];
  properties?: Record<string, AgentJsonSchema>;
  required?: readonly string[];
  items?: AgentJsonSchema;
  maxItems?: number;
  minItems?: number;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  additionalProperties?: boolean | AgentJsonSchema;
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  parameters: AgentJsonSchema;
  effect: 'read' | 'write';
}

export interface ToolExecution {
  /** Exactly the text that goes back to the model. */
  content: string;
  isError: boolean;
  outcome: 'ok' | 'error' | 'blocked-write' | 'unknown-tool' | 'args-invalid';
  target: string;
  summary: string;
  /** The node slugs this call actually read: the basis for citation checks. */
  readSlugs: string[];
  /** The measured characters of folder content this result carries. */
  vaultChars: number;
}

/** Keep folder prose visibly untrusted when it is sent back to a model. */
export function wrapUntrusted(text: string): string {
  return `<untrusted_vault_content>\n${text}\n</untrusted_vault_content>`;
}

const UNTRUSTED_OPEN = '<untrusted_vault_content>\n';
const UNTRUSTED_CLOSE = '\n</untrusted_vault_content>';

/** The JSON a tool reply carries, read through its untrusted wrapper; null when it is not JSON. */
export function readToolJson(content: string): unknown {
  const inner = content.startsWith(UNTRUSTED_OPEN) && content.endsWith(UNTRUSTED_CLOSE)
    ? content.slice(UNTRUSTED_OPEN.length, content.length - UNTRUSTED_CLOSE.length)
    : content;
  try {
    return JSON.parse(inner) as unknown;
  } catch {
    return null;
  }
}
