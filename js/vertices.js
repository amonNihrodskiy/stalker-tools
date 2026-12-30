// SoC v8: hdrNODES8 + NodeCompressed7, chunked level.gct.
function levelIndex(ai, table, spawn, level, vertices) {
  const a = new DataView(ai),
    g = new DataView(table)
  const u = (p) => a.getUint32(p, true),
    f = (p) => a.getFloat32(p, true),
    c = (p) => g.getUint32(p, true)
  const step = u(0) === 10 ? 23 : 21
  const n = u(4),
    size = f(8),
    height = f(12),
    xmin = f(16),
    ymin = f(20),
    zmin = f(24)
  const stride = Math.floor((f(36) - zmin) / size + 1.501)
  const columns = Math.floor((f(28) - xmin) / size + 1.501)
  check(
    [8, 10].includes(u(0)) && n && ai.byteLength === 56 + step * n && size > 0 && height > 0 && stride > 0,
  )
  check(
    c(0) === 0 &&
      c(4) === 44 &&
      c(8) === u(0) &&
      c(12) === n &&
      c(52) === 1 &&
      c(56) === 6 * n &&
      table.byteLength === 60 + 6 * n,
  )
  for (let i = 0; i < 16; i++)
    check(a.getUint8(40 + i) === g.getUint8(20 + i) && g.getUint8(36 + i) === spawn[28 + i])
  const packed = (i) => u(51 + step * (i + 1)) & 0xffffff
  const lookup = ([x, y, z], layers) => {
    const col = Math.round((x - xmin) / size),
      row = Math.round((z - zmin) / size)
    if (col < 0 || row < 0 || row >= stride || col >= columns) return
    const key = col * stride + row
    let lo = 0,
      hi = n
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (packed(mid) < key) lo = mid + 1
      else hi = mid
    }
    let best,
      delta = Infinity
    for (let i = lo; i < n && packed(i) === key; i++) {
      const h = ymin + (a.getUint16(54 + step * (i + 1), true) * height) / 65535
      const d = Math.abs(y - h)
      if (!layers && d >= delta) continue
      const id = g.getUint16(60 + i * 6, true),
        distance = g.getFloat32(62 + i * 6, true)
      if (
        id === 65535 ||
        !Number.isFinite(distance) ||
        distance < 0 ||
        (vertices ? vertices[id] : levels[graph.findLastIndex((v) => v <= id)]) !== level
      )
        continue
      if (layers) layers.push(h)
      if (d >= delta) continue
      best = { level_vertex_id: i, game_vertex_id: id, distance }
      delta = d
    }
    return best
  }
  lookup.height = (i) => ymin + (a.getUint16(54 + step * (i + 1), true) * height) / 65535
  lookup.layers = (xyz) => {
    const layers = []
    lookup(xyz, layers)
    return layers.sort((a, b) => a - b)
  }
  lookup.spacing = size
  return lookup
}
// v10 embeds cross tables in chunk 4. Match both GUIDs before using a node ID.
function embeddedTable(ai, bytes) {
  const nodes = new DataView(ai).getUint32(4, true)
  const length = 44 + nodes * 6
  const guid = new Uint8Array(ai, 40, 16)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  for (let p = bytes.lastIndexOf(guid[0]); p >= 16; p = bytes.lastIndexOf(guid[0], p - 1)) {
    if (
      p - 12 + length > bytes.length ||
      view.getUint32(p - 16, true) !== length + 4 ||
      view.getUint32(p - 12, true) !== 10 ||
      view.getUint32(p - 8, true) !== nodes ||
      !guid.every((x, i) => bytes[p + i] === x && bytes[p + 16 + i] === bytes[28 + i])
    )
      continue
    const result = new Uint8Array(60 + 6 * nodes)
    const header = new DataView(result.buffer)
    header.setUint32(4, 44, true)
    result.set(bytes.subarray(p - 12, p + 32), 8)
    header.setUint32(52, 1, true)
    header.setUint32(56, 6 * nodes, true)
    result.set(bytes.subarray(p + 32, p + 32 + 6 * nodes), 60)
    return result.buffer
  }
  throw Error('AI-сетка не соответствует графу локации')
}
const navigationCache = new WeakMap()
function prepareLevel(level) {
  let cache = navigationCache.get(project)
  if (!cache) {
    cache = new Map()
    navigationCache.set(project, cache)
  }
  if (cache.has(level)) return cache.get(level)
  const state = { loading: true },
    base = 'levels/' + level + '/level.',
    snapshot = project
  cache.set(level, state)
  while (cache.size > 3) cache.delete(cache.keys().next().value)
  const aiFile = asset(base + 'ai')
  state.extent = aiFile
    .then((buffer) => {
      const header = new DataView(buffer)
      if ([8, 10].includes(header.getUint32(0, true)))
        return [16, 24, 28, 36].map((i) => header.getFloat32(i, true))
    })
    .catch(() => null)
  if (undergroundParents.has(level)) state.plan = aiFile.then(walkablePlan).catch(() => null)
  Promise.all([
    aiFile,
    snapshot.version === 10 ? aiFile.then((ai) => embeddedTable(ai, snapshot.bytes)) : asset(base + 'gct'),
  ])
    .then(([ai, gct]) => {
      state.lookup = levelIndex(ai, gct, snapshot.bytes, level, snapshot.vertices)
    })
    .catch(() => {})
    .finally(() => {
      state.loading = false
      if (snapshot === project && $('location').value === level) vertexStatus(state)
    })
  return state
}
function vertexStatus(state) {
  $('vertexNote').textContent = state.loading
    ? 'Чтение навигации…'
    : state.lookup
      ? typeof project !== 'undefined' && project.version === 10
        ? 'Навигация · level.ai + all.spawn'
        : 'Навигация · level.ai + level.gct'
      : 'Нет совместимой навигации. Привязка вершин приблизительная, по исходным объектам и маршрутам.'
}
function samples(level) {
  const out = []
  for (const kind of ['alife', 'way']) {
    for (const r of project.groups.get(kind + '_' + level + '.ltx') || []) {
      if (r.template) continue
      for (const [key, field] of r.fields) {
        if (!/^(p\d+:)?position$/.test(key)) continue
        const prefix = key.slice(0, -8),
          read = (k) => Number(r.fields.get(prefix + k)?.value)
        const level_vertex_id = read('level_vertex_id'),
          game_vertex_id = read('game_vertex_id')
        if (!(level_vertex_id < 4294967295 && game_vertex_id < 65535)) continue
        if (
          (project.vertices
            ? project.vertices[game_vertex_id]
            : levels[graph.findLastIndex((v) => v <= game_vertex_id)]) !== level
        )
          continue
        out.push({ xyz: nums(field.value), level_vertex_id, game_vertex_id, distance: read('distance') })
      }
    }
  }
  return out
}
function objectVertices(r, xyz) {
  const kind = categoryOf(r, r.fields.get('visual_name')?.value)
  return movedVertices(xyz, '', [1, 2, 3, 4, 5, 9, 10, 11, 12, 14].includes(kind))
}
function logicVertex(lookup, xyz, allowOffGrid) {
  let near = lookup?.(xyz)
  if (lookup && !near && allowOffGrid) {
    // Keep the exact spawn coordinates. Search for a usable nearby graph reference only.
    const [x, y, z] = xyz,
      spacing = lookup.spacing || 0.7
    let best = Infinity
    for (let i = -8; i <= 8; i++)
      for (let j = -8; j <= 8; j++) {
        const d = i * i + j * j
        if (!d || d >= best) continue
        const node = lookup([x + i * spacing, y, z + j * spacing])
        if (node) {
          best = d
          near = node
        }
      }
  }
  return near
}
function movedVertices(xyz, prefix = '', allowOffGrid = false) {
  const level = $('location').value,
    state = prepareLevel(level)
  check(!state.loading, 'Навигация ещё загружается. Повторите перемещение.')
  check(level !== 'unknown', 'Не определена локация объекта.')
  let near = logicVertex(state.lookup, xyz, allowOffGrid)
  if (state.lookup && allowOffGrid && !near) return {}
  if (state.lookup) check(near, 'В этой точке нет узла AI-сетки. Выберите доступную точку.')
  if (!near) {
    state.samples ??= samples(level)
    let min = Infinity
    for (const s of state.samples) {
      const d = Math.hypot(...s.xyz.map((x, i) => x - xyz[i]))
      if (d < min) {
        min = d
        near = s
      }
    }
    check(near, 'Нет данных для привязки вершин.')
    if (!prefix && !Number.isFinite(near.distance)) {
      let ref,
        closest = Infinity
      for (const s of state.samples) {
        if (s.game_vertex_id !== near.game_vertex_id || !Number.isFinite(s.distance)) continue
        const d = Math.hypot(...s.xyz.map((x, i) => x - xyz[i]))
        if (d < closest) {
          closest = d
          ref = s
        }
      }
      if (ref) near = { ...near, distance: ref.distance }
    }
    $('vertexNote').textContent =
      'Приблизительная привязка · до образца ' +
      min.toFixed(1) +
      ' м. Проверьте вершины и distance перед сборкой.'
  } else vertexStatus(state)
  const result = {
    [prefix + 'level_vertex_id']: near.level_vertex_id,
    [prefix + 'game_vertex_id']: near.game_vertex_id,
  }
  if (!prefix && Number.isFinite(near.distance)) result.distance = near.distance
  return result
}

