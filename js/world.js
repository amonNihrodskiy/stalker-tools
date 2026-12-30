// Only replace numeric fields in the original file. Keep comments, spacing and encoding.
function worldLayout(text) {
  const cat = { sections: new Map() }
  readLtx(cat, text.replace(/^\uFEFF/, ''))
  const global = settingsFor(cat, 'global_map')
  const coords = (s) =>
    s
      ?.trim()
      .split(/[,\s]+/)
      .map(Number)
  const bounds = coords(global.bound_rect)
  check(validTerrain(bounds), 'В [global_map] нет корректного bound_rect.')
  const active = cat.sections.get('level_maps_single')?.props
  const layers = [],
    localBounds = new Map()
  let key
  for (const line of text.matchAll(/[^\r\n]+/g)) {
    const header = line[0].trim().match(/^\[([^\]]+)\]/)
    if (header) key = header[1].trim().toLowerCase()
    if (!key || key === 'global_map' || (active && !Object.hasOwn(active, key))) continue
    const bound = line[0].match(/^(\s*bound_rect\s*=\s*)([^;]*?)(?:\s*;.*|\s*)$/i)
    if (bound && validTerrain(coords(bound[2]))) {
      const start = line.index + bound[1].length
      localBounds.set(key, { start, end: start + bound[2].length, rect: coords(bound[2]) })
    }
    const m = line[0].match(/^(\s*global_rect\s*=\s*)([^;]*?)(?:\s*;.*|\s*)$/i)
    if (!m) continue
    const info = settingsFor(cat, key)
    if (
      /^l\d+u(?:_|$)|underground/i.test(key) ||
      /^indoor/i.test(info.weathers) ||
      /^(true|1|on)$/i.test(info.underground)
    )
      continue
    const rect = coords(m[2])
    if (!validTerrain(rect)) continue
    check(!layers.some((l) => l.key === key), 'Повтор global_rect в [' + key + ']')
    const start = line.index + m[1].length
    layers.push({ key, texture: info.texture, rect, original: rect, start, end: start + m[2].length })
  }
  check(layers.length || active, 'В game_maps_single.ltx нет списка локаций.')
  for (const l of layers) {
    l.local = localBounds.get(l.key)
    l.shift = [0, 0]
  }
  return { bounds, layers, texture: global.texture }
}
function worldChanges(layers) {
  return layers.filter((l) => l.shift?.some(Boolean) || l.rect.some((v, i) => v !== l.original[i]))
}
function worldText(text, layers) {
  const edits = []
  for (const l of worldChanges(layers)) {
    if (l.rect.some((v, i) => v !== l.original[i])) edits.push(l)
    if (l.local && l.shift.some(Boolean)) {
      const rect = l.local.rect.map((v, i) => Number((v - l.shift[i % 2]).toFixed(8)))
      check(validTerrain(rect), 'Проверьте сдвиг меток')
      edits.push({ ...l.local, rect })
    }
  }
  for (const e of edits.sort((a, b) => b.start - a.start))
    text = text.slice(0, e.start) + e.rect.join(', ') + text.slice(e.end)
  return text
}
// Disable only the registration. Keep the section, textures and graph for existing references.
function removeWorldLevels(text, removed) {
  let inside = false
  return text.replace(/[^\r\n]+/g, (line) => {
    const code = line.split(';')[0].trim().toLowerCase()
    const header = code.match(/^\[([^\]]+)\]/)
    if (header) inside = header[1].trim() === 'level_maps_single'
    else if (inside && removed.has(code.split('=')[0].trim())) return '; ' + line
    return line
  })
}
function readWorldConfig(bytes) {
  let encoding = 'utf-8',
    text
  try {
    text = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    encoding = 'windows-1251'
    text = new TextDecoder(encoding).decode(bytes)
  }
  return { text, encoding, bytes }
}
const worldEditor = (() => {
  const panel = $('panel'),
    canvas = $('worldCanvas'),
    ctx = canvas.getContext('2d'),
    path = 'config/game_maps_single.ltx'
  let doc,
    current,
    gesture,
    history = [],
    zoom = 1,
    x = 0,
    y = 0,
    scale = 1,
    loading = false,
    writing = false,
    generation = 0
  const active = () => panel.classList.contains('world')
  const dirty = () => !!doc && worldChanges(doc.layers).length > 0
  const inputs = [...$('worldFields').querySelectorAll('input')]
  const note = (msg) => ($('worldNote').textContent = msg)
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
  const X = (n) => (n - x) * scale + canvas.clientWidth / 2
  const Y = (n) => (n - y) * scale + canvas.clientHeight / 2
  function draw() {
    if (!active() || !doc) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      d = devicePixelRatio
    if (!w || !h) return
    const [a, b, c, f] = doc.bounds
    scale = Math.min(w / (c - a), h / (f - b)) * zoom
    const limit = (v, min, max, len) =>
      len >= max - min ? (min + max) / 2 : clamp(v, min + len / 2, max - len / 2)
    x = limit(x, a, c, w / scale)
    y = limit(y, b, f, h / scale)
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d)
      canvas.height = Math.round(h * d)
    }
    ctx.setTransform(d, 0, 0, d, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (doc.image) ctx.drawImage(doc.image, X(a), Y(b), (c - a) * scale, (f - b) * scale)
    else {
      ctx.fillStyle = '#29362e'
      ctx.fillRect(X(a), Y(b), (c - a) * scale, (f - b) * scale)
      ctx.fillStyle = '#afc2a620'
      for (let i = a; i < c; i += Math.max(1, Math.ceil(40 / scale)))
        ctx.fillRect(X(i), Y(b), 1, (f - b) * scale)
      for (let i = b; i < f; i += Math.max(1, Math.ceil(40 / scale)))
        ctx.fillRect(X(a), Y(i), (c - a) * scale, 1)
    }
    for (const l of [...doc.layers.filter((l) => l !== current), current]) {
      if (!l || l.hidden || project.removedLevels.has(l.key)) continue
      const [left, top, right, bottom] = l.rect
      const u = X(left),
        v = Y(top),
        width = X(right) - u,
        height = Y(bottom) - v
      const selected = l === current
      if (l.image) ctx.drawImage(l.image, u, v, width, height)
      ctx.fillStyle = selected ? '#edab362e' : '#678b873d'
      ctx.fillRect(u, v, width, height)
      ctx.lineWidth = selected ? 2 : 1
      ctx.strokeStyle = selected ? '#ffbc49' : '#d6e7ceaa'
      ctx.strokeRect(u, v, width, height)
      if (selected)
        for (const i of [u, u + width])
          for (const j of [v, v + height]) {
            ctx.fillStyle = '#ffbc49'
            ctx.fillRect(i - 4, j - 4, 8, 8)
          }
      if (width > 45 && height > 20) {
        ctx.font = 'bold 12px sans-serif'
        ctx.textAlign = 'center'
        const size = Math.min(width - 4, ctx.measureText(l.label).width + 12)
        ctx.fillStyle = '#101610da'
        ctx.fillRect(u + (width - size) / 2, v + height / 2 - 10, size, 20)
        ctx.fillStyle = selected ? '#ffce76' : '#fff'
        ctx.fillText(l.label, u + width / 2, v + height / 2 + 4, size - 6)
      }
    }
    $('worldZoom').textContent = Math.round(zoom * 100) + '%'
  }
  function fit() {
    zoom = 1
    x = (doc.bounds[0] + doc.bounds[2]) / 2
    y = (doc.bounds[1] + doc.bounds[3]) / 2
    draw()
  }
  function update() {
    const changes = worldChanges(doc.layers)
    const available = doc.layers.filter((l) => !project.removedLevels.has(l.key))
    if (!available.includes(current)) current = available.find((l) => !l.hidden) || available[0]
    $('worldFields').hidden = !current
    $('dropLevel').disabled =
      !available.length &&
      !$('location').options.length &&
      !project.vertices?.some((k) => !project.removedLevels.has(k))
    for (const l of doc.layers) {
      l.button.parentElement.hidden = project.removedLevels.has(l.key)
      l.button.classList.toggle('on', l === current)
      l.button.textContent = l.label + (changes.includes(l) ? ' •' : '')
    }
    $('alignment').hidden = !current?.local
    if (current) {
      $('shiftX').value = current.shift[0]
      $('shiftZ').value = current.shift[1]
    }
    $('worldId').textContent = current?.key || ''
    $('worldId').title = current?.texture || ''
    current?.rect.forEach((v, i) => (inputs[i].value = v))
    $('worldUndo').disabled = !history.length && !historyStack.at(-1)?.level
    $('worldReset').disabled = !changes.includes(current)
    $('worldSave').disabled = !changes.length || writing
    $('worldSave').textContent =
      (local && directory ? 'Сохранить' : 'Скачать') + ' LTX' + (changes.length ? ' · ' + changes.length : '')
    $('worldMode').textContent = 'Глобальная карта' + (changes.length ? ' •' : '')
    draw()
  }
  function choose(l, center = false) {
    current = l
    l.hidden = false
    l.check.checked = true
    if (center) {
      x = (l.rect[0] + l.rect[2]) / 2
      y = (l.rect[1] + l.rect[3]) / 2
    }
    note(l.image ? '' : 'Нет миниатюры DDS · показаны границы')
    update()
  }
  function commit(before, shift = current.shift) {
    if (current.rect.some((v, i) => v !== before[i]) || current.shift.some((v, i) => v !== shift[i])) {
      history.push({ layer: current, before, shift })
      note('Изменения карты в памяти · нажмите «Сохранить LTX»')
    }
    update()
  }
  $('worldReset').onclick = () => {
    const before = current.rect
    current.rect = current.original
    const shift = current.shift
    current.shift = [0, 0]
    commit(before, shift)
  }
  for (const input of [$('shiftX'), $('shiftZ')])
    input.onchange = () => {
      const shift = current.shift
      const next = [$('shiftX').valueAsNumber, $('shiftZ').valueAsNumber]
      if (!next.every(Number.isFinite)) {
        update()
        return
      }
      current.shift = next
      commit(current.rect, shift)
    }
  $('worldUndo').onclick = () => {
    const action = history.pop()
    if (!action) {
      if (historyStack.at(-1)?.level) undoChange()
      return
    }
    action.layer.rect = action.before
    action.layer.shift = action.shift
    choose(action.layer, true)
  }
  for (const el of inputs)
    el.onchange = () => {
      const r = inputs.map((i) => i.valueAsNumber)
      if (!validTerrain(r) || !inside(r)) {
        note('Проверьте границы прямоугольника')
        update()
        return
      }
      const before = current.rect
      current.rect = r
      commit(before)
    }
  function inside([a, b, c, d]) {
    const [u, v, w, h] = doc.bounds
    return a >= u && b >= v && c <= w && d <= h
  }
  function hit(e) {
    const u = e.offsetX,
      v = e.offsetY
    if (current && !current.hidden) {
      for (const i of [0, 2])
        for (const j of [1, 3])
          if (Math.abs(u - X(current.rect[i])) <= 8 && Math.abs(v - Y(current.rect[j])) <= 8)
            return { layer: current, i, j, cursor: j - i === 1 ? 'nwse-resize' : 'nesw-resize' }
    }
    const layer = [current, ...doc.layers.slice().reverse()].find((l) => {
      if (!l || project.removedLevels.has(l.key)) return false
      const [a, b, c, d] = l.rect
      return !l.hidden && u >= X(a) && u <= X(c) && v >= Y(b) && v <= Y(d)
    })
    return { layer, cursor: layer ? 'move' : 'grab' }
  }
  canvas.onpointerdown = (e) => {
    if (!doc || writing || gesture || !e.isPrimary || e.button > 1) return
    const target = e.button === 1 ? {} : hit(e)
    if (target.layer) choose(target.layer)
    gesture = { ...target, id: e.pointerId, u: e.offsetX, v: e.offsetY, x, y, before: current?.rect }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (!doc) return
    const g = gesture
    if (!g) {
      canvas.style.cursor = hit(e).cursor
      return
    }
    if (e.pointerId !== g.id) return
    const dx = (e.offsetX - g.u) / scale,
      dy = (e.offsetY - g.v) / scale
    if (!g.layer) {
      x = g.x - dx
      y = g.y - dy
      draw()
      return
    }
    const [a, b, c, d] = doc.bounds,
      r = g.before.slice()
    if (g.i !== undefined) {
      const { i, j } = g
      r[i] = clamp(r[i] + dx, i ? r[0] + 0.01 : a, i ? c : r[2] - 0.01)
      r[j] = clamp(r[j] + dy, j === 3 ? r[1] + 0.01 : b, j === 3 ? d : r[3] - 0.01)
    } else {
      const mx = clamp(dx, a - r[0], c - r[2]),
        my = clamp(dy, b - r[1], d - r[3])
      r[0] += mx
      r[2] += mx
      r[1] += my
      r[3] += my
    }
    current.rect = r.map((n) => +n.toFixed(6))
    update()
  }
  canvas.onlostpointercapture = (e) => {
    if (gesture?.id !== e.pointerId) return
    const g = gesture
    gesture = null
    if (g.layer) commit(g.before)
  }
  canvas.onwheel = (e) => {
    if (!doc || gesture) return
    e.preventDefault()
    const old = zoom
    zoom = clamp(zoom * Math.exp(-e.deltaY * 0.0015), 1, 24)
    x += ((e.offsetX - canvas.clientWidth / 2) * (1 - old / zoom)) / scale
    y += ((e.offsetY - canvas.clientHeight / 2) * (1 - old / zoom)) / scale
    draw()
  }
  $('worldFit').onclick = () => {
    if (doc) fit()
  }
  new ResizeObserver(draw).observe(canvas)
  async function load() {
    if (loading) return
    const id = ++generation
    loading = true
    note('Чтение ' + path + '…')
    try {
      const bytes = new Uint8Array(await asset(path))
      if (id !== generation) return
      const { text, encoding } = readWorldConfig(bytes)
      const layout = worldLayout(text)
      doc = { ...layout, text, bytes, encoding }
      const list = $('worldList')
      list.replaceChildren()
      for (const l of doc.layers) {
        l.label = levelLabel(catalog, l.key)
        const row = document.createElement('div')
        l.check = document.createElement('input')
        l.check.type = 'checkbox'
        l.check.checked = true
        l.check.setAttribute('aria-label', 'Показать · ' + l.label)
        l.check.onchange = () => {
          l.hidden = !l.check.checked
          draw()
        }
        l.button = document.createElement('button')
        l.button.title = l.key
        l.button.onclick = () => choose(l, true)
        row.append(l.check, l.button)
        list.append(row)
      }
      $('worldFields').hidden = false
      current = doc.layers.find((l) => l.key === $('location').value) || doc.layers[0]
      fit()
      update()
      note('Загрузка текстур…')
      for (const l of [doc, ...doc.layers]) {
        if (id !== generation) return
        for (const name of mapTextures(l.key, l.texture)) {
          try {
            const image = await cachedResource(name, (b) => dds(b, true))
            if (id !== generation) return
            l.image = image
            draw()
            break
          } catch {
            if (id !== generation) return
          }
        }
      }
      if (!dirty() && !project.removedLevels.size) {
        const count = doc.layers.filter((l) => l.image).length
        note(
          (doc.image ? 'Фон DDS' : 'Нет фоновой DDS · сетка') + ' · карты ' + count + '/' + doc.layers.length,
        )
      }
    } catch (e) {
      if (id === generation) note(e.message)
    } finally {
      if (id === generation) loading = false
    }
  }
  $('worldSave').onclick = async () => {
    if (!dirty() || writing || gesture) return
    writing = true
    const dir = local && directory
    document.querySelector('.shell').inert = true
    try {
      const text = worldText(doc.text, doc.layers)
      const { layers } = worldLayout(text)
      check(layers.length === doc.layers.length, 'Не удалось проверить расположение локаций')
      const bytes = NpcXml.encode(text, doc.encoding)
      if (dir) {
        await allow(dir, 'readwrite')
        const folder = await child(dir, 'config', true),
          file = await child(folder, 'game_maps_single.ltx')
        const conflict = 'Файл изменён извне. Откройте проект заново.'
        await verify(file, doc.bytes, conflict)
        await writeChecked(await folder.getFileHandle(file.name + '.bak', { create: true }), doc.bytes)
        await verify(file, doc.bytes, conflict)
        await writeChecked(file, bytes)
      } else {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(new Blob([bytes]))
        link.download = 'game_maps_single.ltx'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      }
      doc.text = text
      doc.bytes = bytes
      doc.layers.forEach((l, i) => {
        if (l.shift.some(Boolean) && dir) {
          const rect = layers[i].local.rect
          const info = catalog.maps.get(l.key)
          if (info) info.rect = rect
          if ($('location').value === l.key) {
            terrainRect = bounds = rect
            draw()
          }
        }
        Object.assign(l, layers[i])
      })
      history = []
      note(dir ? 'Сохранено · резервная копия .bak' : 'Скачано · замените файл в config')
    } catch (e) {
      note(e.message)
    } finally {
      document.querySelector('.shell').inert = false
      writing = false
      if (doc) update()
    }
  }
  function leave() {
    panel.classList.remove('world')
    $('worldMode').classList.remove('on')
    $('mapMode').classList.toggle('on', graphical && $('flight').hidden)
  }
  $('worldMode').onclick = () => {
    if (active() && doc) return
    if (!graphical) $('mapMode').click()
    if (!graphical) return
    $('flight').dispatchEvent(new Event('leaveScene'))
    cancelPlacement()
    panel.classList.add('world')
    $('worldMode').classList.add('on')
    $('mapMode').classList.remove('on')
    if (doc) update()
    else load()
  }
  $('flightOpen').addEventListener('click', leave, true)
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        !active() ||
        $('workspace').hidden ||
        document.querySelector('dialog[open]') ||
        e.target.matches('input,textarea')
      )
        return
      if (e.key === 'Delete' || ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ')) {
        e.stopImmediatePropagation()
        e.preventDefault()
        if (e.key !== 'Delete' && !gesture && !writing) $('worldUndo').click()
      }
    },
    true,
  )
  function reset() {
    leave()
    generation++
    doc = current = gesture = null
    history = []
    loading = false
    $('worldMode').textContent = 'Глобальная карта'
    $('alignment').hidden = true
    $('worldFields').hidden = true
    $('worldList').replaceChildren()
    $('worldSave').disabled = $('worldUndo').disabled = $('worldReset').disabled = true
    canvas.width = 0
  }
  function refresh(restore) {
    const wasOpen = active()
    showTab('alife', wasOpen)
    if (doc && restore) current = doc.layers.find((l) => l.key === restore) || current
    if (wasOpen) {
      $('mapMode').classList.remove('on')
    }
    if (doc) update()
    if (wasOpen)
      note(
        project.removedLevels.size
          ? 'Удаление в черновике · Ctrl+Z для отмены. Скомпилируйте all.spawn для сохранения.'
          : '',
      )
  }
  async function removalPatch() {
    if (!project.removedLevels.size) return null
    check(!writing && !dirty(), 'Сначала сохраните расположение карт.')
    let source = doc
    if (!source) {
      try {
        source = readWorldConfig(new Uint8Array(await asset(path)))
      } catch (e) {
        if (e.name === 'NotFoundError') return null
        throw e
      }
    }
    const text = removeWorldLevels(source.text, project.removedLevels)
    if (text === source.text) return null
    const layout = worldLayout(text)
    return { path, expected: source.bytes, bytes: NpcXml.encode(text, source.encoding), text, layout }
  }
  function saved(patch) {
    if (!doc || !patch) return
    const next = new Map(patch.layout.layers.map((l) => [l.key, l]))
    doc.layers = doc.layers.filter((l) => {
      if (!next.has(l.key)) {
        l.button.parentElement.remove()
        return false
      }
      Object.assign(l, next.get(l.key))
      return true
    })
    doc.text = patch.text
    doc.bytes = patch.bytes
    history = []
  }
  return {
    refresh,
    removalPatch,
    saved,
    available: () => doc?.layers.filter((l) => !project.removedLevels.has(l.key)) || [],
    leave,
    reset,
    dirty,
    selectedLevel: () => current?.key,
    writing: () => writing,
  }
})()
