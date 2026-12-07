import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

export const traceEvent = z.object({
  traceId: z.string().uuid(),
  at: z.string().datetime(),
  event: z.enum(['question', 'tool.start', 'tool.result', 'tool.error', 'reply', 'cancelled', 'error']),
  details: z.record(z.unknown()),
}).strict()

export async function appendTrace(folder: string, entry: z.infer<typeof traceEvent>) {
  const directory = join(folder, 'companion-traces')
  await mkdir(directory, { recursive:true, mode:0o700 })
  const json = JSON.stringify(entry.details, (key, value) =>
    /^(authorization|cookie|set-cookie|access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|password)$/i.test(key) ? '[redacted]' : value)
  const limit = 32000
  const details = json.length > limit ? { truncated:true, preview:json.slice(0, limit) } : JSON.parse(json)
  await appendFile(join(directory, entry.traceId+'.jsonl'), JSON.stringify({ ...entry, details })+'\n', { mode:0o600 })
}
