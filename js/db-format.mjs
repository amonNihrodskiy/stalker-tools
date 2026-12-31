// X-Ray archive chunks. Data offsets are absolute. Directory records use CP1251.
import { lzo1xCompress, lzo1xDecompress } from '../vendor/lzo1x.mjs?v=130'
const decoder = new TextDecoder('windows-1251')
const chars = new Map(Array.from({ length: 256 }, (_, i) => [decoder.decode(Uint8Array.of(i)), i]))
const encode = (s) =>
  Uint8Array.from(s, (c) => {
    if (!chars.has(c)) throw Error('Недопустимый символ имени · ' + c)
    return chars.get(c)
  })
function ensure(ok, msg = 'Повреждён или не поддерживается формат DB') {
  if (!ok) throw Error(msg)
}
const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer())
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const cap = 128 * 1024 * 1024
export function safe(path) {
  ensure(
    path.length > 0 &&
      path.length < 260 &&
      path
        .split('/')
        .every(
          (p) =>
            p && !/[<>:"\\|?*\x00-\x1f]|[. ]$/.test(p) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p),
        ),
    'Недопустимый путь · ' + path,
  )
  return path
}
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})
export async function crc(blob) {
  let sum = -1
  for await (const chunk of blob.stream())
    for (let i = 0; i < chunk.length; i++) sum = table[(sum ^ chunk[i]) & 255] ^ (sum >>> 8)
  return ~sum >>> 0
}
// Adaptive Huffman tree with 314 symbols and a 4 KiB sliding window (LZHUF).
export function indexBytes(input) {
  const length = view(input).getUint32(0, true)
  ensure(
    length > 0 && length <= cap && length <= input.length * 64,
    'Не удалось прочитать сжатый индекс. Зашифрованные DB не поддерживаются.',
  )
  const out = new Uint8Array(length),
    freq = [],
    nodes = [],
    parent = []
  function bind(i, n) {
    nodes[i] = n
    parent[n] = i
    if (n < 627) parent[n + 1] = i
  }
  for (let i = 0; i < 314; i++) {
    freq.push(1)
    bind(i, i + 627)
  }
  for (let i = 0; i < 626; i += 2) {
    bind(freq.length, i)
    freq.push(freq[i] + freq[i + 1])
  }
  function rebuild() {
    const leaves = nodes.map((n, i) => [n, (freq[i] + 1) >> 1]).filter(([n]) => n >= 627)
    for (let i = 0; i < 626; i += 2) {
      const count = leaves[i][1] + leaves[i + 1][1]
      let j = leaves.length
      while (j && leaves[j - 1][1] > count) j--
      leaves.splice(j, 0, [i, count])
    }
    leaves.forEach(([n, count], i) => {
      bind(i, n)
      freq[i] = count
    })
  }
  let bit = 32
  function read(n) {
    let v = 0
    ensure(bit + n <= input.length * 8)
    while (n--) {
      v = v * 2 + ((input[bit >>> 3] >>> (7 - (bit & 7))) & 1)
      bit++
    }
    return v
  }
  for (let pos = 0; pos < length; ) {
    let sym = nodes[626]
    while (sym < 627) sym = nodes[sym + read(1)]
    if (freq[626] === 16384) rebuild()
    for (let i = parent[sym]; ; ) {
      const f = ++freq[i]
      let j = i
      while (freq[j + 1] < f) j++
      if (i !== j) {
        freq[i] = freq[j]
        freq[j] = f
        const n = nodes[i]
        bind(i, nodes[j])
        bind(j, n)
      }
      if (j === 626) break
      i = parent[j]
    }
    sym -= 627
    if (sym < 256) {
      out[pos++] = sym
      continue
    }
    const prefix = read(8)
    const [start, base, width] =
      prefix < 32
        ? [0, 0, 3]
        : prefix < 80
          ? [32, 1, 4]
          : prefix < 144
            ? [80, 4, 5]
            : prefix < 192
              ? [144, 12, 6]
              : prefix < 240
                ? [192, 24, 7]
                : [240, 48, 8]
    bit -= 8 - width
    const distance = ((base + ((prefix - start) >> (8 - width))) << 6) + read(6) + 1
    const end = pos + sym - 253
    ensure(end <= length)
    while (pos < end) {
      out[pos] = pos < distance ? 32 : out[pos - distance]
      pos++
    }
  }
  return out
}
export async function parse(file) {
  const entries = new Map(),
    chunks = new Map()
  let prefix = ''
  for (let p = 0; p < file.size; ) {
    ensure(p + 8 <= file.size)
    const h = view(await bytes(file.slice(p, p + 8))),
      raw = h.getUint32(0, true),
      id = raw & 0x7fffffff,
      size = h.getUint32(4, true)
    ensure(!chunks.has(id) && p + 8 + size <= file.size && chunks.size < 32)
    chunks.set(id, { start: p + 8, end: p + 8 + size, packed: raw >>> 31 })
    p += 8 + size
  }
  async function chunk(id) {
    const c = chunks.get(id)
    ensure(c && c.end - c.start <= cap)
    const data = await bytes(file.slice(c.start, c.end))
    return c.packed ? indexBytes(data) : data
  }
  if (chunks.has(666)) {
    const header = decoder.decode(await chunk(666))
    const base = header
      .match(/^\s*entry_point\s*=\s*([^;\r\n]+)/im)?.[1]
      .trim()
      .toLowerCase()
      .replaceAll('\\', '/')
      .replace(/\/+$/, '')
    if (base !== 'gamedata' && base !== '$game_data$' && base !== '$fs_root$/gamedata') {
      const roots = {
        $game_levels$: 'levels',
        $game_config$: 'configs',
        $game_textures$: 'textures',
        $game_sounds$: 'sounds',
        $game_meshes$: 'meshes',
        $game_scripts$: 'scripts',
      }
      const [alias, ...parts] = (base || '').split('/')
      ensure(roots[alias] || alias === '$game_data$', 'Неизвестная папка архива · ' + base)
      prefix = safe([roots[alias], ...parts].filter(Boolean).join('/')) + '/'
    }
  }
  const data = await chunk(1),
    v = view(data),
    body = chunks.get(0)
  ensure(body && !body.packed)
  for (let p = 0; p < data.length; ) {
    const len = v.getUint16(p, true),
      end = p + 2 + len
    ensure(len > 16 && end <= data.length)
    const size = v.getUint32(p + 2, true),
      stored = v.getUint32(p + 6, true),
      sum = v.getUint32(p + 10, true),
      offset = v.getUint32(end - 4, true)
    const name = decoder.decode(data.subarray(p + 14, end - 4)).replaceAll('\\', '/')
    const dir = name.endsWith('/')
    const path = safe(prefix + (dir ? name.slice(0, -1) : name))
    ensure(!stored || (offset >= body.start && offset + stored <= body.end))
    ensure(!dir || !size)
    const key = path.toLowerCase()
    ensure(!entries.has(key), 'Повтор пути · ' + path)
    entries.set(key, { path, dir, size, sum, blob: file.slice(offset, offset + stored) })
    p = end
  }
  return {
    entries,
    prefix,
    file,
    header: chunks.has(666) ? file.slice(chunks.get(666).start - 8, chunks.get(666).end) : null,
    editable: [...chunks.keys()].every((k) => [0, 1, 666].includes(k)),
  }
}
export async function extract(e) {
  let blob = e.blob
  if (blob.size !== e.size) {
    ensure(
      e.size <= 512 * 1024 * 1024 && blob.size <= 512 * 1024 * 1024,
      'Слишком большой сжатый файл · ' + e.path,
    )
    const input = await bytes(blob)
    try {
      blob = new Blob([lzo1xDecompress(input, e.size)])
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      throw Error('Не удалось распаковать данные LZO · ' + e.path, { cause: error })
    }
  }
  ensure((await crc(blob)) === e.sum, 'Ошибка проверки CRC · ' + e.path)
  return blob
}
function header(id, len) {
  const h = new Uint8Array(8)
  view(h).setUint32(0, id, true)
  view(h).setUint32(4, len, true)
  return h
}
// CStreamReader maps the file directly into the archive. Its two sizes must match.
function streamResource(path) {
  return (
    /\.(ogm|ogv|ogg|wav|avi|mp4|webm|geom|geomx|cform|details|som|hom|thm|dds)$/i.test(path) ||
    /^(sounds|levels|video)\//i.test(path)
  )
}
export async function pack(stream, archive, changes, game, progress = () => {}) {
  ensure(!archive || archive.editable, 'Архив содержит неизвестные блоки')
  const prefix = archive?.prefix || '',
    entries = new Map(archive?.entries)
  for (const [key, file] of changes) {
    const path = entries.get(key)?.path || safe(key)
    ensure(path.toLowerCase().startsWith(prefix) && !entries.get(key)?.dir)
    const parts = path.slice(prefix.length).split('/')
    for (let i = 1; i < parts.length; i++) {
      const folder = prefix + parts.slice(0, i).join('/'),
        k = folder.toLowerCase()
      if (!entries.has(k)) entries.set(k, { dir: true, path: folder, size: 0, sum: 0, blob: new Blob() })
      ensure(entries.get(k).dir)
    }
    entries.set(key, { path, size: file.size, blob: file, changed: true })
  }
  let pre = archive?.header
  if (!archive && game !== 'soc') {
    const ini = encode('[header]\r\nauto_load = true\r\nentry_point = gamedata\r\n')
    pre = new Blob([header(666, ini.length), ini])
  }
  if (pre) await stream.write(pre)
  const start = pre?.size || 0
  await stream.write(header(0, 0))
  let offset = start + 8,
    count = 0
  const records = []
  for (const e of entries.values()) {
    progress(++count, entries.size, e.path)
    let blob = e.blob
    if (e.changed) {
      e.sum = await crc(blob)
      if (!streamResource(e.path) && blob.size >= 64 && blob.size <= 8 * 1024 * 1024) {
        const input = await bytes(blob)
        const compressed = lzo1xCompress(input)
        // Store the original bytes if the codec cannot reproduce a file exactly.
        if (compressed.length < input.length) {
          try {
            const decoded = lzo1xDecompress(compressed, input.length)
            let i = 0
            while (i < input.length && decoded[i] === input[i]) i++
            if (i === input.length) blob = new Blob([compressed])
          } catch (error) {
            if (!(error instanceof RangeError)) throw error
          }
        }
      }
    }
    ensure(offset + blob.size < 0x80000000, 'Архив превышает 2 ГБ. Выберите меньше файлов.')
    const name = encode(e.path.slice(prefix.length).replaceAll('/', '\\') + (e.dir ? '\\' : ''))
    const rec = new Uint8Array(name.length + 18),
      v = view(rec)
    v.setUint16(0, rec.length - 2, true)
    ;[e.size, blob.size, e.sum].forEach((x, i) => v.setUint32(2 + i * 4, x, true))
    rec.set(name, 14)
    v.setUint32(rec.length - 4, e.dir ? 0 : offset, true)
    records.push(rec)
    if (blob.size) await stream.write(blob)
    offset += blob.size
  }
  const index = new Blob(records)
  ensure(index.size <= cap && offset + 8 + index.size < 0x80000000)
  await stream.write(header(1, index.size))
  await stream.write(index)
  await stream.seek(start)
  await stream.write(header(0, offset - start - 8))
  return entries
}
