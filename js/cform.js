// X-Ray level v14: OGF_FASTPATH (22) contains a GCONTAINER (21)
// referencing position-only buffers in level.geomx, not level.geom.
function levelGeometry({ level, geomx, geom }) {
  const fail = () => {
    throw Error('Не удалось прочитать геометрию уровня')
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
    source = geom || geomx,
    geo = chunks(new DataView(source)),
    version = main.get(1)?.getUint16(0, true)
  if (![13, 14].includes(version) || geo.get(1)?.getUint16(0, true) !== version) fail()
  const vb = geo.get(9),
    ib = geo.get(10),
    vertices = [],
    indices = []
  let total = 0,
    p = 4
  // D3DVERTEXELEMENT9: read the actual offsets instead of assuming one vertex format.
  const sizes = [4, 8, 12, 16, 4, 4, 4, 8, 4, 4, 8, 4, 8, 4, 4, 4, 8]
  for (let i = 0; i < vb.getUint32(0, true); i++) {
    let stride = 0
    const fields = new Map()
    while (vb.getUint16(p, true) !== 255) {
      const offset = vb.getUint16(p + 2, true),
        type = vb.getUint8(p + 4),
        usage = vb.getUint8(p + 6)
      if (!sizes[type] || vb.getUint16(p, true) !== 0) fail()
      stride = Math.max(stride, offset + sizes[type])
      if (!vb.getUint8(p + 7)) fields.set(usage, { offset, type })
      p += 8
    }
    p += 8
    const n = vb.getUint32(p, true)
    p += 4
    if (!stride || p + stride * n > vb.byteLength) fail()
    vertices.push({
      p,
      n,
      stride,
      pos: fields.get(0),
      uv: fields.get(5),
      tan: fields.get(6),
      bin: fields.get(7),
    })
    p += stride * n
  }
  p = 4
  for (let i = 0; i < ib.getUint32(0, true); i++) {
    const n = ib.getUint32(p, true)
    p += 4
    if (p + 2 * n > ib.byteLength) fail()
    indices.push(new Uint16Array(source, ib.byteOffset + p, n))
    p += 2 * n
  }
  // Progressive tree instances share a slide-window table in level.geom.
  const windows = [],
    sw = geo.get(11)
  if (geom && sw) {
    let at = 4
    for (let i = 0; i < sw.getUint32(0, true); i++) {
      const length = 20 + 8 * sw.getUint32(at + 16, true)
      if (at + length > sw.byteLength) fail()
      windows.push(new DataView(source, sw.byteOffset + at, length))
      at += length
    }
  }
  const shaderNames = new TextDecoder('windows-1251')
    .decode(new Uint8Array(level, main.get(2).byteOffset + 4, main.get(2).byteLength - 4))
    .split('\0')
  const layers = new Map(),
    cutouts = new Set()
  const textures = shaderNames.map((s) =>
    s
      .split('/')[1]
      ?.split(',')[0]
      .replaceAll('\\', '/')
      .toLowerCase()
      .replace(/\.dds$/, ''),
  )

  const parts = []
  let count = 0
  for (const visual of chunks(main.get(3)).values()) {
    const node = chunks(visual)
    const fast = geom ? node.get(21) : node.get(22)
    if (!fast) continue
    const sub = geom ? node : chunks(fast),
      ref = sub.get(21)
    if (!ref || ref.byteLength !== 24) fail()
    const [vi, start, n, ii, offset, length] = Array.from({ length: 6 }, (_, i) => ref.getUint32(i * 4, true))
    const v = vertices[vi],
      idx = indices[ii]
    if (!v || v.pos?.type !== 2 || !idx || start + n > v.n || offset + length > idx.length || length % 3)
      fail()
    const sid = node.get(1).getUint16(2, true),
      shader = shaderNames[sid] || ''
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
    const path = textures[sid]
    // Props also use chunk 12, and fence posts reuse tree bark textures.
    // Trust the flora shader or explicit foliage names, never the transform alone.
    const foliage =
      (/^flora[\\/]/i.test(shader) && /^(trees|flora|plants|vegetation)\//.test(path)) ||
      /^(bushes|shrubs)\//.test(path) ||
      /^trees\/(trees_)?(bush|shrub|kust|forestwall|vetka|leaves)/.test(path)
    const decal = /wallmark|decal/i.test(shader.split('/')[0]) || /^(wm|decals|wallmarks)\//.test(path)
    // A wallmark has no solid surface of its own.
    if (decal && !geom) continue
    let layer = 0
    if (geom && path && v.uv && [1, 2, 3, 6, 7].includes(v.uv.type) && !path.startsWith('$')) {
      if (!layers.has(path) && layers.size < 1024) layers.set(path, layers.size + 1)
      layer = layers.get(path) || 0
      if (decal || /aref|leaves/.test(shader.split('/')[0]) || (foliage && !/trunk|bark/.test(shader))) {
        cutouts.add(layer)
        layer = -layer
      }
    }
    const shared = sub.get(20)
    const window = shared ? windows[shared.getUint32(0, true)] : sub.get(6)
    if (shared && !window) continue
    const first = window ? window.getUint32(20, true) : 0,
      size = window ? window.getUint16(24, true) * 3 : length
    if (first + size > length) fail()
    parts.push({
      idx,
      base: total,
      n,
      offset: offset + first,
      size,
      v,
      start,
      type,
      layer,
      tileType: decal ? 4 : Number(foliage) + (layer < 0 ? 2 : 0),
      transform: node.get(12),
    })
    total += n
    if (total > 6000000 || count + size / 3 > 6000000) fail()
    count += size / 3
  }
  if (!count || count > 6000000 || total > 6000000) fail()
  const buffer = new ArrayBuffer(36 + total * 12 + count * 16)
  new Uint32Array(buffer, 0, 3).set([4, total, count])
  const positions = new Float32Array(buffer, 36, total * 3),
    materials = new Uint8Array(total)
  const mapping = geom ? new Float32Array(total * 3) : null
  for (const { base, v, start, n, type, layer, transform } of parts) {
    materials.fill(type, base, base + n)
    for (let j = 0; j < n; j++) {
      const at = v.p + (start + j) * v.stride,
        q = at + v.pos.offset,
        k = (base + j) * 3
      const x = vb.getFloat32(q, true),
        y = vb.getFloat32(q + 4, true),
        z = vb.getFloat32(q + 8, true)
      if (transform) {
        for (let c = 0; c < 3; c++) {
          const a = c * 4
          positions[k + c] =
            x * transform.getFloat32(a, true) +
            y * transform.getFloat32(a + 16, true) +
            z * transform.getFloat32(a + 32, true) +
            transform.getFloat32(a + 48, true)
        }
      } else {
        positions[k] = x
        positions[k + 1] = y
        positions[k + 2] = z
      }
      if (!layer) continue
      const u = at + v.uv.offset
      if (v.uv.type < 4) {
        mapping[k] = vb.getFloat32(u, true)
        mapping[k + 1] = vb.getFloat32(u + 4, true)
      } else {
        const scale = transform ? 2048 : 1024
        mapping[k] = (vb.getInt16(u, true) + (v.tan ? vb.getUint8(at + v.tan.offset + 3) / 255 : 0)) / scale
        mapping[k + 1] =
          (vb.getInt16(u + 2, true) + (v.bin ? vb.getUint8(at + v.bin.offset + 3) / 255 : 0)) / scale
      }
      mapping[k + 2] = layer
    }
  }
  const faces = new Uint32Array(buffer, 36 + total * 12)
  const tileTypes = new Uint8Array(count)
  p = 0
  for (const { idx, base, n, offset, size, tileType } of parts) {
    if (tileType) tileTypes.fill(tileType, p / 4, p / 4 + size / 3)
    for (let i = 0; i < size; i++) {
      const j = idx[offset + i]
      if (j >= n) fail()
      faces[p++] = base + j
      if (i % 3 === 2) p++
    }
  }
  return {
    buffer,
    tileTypes,
    materials,
    textures,
    mapping,
    cutouts: [...cutouts],
    layers: [...layers.keys()],
  }
}
// X-Ray CFORM v4. Keep a single vertex buffer and spatially partition the index buffer.
function decodeCform(buffer, types) {
  if (buffer.geomx || buffer.geom) {
    const { buffer: raw, tileTypes, ...info } = levelGeometry(buffer)
    return { ...decodeCform(raw, tileTypes), ...info, fast: !!buffer.geomx }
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
    const key =
      (types?.[i] || 0) * 4096 + Math.floor((x - min[0]) / span) * 64 + Math.floor((z + max[2]) / span)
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
  return {
    vegetationTiles: Array.from(indices.keys(), (k) => !!(k & 4096)),
    cutoutTiles: Array.from(indices.keys(), (k) => !!(k & 8192)),
    decalTiles: Array.from(indices.keys(), (k) => !!(k & 16384)),
    positions: positions.slice(),
    tiles: [...indices.values()],
    min,
    max,
    count,
  }
}
if (typeof module !== 'undefined') module.exports = decodeCform
else if (typeof document === 'undefined')
  self.onmessage = ({ data }) => {
    try {
      const result = decodeCform(data)
      self.postMessage(result, [
        result.positions.buffer,
        ...(result.mapping ? [result.mapping.buffer] : []),
        ...result.tiles.map((t) => t.buffer),
      ])
    } catch (e) {
      self.postMessage({ error: e.message })
    }
  }
