// xr_box checks ordinary items per attempt, but ammo once for the whole batch.
function boxCommunity(text) {
  if (/^[ \t]*items[ \t]*=[ \t]*[^;\s/]/im.test(text)) return ''
  return text.match(/^[ \t]*community[ \t]*=[ \t]*([\w.-]+)/im)?.[1].toLowerCase() || ''
}
function boxLootModel(docs, community, level) {
  const cat = { sections: new Map() },
    owners = new Map()
  for (const doc of docs.values()) {
    readLtx(cat, doc.text)
    for (const s of doc.sections) owners.set(s.name.toLowerCase(), doc)
  }
  const difficulties = [0, 1, 2, 3].map((i) => 'item_count_' + i)
  for (const key of [community, ...difficulties]) check(owners.has(key), 'Не найдена таблица [' + key + ']')
  const location = owners.has(level) ? level : 'default'
  check(owners.has(location), 'Нет множителей для ' + level)
  const items = settingsFor(cat, community),
    counts = difficulties.map((key) => settingsFor(cat, key)),
    multipliers = settingsFor(cat, location),
    ammo = settingsFor(cat, 'ammo_sections')
  const cards = new Map()
  function card(id) {
    if (cards.has(id)) return cards.get(id)
    const ranges = counts.map((table) => {
      const parts = (table[id] ?? '1').split(',').map(Number)
      return [parts[0], parts[1] ?? parts[0]]
    })
    const chance = Number((Number(items[id] || 0) * 100).toFixed(6))
    const multiplier = Number(multipliers[id] || 0)
    const row = { id, chance, multiplier, ranges, ammo: Object.hasOwn(ammo, id), added: false }
    row.before = JSON.stringify(row)
    cards.set(id, row)
    return row
  }
  for (const id of Object.keys(items)) if (Number(items[id]) > 0) card(id)
  function add(id) {
    const row = card(id)
    row.added = true
    if (/^ammo_/.test(id)) row.ammo = true
    if (!(row.chance >= 1)) row.chance = 10
    if (!row.multiplier) row.multiplier = 1
    return row
  }
  const changed = () => [...cards.values()].filter(({ before, ...row }) => before !== JSON.stringify(row))
  function prepare() {
    const edits = new Map()
    function edit(key) {
      const source = owners.get(key)
      check(source, 'Нет секции [' + key + ']')
      if (!edits.has(source.path)) edits.set(source.path, logicDocument(source.text, source.path))
      const doc = edits.get(source.path)
      return [doc, doc.sections.find((s) => s.name.toLowerCase() === key)]
    }
    function set(section, key, value) {
      const [, s] = edit(section)
      const fields = s.fields.filter((f) => f.key.toLowerCase() === key)
      check(fields.length <= 1, 'Повторяется ' + key + ' в [' + section + ']')
      if (fields.length) fields[0].value = String(value)
      else s.fields.push({ key, value: String(value) })
    }
    for (const row of changed()) {
      const { id, chance, multiplier, ranges, added } = row
      const old = JSON.parse(row.before)
      if (added && chance === 0) continue
      check(/^[\w.-]+$/.test(id), 'Некорректная секция предмета')
      check(Number.isFinite(chance) && chance >= 0 && chance <= 100, 'Шанс должен быть от 0 до 100% · ' + id)
      if (chance !== old.chance) set(community, id, Number((chance / 100).toFixed(8)))
      if (!chance) continue
      check(Number.isFinite(multiplier) && multiplier >= 0, 'Проверьте множитель · ' + id)
      if (multiplier !== old.multiplier) set(location, id, multiplier)
      for (const [i, [min, max]] of ranges.entries()) {
        check(
          Number.isInteger(min) &&
            Number.isInteger(max) &&
            min >= 0 &&
            max >= min &&
            max * multiplier <= 65535,
          'Проверьте количество · ' + id + ' · ' + boxDifficulty[i],
        )
        if (
          counts[i][id] == null ||
          (i > 0 &&
            ranges[0].join() !== old.ranges[0].join() &&
            !Object.hasOwn(cat.sections.get(difficulties[i]).props, id)) ||
          min !== old.ranges[i][0] ||
          max !== old.ranges[i][1]
        )
          set(difficulties[i], id, min === max ? min : min + ', ' + max)
      }
      if (added && row.ammo && !Object.hasOwn(ammo, id)) {
        const [, s] = edit('ammo_sections')
        s.fields.push({ key: id, bare: true })
      }
    }
    const updates = []
    for (const [key, doc] of edits) {
      const text = doc.serialize()
      if (text === doc.text) continue
      const old = project.logicFiles.get(key)
      check((old?.text ?? docs.get(key).text) === doc.text, 'Заново откройте свойства · ' + key)
      updates.push({ key, old, next: { base: old?.base ?? doc.text, text } })
    }
    return updates
  }
  return { cards, add, location, changed, prepare }
}
const boxDifficulty = ['Новичок', 'Сталкер', 'Ветеран', 'Мастер']

