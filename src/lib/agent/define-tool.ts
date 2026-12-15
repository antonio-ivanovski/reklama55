import type { WebMCPOptions } from 'use-webmcp-tool'
import { z } from 'zod'

import { NAME_BUDGET, PARAM_DESCRIPTION_BUDGET, TOOL_DESCRIPTION_BUDGET, ToolError } from './format'

export type JsonSchemaObject = Record<string, unknown>

export interface ToolContext {
  signal: AbortSignal
}

/** Only hints set to `true` may be declared; omitted hints default to false. */
export interface AgentToolAnnotations {
  readOnlyHint?: true
  consequentialHint?: true
  untrustedContentHint?: true
}

export interface AgentToolDefinition<Input = unknown, Output = unknown> {
  readonly name: string
  readonly description: string
  readonly inputSchema?: JsonSchemaObject
  readonly outputSchema?: JsonSchemaObject
  readonly annotations?: AgentToolAnnotations
  /** Parses raw host arguments with the tool's Zod input schema; throws `ToolError` on failure. */
  readonly parseInput: (args: unknown) => Input
  /** Validates raw arguments, then runs the tool with typed input and the host's AbortSignal. */
  readonly execute: (args: unknown, context: ToolContext) => Promise<Output>
}

export interface JsonSchemaFromZodOptions {
  io?: 'input' | 'output'
}

const STRIPPED_SCHEMA_KEYS = new Set(['$schema', '$id'])
const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]*$/
const MAX_REPORTED_ISSUES = 5

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stripSchemaKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSchemaKeys)
  if (!isRecord(value)) return value
  const result: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (STRIPPED_SCHEMA_KEYS.has(key)) continue
    result[key] = stripSchemaKeys(entry)
  }
  return result
}

/**
 * Converts a Zod schema to a plain JSON Schema object, preserving `.describe()`
 * descriptions and removing `$schema` / `$id` metadata.
 */
export function jsonSchemaFromZod(
  schema: z.ZodType,
  options: JsonSchemaFromZodOptions = {},
): JsonSchemaObject {
  const generated = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    io: options.io ?? 'input',
    unrepresentable: 'throw',
  })
  const cleaned = stripSchemaKeys(generated)
  if (!isRecord(cleaned)) {
    throw new Error('Zod did not produce a JSON Schema object for this schema.')
  }
  return cleaned
}

function assertToolName(name: string): void {
  if (name.length === 0) {
    throw new Error('Tool name is required and must be snake_case (for example "search_ads").')
  }
  if (name.length > NAME_BUDGET) {
    throw new Error(
      `Tool name "${name}" is ${name.length} characters; the limit is ${NAME_BUDGET}.`,
    )
  }
  if (!TOOL_NAME_PATTERN.test(name)) {
    throw new Error(
      `Tool name "${name}" must start with a lowercase letter and contain only lowercase letters, digits, and underscores.`,
    )
  }
}

function assertToolDescription(name: string, description: string): void {
  if (description.trim().length === 0) {
    throw new Error(
      `Tool "${name}" needs a non-empty description stating what it does and when to use it.`,
    )
  }
  if (description.length > TOOL_DESCRIPTION_BUDGET) {
    throw new Error(
      `Tool "${name}" description is ${description.length} characters; the limit is ${TOOL_DESCRIPTION_BUDGET}.`,
    )
  }
}

function assertParameterBudgets(
  toolName: string,
  schema: JsonSchemaObject,
  path: readonly string[] = [],
): void {
  const properties = schema.properties
  if (isRecord(properties)) {
    for (const [paramName, rawParam] of Object.entries(properties)) {
      const paramPath = [...path, paramName]
      const label = paramPath.join('.')
      if (paramName.length > NAME_BUDGET) {
        throw new Error(
          `Tool "${toolName}" parameter "${label}" name is ${paramName.length} characters; the limit is ${NAME_BUDGET}.`,
        )
      }
      if (!isRecord(rawParam)) continue
      const description = rawParam.description
      if (typeof description === 'string' && description.length > PARAM_DESCRIPTION_BUDGET) {
        throw new Error(
          `Tool "${toolName}" parameter "${label}" description is ${description.length} characters; the limit is ${PARAM_DESCRIPTION_BUDGET}.`,
        )
      }
      assertParameterBudgets(toolName, rawParam, paramPath)
    }
  }

  for (const key of ['items', 'additionalProperties', 'not', 'contains'] as const) {
    const child = schema[key]
    if (isRecord(child)) assertParameterBudgets(toolName, child, path)
  }
  for (const key of ['allOf', 'anyOf', 'oneOf', 'prefixItems'] as const) {
    const children = schema[key]
    if (Array.isArray(children)) {
      for (const child of children) {
        if (isRecord(child)) assertParameterBudgets(toolName, child, path)
      }
    }
  }
  const defs = schema.$defs
  if (isRecord(defs)) {
    for (const child of Object.values(defs)) {
      if (isRecord(child)) assertParameterBudgets(toolName, child, path)
    }
  }
}

