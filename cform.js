// X-Ray level v14: OGF_FASTPATH (22) contains a GCONTAINER (21)
// referencing position-only buffers in level.geomx, not level.geom.
function fastGeometry({ level, geomx }) {
  const fail = () => {
    throw Error('Не удалось прочитать пару level и level.geomx версии 14')
  }
  function chunks(view) {
    const result = new Map()
    for (let p = 0; p < view.byteLength; ) {
      if (p + 8 > view.byteLength) fail()
      const key = view.getUint32(p, true),
        size = view.getUint32(p + 4, true)
      p += 8
      if (size > view.byteLength - p) fail()
      result.set(key, new DataView(view.buffer, view.byteOffset + p, size))
      p += size
    }
    return result
  }
  const main = chunks(new DataView(level)),
    geo = chunks(new DataView(geomx))
  if (main.get(1)?.getUint16(0, true) !== 14 || geo.get(1)?.getUint16(0, true) !== 14) fail()
  const vb = geo.get(9),
    ib = geo.get(10),
    vertices = [],
    indices = []
  let total = 0,
    p = 4
  for (let i = 0; i < vb.getUint32(0, true); i++) {
    if (vb.getUint32(p, true) !== 0 || vb.getUint32(p + 4, true) !== 2 || vb.getUint32(p + 8, true) !== 255)
      fail()
    const n = vb.getUint32(p + 16, true)
    p += 20
    if (p + 12 * n > vb.byteLength) fail()
    vertices.push({ base: total, values: new Float32Array(geomx, vb.byteOffset + p, 3 * n) })
    total += n
    p += 12 * n
  }
  p = 4
  for (let i = 0; i < ib.getUint32(0, true); i++) {
    const n = ib.getUint32(p, true)
    p += 4
    if (p + 2 * n > ib.byteLength) fail()
    indices.push(new Uint16Array(geomx, ib.byteOffset + p, n))
    p += 2 * n
  }
  const shaderNames = new TextDecoder('windows-1251')
    .decode(new Uint8Array(level, main.get(2).byteOffset + 4, main.get(2).byteLength - 4))
    .split('\0')
  const materials = new Uint8Array(total)
  const parts = []
  let count = 0
  for (const visual of chunks(main.get(3)).values()) {
    const node = chunks(visual)
    const fast = node.get(22)
    if (!fast) continue
    const sub = chunks(fast),
      ref = sub.get(21)
    if (!ref || ref.byteLength !== 24) fail()
    const [vi, start, n, ii, offset, length] = Array.from({ length: 6 }, (_, i) => ref.getUint32(i * 4, true))
    const v = vertices[vi],
      idx = indices[ii]
    if (!v || !idx || (start + n) * 3 > v.values.length || offset + length > idx.length || length % 3) fail()
    const shader = shaderNames[node.get(1).getUint16(2, true)] || ''
    const type = /asfalt/.test(shader)
      ? 2
      : /terrain|grnd/.test(shader)
        ? 1
        : /wood/.test(shader)
          ? 3
          : /mtl/.test(shader)
            ? 4
            : /brik|brick/.test(shader)
              ? 5
              : 6
    materials.fill(type, v.base + start, v.base + start + n)
    const window = sub.get(6)
    const first = window ? window.getUint32(20, true) : 0,
      size = window ? window.getUint16(24, true) * 3 : length
    if (first + size > length) fail()
    parts.push({ idx, base: v.base + start, n, offset: offset + first, size })
    count += size / 3
  }
  if (!count || count > 6000000 || total > 6000000) fail()
  const buffer = new ArrayBuffer(36 + total * 12 + count * 16)
  new Uint32Array(buffer, 0, 3).set([4, total, count])
  for (const { base, values } of vertices) new Float32Array(buffer, 36 + base * 12, values.length).set(values)
  const faces = new Uint32Array(buffer, 36 + total * 12)
  p = 0
  for (const { idx, base, n, offset, size } of parts) {
    for (let i = 0; i < size; i++) {
      const j = idx[offset + i]
      if (j >= n) fail()
      faces[p++] = base + j
      if (i % 3 === 2) p++
    }
  }
  return {
    buffer,
    materials,
    textures: shaderNames.map((s) => s.split('/')[1]?.split(',')[0].replaceAll('\\', '/')),
  }
}
// X-Ray CFORM v4. Keep a single vertex buffer and spatially partition the index buffer.
function decodeCform(buffer) {
  if (buffer.geomx) {
    const fast = fastGeometry(buffer)
    return { ...decodeCform(fast.buffer), materials: fast.materials, textures: fast.textures, fast: true }
  }
  const bad = () => {
    throw Error('Повреждённый или неподдерживаемый level.cform · требуется версия 4')
  }
  if (buffer.byteLength < 36) bad()
  const header = new Uint32Array(buffer, 0, 3)
  const [version, n, count] = header
  if (
    version !== 4 ||
    !n ||
    !count ||
    count > 6000000 ||
    n > 6000000 ||
    36 + n * 12 + count * 16 !== buffer.byteLength
  )
    bad()
  const positions = new Float32Array(buffer, 36, 3 * n)
  const min = [Infinity, Infinity, Infinity],
    max = min.map((x) => -x)
  for (let i = 0; i < positions.length; i++) {
    const a = i % 3,
      v = positions[i]
    if (!Number.isFinite(v) || Math.abs(v) > 1e6) bad()
    min[a] = Math.min(min[a], v)
    max[a] = Math.max(max[a], v)
    // X-Ray +Z is forward, Three.js cameras look toward -Z.
    if (a === 2) positions[i] = -v
  }
  const faces = new Uint32Array(buffer, 36 + n * 12),
    tiles = new Map()
  const span = Math.max(64, (max[0] - min[0]) / 32, (max[2] - min[2]) / 32)
  const keys = new Uint16Array(count)
  for (let i = 0; i < count; i++) {
    const a = faces[i * 4],
      b = faces[i * 4 + 1],
      c = faces[i * 4 + 2]
    if (Math.max(a, b, c) >= n) bad()
    const x = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3
    const z = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3
    const key = Math.floor((x - min[0]) / span) * 64 + Math.floor((z + max[2]) / span)
    keys[i] = key
    tiles.set(key, (tiles.get(key) || 0) + 3)
  }
  const indices = new Map(),
    offset = new Map()
  for (const [k, size] of tiles) {
    indices.set(k, new Uint32Array(size))
    offset.set(k, 0)
  }
  for (let i = 0; i < count; i++) {
    const key = keys[i],
      arr = indices.get(key),
      p = offset.get(key)
    arr[p] = faces[4 * i]
    arr[p + 1] = faces[4 * i + 2]
    arr[p + 2] = faces[4 * i + 1]
    offset.set(key, p + 3)
  }
  return { positions: positions.slice(), tiles: [...indices.values()], min, max, count }
}
if (typeof module !== 'undefined') module.exports = decodeCform
else if (typeof document === 'undefined')
  self.onmessage = ({ data }) => {
    try {
      const result = decodeCform(data)
      self.postMessage(result, [result.positions.buffer, ...result.tiles.map((t) => t.buffer)])
    } catch (e) {
      self.postMessage({ error: e.message })
    }
  }