// [spawn] is evaluated by ALife for each individual item. Preserve weapon
// attachments, condition and comments when changing counts or probabilities.
function stashRows(text) {
  const rows = []
  text.split('\n').forEach((line, i) => {
    const m = line.match(/^(\s*)([\w.-]+)(?:\s*=\s*(.*?))?(\s*(?:;|\/\/).*)?\s*$/)
    if (!m) return
    const parts = (m[3] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const count = /^\d+$/.test(parts[0]) ? +parts.shift() || 1 : 1
    const prob = parts.find((s) => /^prob\s*=/i.test(s))
    const chance = prob ? Number((Number(prob.split('=')[1]) * 100).toFixed(6)) : 100
    rows.push({
      id: m[2],
      count,
      chance: chance || 100,
      extra: parts.filter((s) => s !== prob),
      indent: m[1],
      comment: m[4] || '',
      i,
    })
  })
  return rows
}
function stashLine(row) {
  const values = [row.count, ...row.extra]
  if (row.chance < 100) values.push('prob=' + Number((row.chance / 100).toFixed(8)))
  return row.indent + row.id + ' = ' + values.join(', ') + row.comment
}
function boxList(text, group, stacks) {
  const lines = []
  for (const raw of text.split('\n')) {
    if (!/^\s*(items|community)\s*=/i.test(raw)) {
      lines.push(raw)
      continue
    }
    const comment = raw.match(/(?:;|\/\/).*/)?.[0]
    if (comment) lines.push(comment)
  }
  if (group) lines.push('community = ' + group)
  else if (stacks.size) lines.push('items = ' + [...stacks].map(([id, n]) => id + ', ' + n).join(', '))
  return lines.join('\n').trim()
}
function boxPicture(node, id) {
  const { sprite, title } = metadata({ cls: id, fields: new Map() })
  const image = lv(node, 'div', '', 'boxPicture')
  if (sprite) placeIcon(sprite, image)
  else image.textContent = '◇'
  lv(node, 'strong', title || id)
  node.title = id
}
function boxPicker(body, exclude, addItem) {
  const add = lvButton(body, '+ Добавить предмет', () => {
    add.hidden = true
    const pick = lv(body, 'div', '', 'boxBody')
    const search = lv(pick, 'input')
    search.type = 'search'
    search.placeholder = 'Название или секция'
    lvButton(pick, 'Закрыть', () => {
      pick.remove()
      add.hidden = false
    })
    const choices = lv(pick, 'div', '', 'boxCards')
    const options = inventoryOptions().filter((o) => !exclude(o.cls.toLowerCase()))
    function filter() {
      choices.replaceChildren()
      const q = search.value.trim().toLowerCase()
      for (const { cls, title } of options) {
        if (!(cls + ' ' + title).toLowerCase().includes(q)) continue
        const b = lvButton(choices, '', () => addItem(cls.toLowerCase()))
        boxPicture(b, cls)
        lv(b, 'small', cls)
      }
      if (!choices.children.length) lv(choices, 'small', 'Нет подходящих предметов')
    }
    search.oninput = filter
    search.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        choices.querySelector('button')?.click()
      }
    }
    filter()
    search.focus()
  })
}
function boxNumber(parent, label, value, min, max, onChange, step = 1) {
  const n = lv(parent, 'input')
  n.type = 'number'
  n.min = min
  n.max = max
  n.step = step
  n.value = value
  n.required = true
  n.title = label
  n.setAttribute('aria-label', label + ' · ' + parent.closest('.boxCard').title)
  n.oninput = () => {
    if (n.validity.valid) onChange(n.valueAsNumber)
  }
  return n
}
function boxStepper(card, label, value, min, max, onChange) {
  const bar = lv(card, 'div', '', 'boxRange boxChance')
  lv(bar, 'small', label)
  const minus = lvButton(bar, '−', () => adjust(-1))
  const n = boxNumber(bar, label, value, min, max, onChange, label === 'Шанс' ? 'any' : 1)
  const plus = lvButton(bar, '+', () => adjust(1))
  minus.title = 'Уменьшить · ' + label
  plus.title = 'Увеличить · ' + label
  function adjust(delta) {
    n.value = Math.min(max, Math.max(min, Number((+n.value + delta).toFixed(6))))
    n.dispatchEvent(new Event('input', { bubbles: true }))
  }
  if (label === 'Шанс') bar.append('%')
  return n
}
const boxPresets = {
  big_box_generic: 'Большой ящик',
  big_box_dungeons: 'Подземелья',
  big_box_arsenal: 'Арсенал',
  small_box_generic: 'Малый ящик',
  small_box_ussr: 'Советский',
  small_box_nato: 'НАТО',
  small_box_army: 'Армейский',
  small_box_science: 'Научный',
}
function mountBoxLoot(input, stash) {
  const editor = input.parentElement
  const panel = document.createElement('section')
  panel.className = 'inventory boxLoot'
  editor.replaceWith(panel)
  const modes = lv(panel, 'div', '', 'boxModes')
  const host = lv(panel, 'div')
  const raw = lvButton(panel, 'Изменить LTX', () => {
    editor.hidden = !editor.hidden
    raw.textContent = editor.hidden ? 'Изменить LTX' : 'Скрыть LTX'
  })
  editor.hidden = true
  panel.append(editor)
  const level = $('location').value.toLowerCase()
  let mode,
    group,
    stacks,
    model,
    difficulty = 1,
    loading,
    epoch = 0
  const savedChances = new Map()
  const fixed = lvButton(modes, 'Фиксированный', () => switchMode('fixed'))
  const random = lvButton(modes, 'Случайный', () => switchMode('random'))
  function notify() {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  function reset() {
    savedChances.clear()
    stacks = inventoryItems('drop_box', input.value)
    group = boxCommunity(input.value)
    mode = stash
      ? stashRows(input.value).some((r) => r.chance < 100)
        ? 'random'
        : 'fixed'
      : group
        ? 'random'
        : 'fixed'
    model = null
    render()
  }
  function switchMode(next) {
    if (next === mode) return
    mode = next
    if (stash) {
      const lines = input.value.split('\n')
      for (const row of stashRows(input.value)) {
        if (mode === 'fixed') savedChances.set(row.i, row.chance)
        row.chance = mode === 'fixed' ? 100 : (savedChances.get(row.i) ?? 25)
        lines[row.i] = stashLine(row)
      }
      input.value = lines.join('\n')
    } else if (mode === 'fixed' || group)
      input.value = boxList(input.value, mode === 'random' ? group : '', stacks)
    render()
    notify()
  }
  function render() {
    const seq = ++epoch
    host.replaceChildren()
    fixed.setAttribute('aria-pressed', mode === 'fixed')
    random.setAttribute('aria-pressed', mode === 'random')
    if (stash || mode === 'fixed') {
      direct()
      return
    }
    const groups = lv(host, 'details')
    groups.open = !group
    lv(groups, 'summary', group ? 'Набор · ' + (boxPresets[group] || group) : 'Выберите набор добычи')
    const choices = lv(groups, 'div', 'Чтение таблиц…', 'boxPresets')
    loading ??= (async () => {
      const docs = new Map(),
        errors = new Set()
      await logicTree('config/misc/ph_box_generic.ltx', docs, errors)
      check(!errors.size, [...errors].join(' · '))
      return docs
    })()
    loading
      .then((docs) => {
        if (seq !== epoch || !panel.isConnected) return
        choices.replaceChildren()
        const names = new Set([...docs.values()].flatMap((d) => d.sections.map((s) => s.name.toLowerCase())))
        for (const [key, title] of Object.entries(boxPresets)) {
          if (!names.has(key)) continue
          const btn = lvButton(choices, title, () => {
            if (model?.changed().length && group !== key) {
              $('propError').textContent = 'Примените изменения набора перед сменой группы.'
              return
            }
            if (group !== key) model = null
            group = key
            input.value = boxList(input.value, group, stacks)
            render()
            notify()
          })
          btn.setAttribute('aria-pressed', key === group)
          lv(btn, 'small', key)
        }
        if (!choices.children.length) choices.textContent = 'Нет стандартных наборов в конфигурации'
        if (!group) return
        model ??= boxLootModel(docs, group, level)
        drawGroup()
      })
      .catch((e) => {
        if (seq === epoch) lv(host, 'small', e.message)
      })
  }
  function direct() {
    const body = lv(host, 'div', '', 'boxBody')
    lv(
      body,
      'small',
      mode === 'random'
        ? 'Шанс проверяется для каждой штуки отдельно. Только для этого тайника.'
        : 'Только для этого объекта. Все указанные предметы появятся гарантированно.',
    )
    const cards = lv(body, 'div', '', 'boxCards')
    const rows = stash ? stashRows(input.value) : [...stacks].map(([id, count]) => ({ id, count }))
    function save(row, remove = false) {
      if (stash) {
        const lines = input.value.split('\n')
        const at = row.i ?? (input.value ? lines.length : 0)
        lines[at] = remove ? row.comment : stashLine(row)
        input.value = lines.join('\n')
      } else {
        if (remove) stacks.delete(row.id)
        else stacks.set(row.id, row.count)
        input.value = boxList(input.value, '', stacks)
      }
      notify()
    }
    for (const row of rows) {
      const card = lv(cards, 'div', '', 'boxCard')
      boxPicture(card, row.id)
      const del = lvButton(card, '×', () => {
        save(row, true)
        render()
      })
      del.className = 'boxDelete'
      del.title = 'Убрать предмет'
      boxStepper(card, 'Кол-во', row.count, 1, 65535, (n) => {
        row.count = n
        save(row)
      })
      if (mode === 'random') {
        card.style.setProperty('--chance', row.chance + '%')
        boxStepper(card, 'Шанс', row.chance, 0.000001, 100, (n) => {
          row.chance = n
          card.style.setProperty('--chance', n + '%')
          save(row)
        })
      }
    }
    if (!rows.length) lv(body, 'small', 'Добавьте первый предмет и задайте количество.')
    boxPicker(
      body,
      (id) => rows.some((r) => r.id.toLowerCase() === id),
      (id) => {
        save({ id, count: 1, chance: mode === 'random' ? 25 : 100, extra: [], comment: '', indent: '' })
        render()
        focusLast()
      },
    )
  }
  function focusLast() {
    const n = host.querySelector('.boxCard:last-child input')
    n?.focus()
    n?.select()
  }
  function drawGroup() {
    const body = lv(host, 'div', '', 'boxBody')
    lv(
      body,
      'small',
      'Шанс общий для набора и его наследников. Количество общее для всех ящиков на выбранной сложности.',
    )
    const bar = lv(body, 'div', '', 'boxModes')
    boxDifficulty.forEach((name, i) => {
      const button = lvButton(bar, name, () => {
        difficulty = i
        render()
      })
      button.setAttribute('aria-pressed', String(difficulty === i))
    })
    const cards = lv(body, 'div', '', 'boxCards')
    const visible = new Set()
    for (const row of model.cards.values()) {
      const range = row.ranges[difficulty]
      if (row.chance < 1 || Math.floor(range[1] * row.multiplier) < 1) continue
      visible.add(row.id)
      const card = lv(cards, 'div', '', 'boxCard')
      boxPicture(card, row.id)
      boxStepper(card, 'Шанс', row.chance, 0, 100, (n) => {
        row.chance = n
        update()
      })
      const limits = lv(card, 'div', '', 'boxRange')
      lv(limits, 'small', 'От')
      boxNumber(limits, 'Минимум', range[0], 0, 65535, (n) => {
        range[0] = n
        update()
      })
      lv(limits, 'small', 'до')
      boxNumber(limits, 'Максимум', range[1], 0, 65535, (n) => {
        range[1] = n
        update()
      })
      const result = lv(card, 'small', '', 'boxResult')
      const settings = lv(card, 'details')
      lv(settings, 'summary', 'Множитель локации')
      const mult = lv(settings, 'label', '×')
      boxNumber(
        mult,
        'Множитель локации',
        row.multiplier,
        0,
        65535,
        (n) => {
          row.multiplier = n
          update()
        },
        'any',
      )
      lv(
        settings,
        'small',
        model.location +
          ' · ×1 сохраняет количество, ×2 удваивает его для всех наборов.' +
          (model.location !== level ? ' Общая настройка для нескольких локаций.' : ''),
      )
      function update() {
        card.style.setProperty('--chance', row.chance + '%')
        const [a, b] = range.map((v) => Math.floor(v * row.multiplier))
        result.textContent =
          a > b
            ? 'Проверьте диапазон'
            : !b || row.chance < 1
              ? 'Отключено'
              : (a === b ? a : a + '–' + b) +
                (row.ammo ? ' патр. за раз' : ' попыт.') +
                (row.chance % 1 ? ' · ' + Math.floor(row.chance) + '%' : '')
      }
      update()
    }
    if (!visible.size) lv(body, 'small', 'Для этой сложности и локации набор пуст.')
    boxPicker(
      body,
      (id) => visible.has(id),
      (id) => {
        const row = model.add(id)
        model.cards.delete(id)
        model.cards.set(id, row)
        if (!row.ranges[difficulty][1]) row.ranges[difficulty] = [1, 1]
        if (Math.floor(row.ranges[difficulty][1] * row.multiplier) < 1) row.multiplier = 1
        body.remove()
        drawGroup()
        notify()
        focusLast()
      },
    )
  }
  $('fields').boxLoot = {
    dirty: () => mode === 'random' && !!model?.changed().length,
    prepare() {
      check(stash || mode !== 'random' || group, 'Выберите набор случайной добычи')
      if (mode !== 'random' || !model?.changed().length) return []
      check(local && directory, 'Для изменения таблиц добычи подключите папку игры')
      return model.prepare()
    },
  }
  input.addEventListener('input', reset)
  reset()
}