function normalizeAnnotations(
  toolName: string,
  annotations: AgentToolAnnotations | undefined,
): AgentToolAnnotations | undefined {
  if (annotations === undefined) return undefined

  const normalized: AgentToolAnnotations = {}
  for (const [key, value] of Object.entries(annotations)) {
    if (value === undefined) continue
    if (value !== true) {
      throw new Error(
        `Tool "${toolName}" annotation "${key}" must be true when present; annotations are strictly opt-in and false values are never allowed.`,
      )
    }
    if (key === 'readOnlyHint') normalized.readOnlyHint = true
    else if (key === 'consequentialHint') normalized.consequentialHint = true
    else if (key === 'untrustedContentHint') normalized.untrustedContentHint = true
    else {
      throw new Error(
        `Tool "${toolName}" has unknown annotation "${key}". Allowed: readOnlyHint, consequentialHint, untrustedContentHint.`,
      )
    }
  }

  if (normalized.readOnlyHint && normalized.consequentialHint) {
    throw new Error(
      `Tool "${toolName}" cannot set both readOnlyHint and consequentialHint; a pure query is never consequential.`,
    )
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined
}

interface BaseToolConfig {
  name: string
  description: string
  output?: z.ZodType
  annotations?: AgentToolAnnotations
}

export interface ToolConfigWithInput<Input extends z.ZodType, Output> extends BaseToolConfig {
  input: Input
  execute: (args: z.infer<Input>, context: ToolContext) => Output | Promise<Output>
}

export interface ToolConfigWithoutInput<Output> extends BaseToolConfig {
  input?: undefined
  execute: (args: Record<string, never>, context: ToolContext) => Output | Promise<Output>
}

interface RuntimeToolConfig {
  name: string
  description: string
  input?: z.ZodType
  output?: z.ZodType
  annotations?: AgentToolAnnotations
  execute: (args: never, context: ToolContext) => unknown
}

export function defineTool<Input extends z.ZodType, Output>(
  config: ToolConfigWithInput<Input, Output>,
): AgentToolDefinition<z.infer<Input>, Output>
export function defineTool<Output>(
  config: ToolConfigWithoutInput<Output>,
): AgentToolDefinition<Record<string, never>, Output>
export function defineTool(config: RuntimeToolConfig): AgentToolDefinition {
  const { name, description } = config
  assertToolName(name)
  assertToolDescription(name, description)
  const annotations = normalizeAnnotations(name, config.annotations)

  let inputSchema: JsonSchemaObject | undefined
  let parseInput: (args: unknown) => unknown

  if (config.input) {
    const input = config.input
    inputSchema = jsonSchemaFromZod(input, { io: 'input' })
    if (inputSchema.type !== 'object') {
      throw new Error(
        `Tool "${name}" input must be a Zod object schema so hosts can pass named arguments.`,
      )
    }
    assertParameterBudgets(name, inputSchema)
    parseInput = (args: unknown): unknown => {
      const candidate = args === undefined ? {} : args
      const parsed = input.safeParse(candidate)
      if (!parsed.success) {
        const details = parsed.error.issues
          .slice(0, MAX_REPORTED_ISSUES)
          .map((issue) => {
            const field = issue.path.length > 0 ? issue.path.join('.') : 'input'
            return `${field}: ${issue.message}`
          })
          .join('; ')
        throw new ToolError(
          `Invalid input for ${name}: ${details}. Fix the arguments and call ${name} again.`,
          { code: 'INVALID_INPUT', retryable: false },
        )
      }
      return parsed.data
    }
  } else {
    parseInput = () => ({})
  }

  const outputSchema = config.output
    ? jsonSchemaFromZod(config.output, { io: 'output' })
    : undefined

  // Runtime input is parsed above; the overloads narrow the argument type for authors.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const innerExecute = config.execute as unknown as (args: unknown, context: ToolContext) => unknown

  const execute = async (args: unknown, context: ToolContext): Promise<unknown> => {
    const parsed = parseInput(args)
    return await innerExecute(parsed, context)
  }

  return {
    name,
    description,
    ...(inputSchema ? { inputSchema } : {}),
    ...(outputSchema ? { outputSchema } : {}),
    ...(annotations ? { annotations } : {}),
    parseInput,
    execute,
  }
}

export interface AgentToolOverrides<Output = unknown> {
  enabled?: boolean
  pending?: boolean
  formatOutput?: (result: Output, args: Record<string, unknown>) => unknown
  onError?: (error: unknown) => void
}

/** Maps a registry definition onto `useWebMCP` options with stable schemas. */
export function toWebMcpOptions<Input, Output>(
  tool: AgentToolDefinition<Input, Output>,
  overrides: AgentToolOverrides<Output> = {},
): WebMCPOptions<Record<string, unknown>, Output> {
  const options: WebMCPOptions<Record<string, unknown>, Output> = {
    name: tool.name,
    description: tool.description,
    execute: tool.execute,
  }
  if (tool.inputSchema) options.inputSchema = tool.inputSchema
  if (tool.outputSchema) options.outputSchema = tool.outputSchema
  if (tool.annotations) options.annotations = tool.annotations
  if (overrides.enabled !== undefined) options.enabled = overrides.enabled
  if (overrides.pending !== undefined) options.pending = overrides.pending
  if (overrides.formatOutput !== undefined) options.formatOutput = overrides.formatOutput
  if (overrides.onError !== undefined) options.onError = overrides.onError
  return options
}
