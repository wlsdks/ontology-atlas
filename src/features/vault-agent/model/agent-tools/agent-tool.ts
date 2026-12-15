/**
 * The shapes every agent tool shares: what the provider is shown, and what one call returned.
 * Compile's local model calls its own three tools (`compile-tool-catalog.ts`); the panel's turn and
 * its tools run in the app (`src-tauri/src/llm/agent_turn/`).
 */

/** The JSON Schema subset tools are described in. */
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
