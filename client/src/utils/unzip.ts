// 极简 ZIP 读取（无需第三方依赖）。
// 通过「中央目录」获取每个文件的精确偏移与压缩大小，
// 兼容带数据描述符（通用位 3 置位、本地头长度为 0）的 Excel 生成的 ZIP。
// DEFLATE 解压使用浏览器原生 DecompressionStream（异步）。

export async function unzip(data: ArrayBuffer): Promise<Record<string, Uint8Array>> {
  const bytes = new Uint8Array(data)
  const out: Record<string, Uint8Array> = {}

  // 1. 找到 End Of Central Directory (PK\x05\x06)
  let eocd = -1
  // EOCD 在文件末尾，最多向前搜索 0xFFFF + 22 字节
  const minPos = Math.max(0, bytes.length - 22 - 0xffff)
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocd = i
      break
    }
  }
  if (eocd === -1) throw new Error('不是有效的 ZIP 文件（找不到 EOCD）')

  // 2. 读取中央目录起始偏移
  const cdOffset = readU32(bytes, eocd + 16)
  const cdCount = readU16(bytes, eocd + 10)

  // 3. 遍历中央目录条目 (PK\x01\x02)
  const pending: { name: string; method: number; offset: number; compSize: number }[] = []
  let p = cdOffset
  for (let n = 0; n < cdCount; n++) {
    if (
      bytes[p] !== 0x50 ||
      bytes[p + 1] !== 0x4b ||
      bytes[p + 2] !== 0x01 ||
      bytes[p + 3] !== 0x02
    )
      break
    const method = readU16(bytes, p + 10)
    const compSize = readU32(bytes, p + 20)
    const uncompSize = readU32(bytes, p + 24)
    const nameLen = readU16(bytes, p + 28)
    const extraLen = readU16(bytes, p + 30)
    const commentLen = readU16(bytes, p + 32)
    const localOffset = readU32(bytes, p + 42)
    const name = strFromU8(bytes.subarray(p + 46, p + 46 + nameLen))
    // 本地文件头中可能仍有数据描述符，但我们有精确的 compSize，
    // 直接从本地头来定位压缩数据起点。
    void uncompSize
    pending.push({ name, method, offset: localOffset, compSize })
    p += 46 + nameLen + extraLen + commentLen
  }

  // 4. 读取每个文件：跳过 30 字节本地头 + 名称 + 扩展，再取 compSize 字节
  await Promise.all(
    pending.map(async (entry) => {
      const local = entry.offset
      // 本地头签名(4) + 版本(2) + 标志(2) + 方法(2) + 时间(2) + 日期(2)
      // + crc(4) + compSize(4) + uncompSize(4) + 名称长度(2) + 扩展长度(2) = 30
      const lNameLen = readU16(bytes, local + 26)
      const lExtraLen = readU16(bytes, local + 28)
      const dataStart = local + 30 + lNameLen + lExtraLen
      // 兼容：若 compSize 为 0（极少数情形），尝试扫描到下一个本地头
      let compData: Uint8Array
      if (entry.compSize > 0) {
        compData = bytes.subarray(dataStart, dataStart + entry.compSize)
      } else {
        const next = findNextLocalHeader(bytes, dataStart)
        compData = bytes.subarray(dataStart, next === -1 ? bytes.length : next)
      }
      const slice = compData.slice()
      if (entry.method === 0) {
        out[entry.name] = slice
      } else if (entry.method === 8) {
        out[entry.name] = await inflateRaw(slice)
      } else {
        throw new Error(`不支持的压缩方式：${entry.method} (${entry.name})`)
      }
    }),
  )

  return out
}

function findNextLocalHeader(bytes: Uint8Array, from: number): number {
  for (let i = from; i + 4 <= bytes.length; i++) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x03 &&
      bytes[i + 3] === 0x04
    )
      return i
  }
  return -1
}

function readU16(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8)) >>> 0
}
function readU32(b: Uint8Array, off: number): number {
  return (
    (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0
  )
}

/** 使用浏览器原生 DecompressionStream 做 RAW DEFLATE 解压 */
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof (globalThis as any).DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持解压，请升级到现代浏览器')
  }
  const ds = new (globalThis as any).DecompressionStream('deflate-raw')
  const writer = ds.writable.getWriter()
  void writer.write(data)
  void writer.close()
  const reader = ds.readable.getReader()
  const chunks: Uint8Array[] = []
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) chunks.push(value as Uint8Array)
  }
  const total = chunks.reduce((acc, c) => acc + c.length, 0)
  const merged = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    merged.set(c, off)
    off += c.length
  }
  return merged
}

export function strFromU8(u8: Uint8Array): string {
  try {
    return new TextDecoder('utf-8').decode(u8)
  } catch {
    let s = ''
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i])
    return s
  }
}