// Each packed v8 AI node covers a square in X/Z. Combine all floors
// without inventing walls or connections between disconnected nodes.
function walkablePlan(buffer) {
  const view = new DataView(buffer)
  const u = (p) => view.getUint32(p, true),
    f = (p) => view.getFloat32(p, true)
  const n = u(4),
    size = f(8),
    xmin = f(16),
    zmin = f(24)
  const rows = Math.floor((f(36) - zmin) / size + 1.501),
    cols = Math.floor((f(28) - xmin) / size + 1.501)
  check(
    u(0) === 8 &&
      n &&
      buffer.byteLength === 56 + 21 * n &&
      size > 0 &&
      rows > 0 &&
      cols > 0 &&
      cols * rows <= 0x1000000,
  )
  const factor = Math.max(1, Math.ceil(Math.max(cols, rows) / 2048))
  const image = document.createElement('canvas')
  image.width = Math.ceil(cols / factor)
  image.height = Math.ceil(rows / factor)
  const context = image.getContext('2d'),
    pixels = context.createImageData(image.width, image.height),
    color = [126, 153, 142, 150]
  for (let i = 0; i < n; i++) {
    const packed = u(72 + i * 21) & 0xffffff
    const x = Math.floor(packed / rows),
      z = packed % rows
    check(x < cols)
    const offset = 4 * ((image.height - 1 - Math.floor(z / factor)) * image.width + Math.floor(x / factor))
    pixels.data.set(color, offset)
  }
  context.putImageData(pixels, 0, 0)
  return {
    image,
    rect: [
      xmin - size / 2,
      zmin - size / 2,
      xmin - size / 2 + image.width * factor * size,
      zmin - size / 2 + image.height * factor * size,
    ],
  }
}

function dragGround(start) {
  const lookup = prepareLevel($('location').value).lookup
  if (!lookup) return null
  function ground(x, y, z) {
    for (const [dx, dz] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const node = lookup([x + dx * lookup.spacing, y, z + dz * lookup.spacing])
      if (node) return lookup.height(node.level_vertex_id)
    }
  }
  let floor = ground(...start)
  const offset = floor === undefined ? 0 : start[1] - floor
  return (x, z) => {
    floor = ground(x, floor ?? start[1], z) ?? floor
    return floor === undefined ? start[1] : floor + offset
  }
}
