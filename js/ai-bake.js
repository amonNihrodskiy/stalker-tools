// Rasterise collision triangles in game X/Z, regardless of renderer visibility.
// A single outdoor floor per column. Only graph-reachable cells survive.
function bakeNavigation(
  { buffer, seeds, guid, graphGuid, vertices, boxes = [], size = 0.7 },
  report = () => {},
) {
  const invalid = (m) => {
    throw Error(m)
  }
  const [version, n, m] = new Uint32Array(buffer, 0, 3)
  if (version !== 4 || !n || !m || 36 + n * 12 + m * 16 !== buffer.byteLength)
    invalid('Нужен level.cform версии 4')
  const v = new Float32Array(buffer, 36, n * 3),
    f = new Uint32Array(buffer, 36 + n * 12)
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    z1 = -Infinity
  for (let i = 0; i < v.length; i += 3) {
    x0 = Math.min(x0, v[i])
    x1 = Math.max(x1, v[i])
    y0 = Math.min(y0, v[i + 1])
    y1 = Math.max(y1, v[i + 1])
    z0 = Math.min(z0, v[i + 2])
    z1 = Math.max(z1, v[i + 2])
  }
  size = Math.fround(size)
  const w = Math.floor((x1 - x0) / size + 1.501),
    h = Math.floor((z1 - z0) / size + 1.501),
    count = w * h
  if (!Number.isFinite(count + y0 + y1) || h < 2 || count > 0x1000000)
    invalid('Границы геометрии вне формата AI v8')
  const floor = new Float32Array(count).fill(Infinity),
    blocked = new Uint8Array(count),
    plane = new Uint16Array(count)
  function edge(x, z, a, b) {
    const dx = v[b] - v[a],
      dz = v[b + 2] - v[a + 2],
      u = x - v[a],
      t = z - v[a + 2]
    const r = Math.max(0, Math.min(1, (u * dx + t * dz) / (dx * dx + dz * dz || 1)))
    return (u - dx * r) ** 2 + (t - dz * r) ** 2 < 0.52 ** 2
  }
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < m; i++) {
      if (!(i % 16384)) report(5 + Math.floor(35 * (pass + i / m)))
      const a = f[i * 4] * 3,
        b = f[i * 4 + 1] * 3,
        c = f[i * 4 + 2] * 3
      if (Math.max(a, b, c) >= v.length) invalid('Повреждены треугольники level.cform')
      const x = v[a],
        y = v[a + 1],
        z = v[a + 2],
        dx = v[b] - x,
        dy = v[b + 1] - y,
        dz = v[b + 2] - z,
        ex = v[c] - x,
        ey = v[c + 1] - y,
        ez = v[c + 2] - z
      const det = dx * ez - dz * ex,
        nx = dz * ey - dy * ez,
        nz = dy * ex - dx * ey
      const walk = det !== 0 && nx * nx + nz * nz <= 0.72 * det * det
      if (!pass && !walk) continue
      const pad = walk ? 0 : 0.52,
        lo = Math.min(y, y + dy, y + ey),
        hi = Math.max(y, y + dy, y + ey)
      const left = Math.max(0, Math.ceil((Math.min(x, x + dx, x + ex) - pad - x0) / size)),
        right = Math.min(w - 1, Math.floor((Math.max(x, x + dx, x + ex) + pad - x0) / size))
      const top = Math.max(0, Math.ceil((Math.min(z, z + dz, z + ez) - pad - z0) / size)),
        bottom = Math.min(h - 1, Math.floor((Math.max(z, z + dz, z + ez) + pad - z0) / size))
      const s = 126 / (Math.abs(nx) + Math.abs(det) + Math.abs(nz) || 1)
      let p = Math.floor(Math.abs(nx) * s),
        q = Math.floor(Math.abs(det) * s)
      if (p >= 64) {
        p = 127 - p
        q = 127 - q
      }
      const normal = (nx * det < 0 ? 32768 : 0) | (nz * det < 0 ? 8192 : 0) | (p << 7) | q
      for (let col = left; col <= right; col++)
        for (let row = top; row <= bottom; row++) {
          const k = col * h + row,
            X = x0 + col * size,
            Z = z0 + row * size
          if (pass && (blocked[k] || hi < floor[k] + 0.16 || lo > floor[k] + (walk ? 14 : 1.85))) continue
          const u = ((X - x) * ez - (Z - z) * ex) / det,
            t = ((Z - z) * dx - (X - x) * dz) / det
          if (u >= -1e-6 && t >= -1e-6 && u + t <= 1.000001) {
            const Y = y + u * dy + t * ey
            if (!pass && Y < floor[k]) {
              floor[k] = Y
              plane[k] = normal
            }
            if (pass && Y > floor[k] + 0.16 && Y < floor[k] + (walk ? 14 : 1.85)) blocked[k] = 1
          }
          if (pass && !walk && (edge(X, Z, a, b) || edge(X, Z, b, c) || edge(X, Z, c, a))) blocked[k] = 1
        }
    }
  for (const [x, y, z, r] of boxes) {
    for (let i = Math.max(0, Math.ceil((x - r - x0) / size)); i < w && x0 + i * size <= x + r; i++)
      for (let j = Math.max(0, Math.ceil((z - r - z0) / size)); j < h && z0 + j * size <= z + r; j++)
        if (Math.abs(floor[i * h + j] - y) < 2.5) blocked[i * h + j] = 1
  }
  report(76)
  const owner = new Uint16Array(count).fill(65535),
    dist = new Float32Array(count),
    queue = new Uint32Array(count)
  let tail = 0
  for (const [id, x, y, z] of seeds) {
    let best = Infinity,
      key = -1
    const cx = Math.round((x - x0) / size),
      cz = Math.round((z - z0) / size)
    for (let i = Math.max(0, cx - 12); i <= Math.min(w - 1, cx + 12); i++)
      for (let j = Math.max(0, cz - 12); j <= Math.min(h - 1, cz + 12); j++) {
        const k = i * h + j,
          d = (floor[k] - y) ** 2 + (x0 + i * size - x) ** 2 + (z0 + j * size - z) ** 2
        if (!blocked[k] && d < best && Math.abs(floor[k] - y) < 3) {
          best = d
          key = k
        }
      }
    if (key >= 0 && owner[key] === 65535) {
      owner[key] = id
      dist[key] = Math.sqrt(best)
      queue[tail++] = key
    }
  }
  const steps = [-h, 1, h, -1]
  function linked(k, t) {
    return (
      t >= 0 &&
      t < count &&
      Math.abs((t % h) - (k % h)) <= 1 &&
      Math.abs(floor[t] - floor[k]) <= 0.43 &&
      !blocked[t]
    )
  }
  for (let i = 0; i < tail; i++) {
    const k = queue[i]
    for (const step of steps) {
      const t = k + step
      if (owner[t] === 65535 && linked(k, t)) {
        owner[t] = owner[k]
        dist[t] = dist[k] + size
        queue[tail++] = t
      }
    }
  }
  if (!tail || tail >= 0x7fffff)
    invalid('Нет доступной поверхности у вершин game.graph или превышен лимит узлов')
  report(88)
  const ids = queue.fill(0),
    ai = new Uint8Array(56 + tail * 21),
    gct = new Uint8Array(60 + tail * 6),
    out = new DataView(ai.buffer),
    table = new DataView(gct.buffer)
  let num = 0
  for (let i = 0; i < count; i++) if (owner[i] !== 65535) ids[i] = num++
  const height = Math.fround(Math.max(1, y1 - y0))
  out.setUint32(0, 8, true)
  out.setUint32(4, tail, true)
  ;[size, height, x0, y0, z0, x1, y1, z1].forEach((x, i) => out.setFloat32(8 + i * 4, x, true))
  ai.set(guid, 40)
  ;[0, 44, 8, tail, vertices].forEach((x, i) => table.setUint32(i * 4, x, true))
  gct.set(guid, 20)
  gct.set(graphGuid, 36)
  table.setUint32(52, 1, true)
  table.setUint32(56, tail * 6, true)
  for (let k = 0; k < count; k++)
    if (owner[k] !== 65535) {
      const id = ids[k],
        p = 56 + id * 21
      for (let j = 0; j < 4; j++) {
        const t = k + steps[j],
          to = owner[t] !== 65535 && linked(k, t) ? ids[t] : 0x7fffff
        const at = p + ((23 * j) >> 3)
        out.setUint32(at, out.getUint32(at, true) | (to << (23 * j) % 8), true)
      }
      ai[p + 11] |= 240
      out.setUint16(p + 14, plane[k], true)
      out.setUint32(p + 16, k, true)
      out.setUint16(p + 19, Math.round(((floor[k] - y0) * 65535) / height), true)
      table.setUint16(60 + id * 6, owner[k], true)
      table.setFloat32(62 + id * 6, dist[k], true)
    }
  return { ai, gct }
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = ({ data }) => {
    try {
      const result = bakeNavigation(data, (progress) => postMessage({ progress }))
      postMessage(result, [result.ai.buffer, result.gct.buffer])
    } catch (e) {
      postMessage({ error: e.message })
    }
  }
