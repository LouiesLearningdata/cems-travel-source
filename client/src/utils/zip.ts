// 极简 ZIP 打包（与 unzip.ts 对称，无需第三方依赖）。
// 采用 store（不压缩）方式写入，Excel / macOS 归档工具均可正常打开。

const CRC_TABLE = buildCrcTable()

function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c >>> 0
  }
  return table
}

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export interface ZipEntry {
  name: string
  data: Uint8Array
}

/** Uint8Array → BlobPart（拷贝出独立 ArrayBuffer，避免 subarray 带来多余内容） */
function toBlobPart(u8: Uint8Array): BlobPart {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
}

/** 将若干文件打包为一个 ZIP（Blob） */
export function makeZip(entries: ZipEntry[], mimeType = 'application/zip'): Blob {
  const enc = new TextEncoder()
  const parts: BlobPart[] = []
  const central: Uint8Array[] = []
  let offset = 0

  const now = new Date()
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xffff
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff

  for (const entry of entries) {
    const name = enc.encode(entry.name)
    const crc = crc32(entry.data)
    const size = entry.data.length

    // 本地文件头（30 字节固定部分 + 文件名）
    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true) // 签名
    lv.setUint16(4, 20, true) // 解压所需版本
    lv.setUint16(6, 0x0800, true) // 通用位标记：文件名 UTF-8
    lv.setUint16(8, 0, true) // 压缩方式：store
    lv.setUint16(10, dosTime, true)
    lv.setUint16(12, dosDate, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true) // 压缩后大小
    lv.setUint32(22, size, true) // 原始大小
    lv.setUint16(26, name.length, true)
    lv.setUint16(28, 0, true) // 扩展字段长度
    local.set(name, 30)
    parts.push(toBlobPart(local), toBlobPart(entry.data))

    // 中央目录条目（46 字节固定部分 + 文件名）
    const cd = new Uint8Array(46 + name.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true) // 生成方版本
    cv.setUint16(6, 20, true) // 解压所需版本
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true) // 压缩方式：store
    cv.setUint16(12, dosTime, true)
    cv.setUint16(14, dosDate, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, name.length, true)
    cv.setUint16(30, 0, true) // 扩展字段
    cv.setUint16(32, 0, true) // 注释
    cv.setUint16(34, 0, true) // 起始磁盘号
    cv.setUint16(36, 0, true) // 内部属性
    cv.setUint32(38, 0, true) // 外部属性
    cv.setUint32(42, offset, true) // 本地头偏移
    cd.set(name, 46)
    central.push(cd)

    offset += local.length + size
  }

  const centralSize = central.reduce((acc, c) => acc + c.length, 0)
  for (const c of central) parts.push(toBlobPart(c))

  // End Of Central Directory（22 字节）
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  parts.push(eocd)

  return new Blob(parts, { type: mimeType })
}
