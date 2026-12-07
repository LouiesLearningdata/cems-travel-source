import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../.build/local-preview/', import.meta.url))
const profile = (process.env.LOCAL_PREVIEW_PROFILE || '').replace(/[^\w-]/g, '')
const folder = join(root, profile ? 'profiles/'+profile : 'user-data', 'companion-traces')
const names = await readdir(folder).catch(error => {
  if (error.code === 'ENOENT') return []
  throw error
})
const runs = await Promise.all(names.filter(name => /^[a-f0-9-]{36}\.jsonl$/i.test(name)).map(async name => ({
  id:name.slice(0,-6), modified:(await stat(join(folder,name))).mtimeMs,
})))
runs.sort((a,b) => b.modified-a.modified)
const selection = process.argv[2]
if (!runs.length) {
  console.log('暂无记录。请在本地开发预览中向行程助手提问。')
} else if (selection === '--list') {
  for (const run of runs) console.log(new Date(run.modified).toISOString(), run.id)
} else {
  const run = selection ? runs.find(item => item.id === selection) : runs[0]
  if (!run) { console.error('没有找到这条 Trace。'); process.exitCode=1 }
  else {
    console.log('Trace', run.id)
    const log = await readFile(join(folder,run.id+'.jsonl'),'utf8')
    for (const line of log.trimEnd().split('\n')) {
      const { at, event, details } = JSON.parse(line)
      console.log(at, event, JSON.stringify(details,null,2))
    }
  }
}
