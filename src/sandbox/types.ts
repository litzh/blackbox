// The host may supply its own executor. BlackBox requests no files, facts or memory.
export type JsSandboxExecutor = (
  request: {
    code: string
    facts: never[]
    memory: Record<string, unknown>
    allowFacts: false
    allowMemory: false
    allowMemoryWrite: false
    memoryLimits: { maxKeys: 0; maxBytes: 0 }
    timeoutMs: number
    memoryBytes: number
    maxOutputBytes: number
  },
  signal: AbortSignal,
) => Promise<{ ok: boolean; value?: unknown; error?: string }>

export type Job = { solution: string; inputs: unknown[] } | Parameters<JsSandboxExecutor>[0]
export type Result = { outputs: string[] } | { value: unknown } | { error: 'invalid' | 'timeout' }
export type Execute = (job: Job, signal: AbortSignal) => Promise<Result>
