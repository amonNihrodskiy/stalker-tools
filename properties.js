// Only an explicit health edit should synchronize the two spawn packet values.
function creatureHealth(input, v, restored, human) {
  const box = document.createElement('div')
  box.className = 'creatureHealth'
  const field = input.parentElement
  field.replaceWith(box)
  field.firstChild.textContent = 'Здоровье'
  input.inputMode = 'decimal'
  box.innerHTML = '<div class="healthChoices"></div><small></small><input type="hidden" name="_healthEdited">'
  const choices = box.firstChild,
    note = box.querySelector('small'),
    edited = box.lastChild
  edited.value = restored._healthEdited || ''
  box.prepend(field)
  function update() {
    for (const btn of choices.children)
      btn.setAttribute(
        'aria-pressed',
        Math.fround(Number(input.value.replace(',', '.'))) === Math.fround(Number(btn.value)) &&
          input.value.trim() !== '',
      )
    note.textContent =
      (!edited.value && +v.health !== +v['upd:health']
        ? 'В пакете обновления — ' + v['upd:health'] + '. '
        : '') +
      (human
        ? '«Ранен» задаёт 0,1 здоровья. Поза и просьба об аптечке зависят от логики НПС.'
        : 'Можно ввести точное значение здоровья.')
  }
  for (const [value, label] of [
    ['1', 'Жив'],
    ['0.1', 'Ранен'],
    ['0', 'Мёртв'],
  ]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.value = value
    button.textContent = label
    button.title = 'Здоровье · ' + value
    button.onclick = () => {
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    choices.append(button)
  }
  input.oninput = () => {
    edited.value = '1'
    update()
  }
  update()
  return (changes) => syncCreatureHealth(changes, input.value, edited.value)
}
function syncCreatureHealth(changes, raw, edited) {
  if (!edited && !Object.hasOwn(changes, 'health')) return
  const value = raw.trim().replace(',', '.')
  check(value && Number.isFinite(Number(value)), 'Введите число в поле «Здоровье»')
  changes.health = changes['upd:health'] = value
}

function propertyLayout(it, controls, restored) {
  const { r, v } = it,
    form = $('fields'),
    tabs = $('propTabs')
  tabs.replaceChildren()
  const kind = $('objectKind')
  const icon = sectionBadge({ index: it.kind, sign: it.anomaly })
  kind.replaceChildren(icon, it.anomaly ? anomalyLabel(r.cls).label : kinds[it.kind][0])
  const model = controls.get('visual_name')?.input,
    profile = controls.get('character_profile')?.input
  function info() {
    const data = { ...v, visual_name: model?.value, character_profile: profile?.value }
    displayInfo(r, data)
    const faction = $('objectFaction')
    faction.textContent = ''
    if (it.kind === 0) {
      const meta = metadata(r, data)
      faction.textContent = factionLabel({ ...it, meta, v: data }, catalog)
      faction.title = meta.factionSource || ''
    }
  }
  $('preview').hidden = $('mesh').hidden = true
  $('modelNote').textContent = ''
  function preview() {
    info()
    if (model?.value && !/brkbl#\d+/i.test(model.value)) showModel(model.value)
  }
  function chooser(input, title) {
    const wrap = input.parentElement
    wrap.hidden = true
    const area = document.createElement('div')
    area.className = 'propertyChoice'
    area.dataset.field = input.name
    const label = document.createElement('strong')
    label.textContent = title
    area.append(label)
    wrap.after(area)
    return area
  }
  if (profile && !profile.readOnly) {
    const area = chooser(profile, 'Профиль персонажа')
    const row = document.createElement('div')
    row.className = 'modelPick'
    const file = document.createElement('select'),
      browse = document.createElement('button')
    file.setAttribute('aria-label', 'Категория профилей')
    browse.type = 'button'
    browse.setAttribute('aria-label', 'Выбрать профиль')
    row.append(file, browse)
    area.append(row)
    profileSelector(projectOptions().profiles, profile, file, browse)
    profile.onchange()
    profile.addEventListener('change', info)
  }
  if (model && !model.readOnly) {
    modelSelector(chooser(model, 'Модель'), model)
    model.addEventListener('change', preview)
  }
  const panels = new Map()
  const names = {
    main: 'Основное',
    shape: 'Фигуры',
    dest: 'Переход',
    coords: 'Координаты',
    logic: 'Логика',
    spawn: 'Спавн',
    spot: 'Метка КПК',
    extra: 'Технические',
  }
  for (const [key, name] of Object.entries(names)) {
    const panel = document.createElement('div')
    panel.className = 'propPanel'
    panel.setAttribute('aria-label', name)
    panels.set(key, panel)
  }
  for (const node of [...form.children]) {
    const key = node.dataset.field || ''
    const panel = key.startsWith('shape')
      ? 'shape'
      : key === 'silent_mode' || key.startsWith('dest_') || node.id === 'editDestination'
        ? 'dest'
        : ['direction', 'position'].includes(key)
          ? 'coords'
          : ['game_vertex_id', 'level_vertex_id', 'story_id', 'distance', 'object_flags'].includes(key)
            ? 'extra'
            : !key || node.matches('label:has(textarea)')
              ? 'spawn'
              : 'main'
    panels.get(panel).append(node)
  }
  if (r.fields.has('custom_data') && r.cls !== 'actor') {
    const host = lv(panels.get('logic'), 'div', 'Загрузка сценариев…', 'lvHost')
    host.load = () => {
      host.load = null
      mountLogic(host, it).catch((e) => (host.textContent = e.message))
    }
  }
  if (it.anomaly === 'teleport' && !/^zone_teleport_out/.test(r.cls)) {
    const choose = document.createElement('button')
    choose.type = 'button'
    choose.id = 'chooseTeleport'
    choose.textContent = 'Выбрать точку телепортации'
    choose.onclick = () => openTeleport(it)
    panels.get('main').prepend(choose)
  }
  const silent = controls.get('silent_mode')?.input
  if (silent && !silent.readOnly && ['0', '1'].includes(silent.value)) {
    const select = document.createElement('select')
    select.add(new Option('Спросить игрока', '0'))
    select.add(new Option('Перейти сразу', '1'))
    select.value = silent.value
    select.onchange = () => {
      silent.value = select.value
    }
    silent.type = 'hidden'
    silent.after(select)
  }
  const condition = controls.get('condition')?.input
  if (condition && !condition.readOnly) {
    const slider = document.createElement('input')
    slider.type = 'range'
    slider.setAttribute('aria-label', 'Состояние в процентах')
    const label = condition.parentElement.firstChild
    const refresh = () => {
      slider.value = Number(condition.value) * 100
      label.textContent = 'Состояние · ' + slider.value + ' %'
    }
    slider.oninput = () => {
      condition.value = String(slider.value / 100)
      refresh()
    }
    condition.oninput = refresh
    condition.after(slider)
    refresh()
  }
  shapeDimensions(it, controls)
  const summary = document.createElement('div')
  summary.id = 'propSummary'
  $('objectCard').querySelector('#propSummary')?.remove()
  $('objectCard').append(summary)
  if (!isEntryZone(r)) {
    lv(summary, 'strong', $('location').selectedOptions[0]?.text || '')
    const coordinates = lv(summary, 'div')
    for (const [i, value] of it.xyz.entries()) lv(coordinates, 'span', 'XYZ'[i] + ' ' + value.toFixed(2))
  } else {
    for (const key of (v.shapes || '').split(',').filter(Boolean)) {
      const type = controls.get(key + ':type').input
      const group = document.createElement('div')
      group.className = 'zoneTypeButtons'
      if (v.shapes.includes(',')) lv(summary, 'strong', 'Фигура ' + (Number(key.slice(5)) + 1))
      for (const option of $('newShape').querySelectorAll('input')) {
        const b = lvButton(group, '', () => {
          type.value = option.value
          refresh()
          type.dispatchEvent(new Event('input', { bubbles: true }))
        })
        b.value = option.value
        b.append(option.nextElementSibling.cloneNode(true), option.parentElement.textContent.trim())
      }
      function refresh() {
        for (const b of group.children) b.setAttribute('aria-pressed', String(b.value === type.value))
        type.refreshDimensions()
      }
      refresh()
      summary.append(group)
    }
  }
  if (storyTargetKind(it.kind) && r.fields.has('story_id')) {
    const sid = +v.story_id
    const pending = project.spotEdits.get(r.id)
    const assigned = ![4294967295, 65535].includes(sid)
    if (assigned) {
      lv(summary, 'p', 'Story ID · ' + sid)
      const title = pending?.title || catalog.spots?.labels?.get(sid)
      if (title) lv(summary, 'strong', title)
    }
    if (!assigned || (!pending && !catalog.spots?.ids?.has(sid))) {
      summary.readStory = storyRequest(summary)
      summary.oninput = () => form.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  if (v.shapes && !model) zoneSketch(it, controls, panels.get('shape'), summary)
  if (canSetSpot(r)) spotPanel(it, panels.get('spot'), restored, controls, panels.get('dest'))
  const health = controls.get('health')?.input
  const sync =
    health && !health.readOnly && [0, 13].includes(it.kind) && v['upd:health'] !== undefined
      ? creatureHealth(health, v, restored, it.kind === 0)
      : null
  const current = document.createElement('input')
  current.type = 'hidden'
  current.name = '_panel'
  form.append(current)
  function activate(key) {
    current.value = key
    if (key === 'logic') panels.get(key).firstChild?.load?.()
    for (const b of tabs.children) b.setAttribute('aria-pressed', b.value === key)
    for (const [id, panel] of panels) panel.hidden = id !== key
    form.scrollTop = 0
  }
  for (const [key, panel] of panels) {
    if (!panel.childElementCount) continue
    form.append(panel)
    const tab = document.createElement('button')
    tab.type = 'button'
    tab.value = key
    tab.textContent = names[key]
    tab.onclick = () => activate(key)
    tabs.append(tab)
  }
  activate(panels.get(restored._panel)?.childElementCount ? restored._panel : 'main')
  preview()
  return sync
}

function shapeDimensions(it, controls) {
  for (const key of (it.v.shapes || '').split(',').filter(Boolean)) {
    const type = controls.get(key + ':type')?.input
    if (!type) continue
    const heading = document.createElement('strong')
    heading.className = 'shapeHeading'
    heading.textContent =
      'Фигура ' + (Number(key.slice(5)) + 1) + ' · ' + (type.value === 'box' ? 'Параллелепипед' : 'Сфера')
    type.parentElement.hidden = true
    type.parentElement.after(heading)
    if (type.value !== 'box' && !isEntryZone(it.r)) continue
    const dimensions = document.createElement('div')
    dimensions.className = 'xyz'
    const advanced = document.createElement('details')
    advanced.className = 'shapeVectors'
    advanced.innerHTML = '<summary>Векторы локальных осей</summary>'
    heading.after(dimensions, advanced)
    type.refreshDimensions = () => {
      const box = type.value === 'box'
      dimensions.hidden = advanced.hidden = !box
      for (const input of dimensions.querySelectorAll('input')) input.disabled = !box
      const radius = controls.get(key + ':radius')?.input
      if (radius) radius.parentElement.hidden = box
      heading.textContent =
        'Фигура ' + (Number(key.slice(5)) + 1) + ' · ' + (box ? 'Параллелепипед' : 'Сфера')
    }
    const multiplier = it.meta.sign === 'ladder' ? 2 : 1
    for (const [axis, label] of Object.entries({ x: 'Ширина', y: 'Высота', z: 'Длина' })) {
      const values = [...'XYZ'].map((k) => controls.get(key + ':axis_' + axis + '_' + k).input)
      const row = values[0].closest('.xyz')
      advanced.append(row)
      const field = document.createElement('label')
      const size = document.createElement('input')
      size.inputMode = 'decimal'
      field.append(label + ' · ' + axis.toUpperCase() + ' · м', size)
      dimensions.append(field)
      const read = () => values.map((input) => Number(input.value))
      function refresh() {
        const length = Math.hypot(...read()) * multiplier
        size.value = Number.isFinite(length) ? String(+length.toPrecision(7)) : ''
        size.disabled = !length || values.some((input) => input.readOnly)
        size.setCustomValidity('')
      }
      refresh()
      for (const input of values) input.addEventListener('input', refresh)
      size.oninput = () => {
        const n = Number(size.value.trim().replace(',', '.'))
        const direction = read()
        const ratio = n / (multiplier * Math.hypot(...direction))
        if (!(ratio > 0 && Number.isFinite(ratio))) {
          size.setCustomValidity('Введите размер больше нуля')
          return
        }
        size.setCustomValidity('')
        values.forEach((input, i) => (input.value = String(direction[i] * ratio)))
      }
      size.oninvalid = () => document.querySelector('#propTabs [value="shape"]').click()
    }
  }
}

// Orthographic sketch in local coordinates. Use the same vectors as the LTX writer.
function zoneSketch(it, controls, panel, host) {
  const canvas = document.createElement('canvas')
  canvas.width = 560
  canvas.height = 340
  canvas.className = 'zoneSketch'
  canvas.setAttribute('aria-label', 'Фигуры зоны в локальных координатах')
  host.prepend(canvas)
  const g = canvas.getContext('2d')
  const vector = (key) => [...'XYZ'].map((axis) => Number(controls.get(key + '_' + axis).input.value))
  const project = ([x, y, z]) => [(x - z) * Math.SQRT1_2, (x + z - 2 * y) / Math.sqrt(6)]
  function draw() {
    const paths = []
    let extentX = 0,
      extentY = 0
    for (const key of it.v.shapes.split(',').filter(Boolean)) {
      const center = vector(key + ':offset')
      if (controls.get(key + ':type').input.value === 'sphere') {
        const [x, y] = project(center),
          radius = Math.abs(Number(controls.get(key + ':radius').input.value))
        extentX = Math.max(extentX, Math.abs(x) + radius)
        extentY = Math.max(extentY, Math.abs(y) + radius)
        paths.push((scale) => {
          g.beginPath()
          g.arc(x * scale, y * scale, radius * scale, 0, Math.PI * 2)
          g.fill()
          g.stroke()
        })
      } else {
        const axes = [...'xyz'].map((axis) => vector(key + ':axis_' + axis))
        const corners = []
        for (let n = 0; n < 8; n++) {
          const point = center.slice()
          axes.forEach((axis, j) =>
            axis.forEach(
              (value, i) =>
                (point[i] += value * (n & (1 << j) ? 1 : -1) * (it.meta.sign === 'ladder' ? 1 : 0.5)),
            ),
          )
          const [x, y] = project(point)
          corners.push([x, y])
          extentX = Math.max(extentX, Math.abs(x))
          extentY = Math.max(extentY, Math.abs(y))
        }
        paths.push((scale) => {
          for (const face of [
            [0, 1, 3, 2],
            [4, 5, 7, 6],
            [0, 1, 5, 4],
            [2, 3, 7, 6],
            [0, 2, 6, 4],
            [1, 3, 7, 5],
          ]) {
            g.beginPath()
            for (const n of face) g.lineTo(corners[n][0] * scale, corners[n][1] * scale)
            g.closePath()
            g.fill()
            g.stroke()
          }
        })
      }
    }
    g.clearRect(0, 0, 560, 340)
    const scale = Math.min(245 / extentX, 142 / extentY)
    if (!Number.isFinite(scale) || !scale) return
    g.save()
    g.translate(280, 170)
    g.lineWidth = 2
    g.strokeStyle = kinds[it.kind][1]
    g.fillStyle = g.strokeStyle + '18'
    for (const path of paths) path(scale)
    g.restore()
  }
  panel.addEventListener('input', draw)
  draw()
}
