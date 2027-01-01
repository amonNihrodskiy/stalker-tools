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
    delete row.removed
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
      if (added && chance === 0 && !old.chance) continue
      check(/^[\w.-]+$/.test(id), 'Некорректная секция предмета')
      check(Number.isFinite(chance) && chance >= 0 && chance <= 100, 'Шанс должен быть от 0 до 100% · ' + id)
      if (
        row.removed &&
        !cat.sections.get(community).parents.some((parent) => Number(settingsFor(cat, parent)[id]) > 0)
      ) {
        const [, section] = edit(community)
        for (const field of section.fields) if (field.key.toLowerCase() === id) field.remove = true
      } else if (chance !== old.chance) set(community, id, Number((chance / 100).toFixed(8)))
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
    for (const [path, doc] of docs) if (doc.originalText != null && !edits.has(path)) edits.set(path, doc)
    const updates = []
    for (const [key, doc] of edits) {
      const text = doc.serialize()
      const original = docs.get(key).originalText ?? doc.text
      if (text === original) continue
      const old = project.logicFiles.get(key)
      check((old?.text ?? original) === original, 'Заново откройте свойства · ' + key)
      updates.push({ key, old, next: { base: old?.base ?? original, text } })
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
function boxDialog(title, cls = '') {
  const dialog = lv(document.body, 'dialog', '', 'boxDialog ' + cls)
  const header = lv(dialog, 'header')
  lv(header, 'strong', title)
  lvButton(header, 'Закрыть ×', () => dialog.close())
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
  return dialog
}
function boxPicker(body, exclude, addItem) {
  const add = lvButton(body, '+ Добавить предмет', () => openLootItems(exclude, addItem))
  body.querySelector('.boxCards').before(add)
}
function openLootItems(exclude, addItem, withCount = false) {
  const rows = inventoryOptions(true)
    .filter(({ cls }) => !/^(?:mp_|wpn_fake_)/i.test(cls) && !exclude(cls.toLowerCase()))
    .map((item) => xrItemRecord(item.cls, item))
  xrChoose('item', '', (id, count) => addItem(id.toLowerCase(), count), { rows, withCount })
}
function attemptLabel(n) {
  return n % 10 === 1 && n % 100 !== 11
    ? 'попытка'
    : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)
      ? 'попытки'
      : 'попыток'
}
function registerBoxGroups(text, keys, removed = []) {
  const matches = [...text.matchAll(/^[ \t]*local\s+community_list\s*=\s*\{([^{}]*)\}/gm)]
  check(
    matches.length === 1 && /^\s*(?:["'][\w.-]+["']\s*,\s*)*["'][\w.-]+["']\s*,?\s*$/.test(matches[0][1]),
    'В игровом скрипте не найден стандартный список наборов.',
  )
  const m = matches[0]
  let body = m[1].trimEnd()
  for (const key of removed) {
    check(/^compass_box_[a-f0-9]{16}$/.test(key), 'Некорректное название набора')
    const entries = body.split(',')
    const kept = entries.filter((s) => s.trim().slice(1, -1) !== key)
    check(kept.length === entries.length - 1, 'Не удалось найти набор в скрипте')
    body = kept.join(',')
  }
  for (const key of keys) {
    check(/^compass_box_[a-f0-9]{16}$/.test(key) && !body.includes(key), 'Некорректный или повторный набор')
    body += (body.endsWith(',') ? ' ' : ', ') + '"' + key + '"'
  }
  const pos = m.index + m[0].length - 1
  return text.slice(0, pos - m[1].length) + body + text.slice(pos)
}
function customBoxTitles(docs) {
  const titles = new Map(Object.entries(boxPresets))
  for (const doc of docs.values())
    for (const match of doc.text.matchAll(/^\[(compass_box_[a-f0-9]{16})\]\s*;\s*name=([^\s]+)/gm)) {
      try {
        titles.set(match[1], decodeURIComponent(match[2]))
      } catch {}
    }
  return titles
}
function newBoxGroup(docs, title, script) {
  title = title.trim()
  check(title.length && title.length <= 50, 'Введите название до 50 символов')
  check(
    ![...customBoxTitles(docs).values()].some((s) => s.toLowerCase() === title.toLowerCase()),
    'Такое название уже есть',
  )
  const key = 'compass_box_' + crypto.randomUUID().replaceAll('-', '').slice(0, 16)
  const path = 'scripts/xr_box.script'
  const old = project.logicFiles.get(path)
  const keys = [...(old?.boxGroups || []), key]
  check(!old || old.base === script, 'Скрипт изменён вне редактора')
  const removed = old?.removed || []
  registerBoxGroups(script, keys, removed)
  const source = [...docs.values()].find((doc) =>
    doc.sections.some((s) => s.name.toLowerCase() === 'def_box'),
  )
  check(source, 'Не найдена таблица наборов')
  const nl = source.text.includes('\r\n') ? '\r\n' : '\n'
  const doc = logicDocument(
    source.text + nl + nl + '[' + key + '] ; name=' + encodeURIComponent(title) + nl,
    source.path,
  )
  doc.originalText = source.text
  const copy = new Map(docs).set(source.path, doc)
  return {
    key,
    original: docs,
    docs: copy,
    update: { key: path, old, next: { base: script, boxGroups: keys, removed } },
  }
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
// Remove a preset without changing the effective chances in inheriting presets.
function withoutBoxPreset(docs, key) {
  const cat = { sections: new Map() },
    result = new Map()
  for (const doc of docs.values()) readLtx(cat, doc.text)
  const removed = cat.sections.get(key)
  check(removed && key !== 'def_box', 'Нельзя удалить базовую таблицу добычи')
  for (const source of docs.values()) {
    const doc = logicDocument(source.text, source.path)
    const lines = source.text.split(/(\r\n|\n|\r)/)
    const nl = lines[1] || '\n'
    for (const s of doc.sections.slice().reverse()) {
      const name = s.name.toLowerCase()
      if (name === key) {
        check(
          !lines.slice(s.start, s.end).some((l) => /^\s*#include/i.test(l)),
          'В наборе есть подключения других файлов',
        )
        lines.splice(s.start, s.end - s.start)
        continue
      }
      const parents = cat.sections.get(name)?.parents
      if (!parents?.includes(key)) continue
      const header = lines[s.start]
      const rest = parents.flatMap((p) => (p === key ? removed.parents : [p]))
      const inherited = removed.props
      check(parents.length === 1, 'У зависимого набора несколько родителей. Проверьте наследование в LTX.')
      const own = cat.sections.get(name).props
      const overrides = Object.entries(inherited)
        .filter(([id]) => !Object.hasOwn(own, id))
        .map(([id, v]) => id + ' = ' + v)
      lines[s.start] =
        header.split(']')[0] +
        ']' +
        (rest.length ? ':' + rest.join(', ') : '') +
        (header.match(/\s*;.*/)?.[0] || '') +
        (overrides.length ? nl + overrides.join(nl) : '')
    }
    const text = lines.join('')
    if (text !== source.text) result.set(source.path, logicDocument(text, source.path))
    else result.set(source.path, source)
  }
  return result
}
function linkedBoxEdits(key, currentBox) {
  const edits = []
  for (const file of project.groups.keys()) {
    if (!file.startsWith('alife_')) continue
    for (const r of activeRows(file)) {
      if (r === currentBox || !r.fields.has('custom_data')) continue
      const before = drafts.get(r)
      const raw = before ?? r.initial
      const data = raw == null ? r.fields.get('custom_data').value : values(r).custom_data
      if (!data?.includes('[')) continue
      const part = blocks(data).drop_box
      if (!part || boxCommunity(part.value) !== key) continue
      const start = data.lastIndexOf('\n', part.start - 1) + 1
      const next = data.slice(0, start) + data.slice(part.end)
      const text = content(r).replace(
        /(\ncustom_data = <<END\n)[\s\S]*?(\nEND(?=\n|$))/,
        (_, head, end) => head + next + end,
      )
      sectionChanges(r, text)
      edits.push({ r, before, text })
    }
  }
  return edits
}
async function removeBoxPreset(docs, key) {
  const nextDocs = withoutBoxPreset(docs, key)
  const updates = []
  for (const [path, doc] of nextDocs) {
    const source = docs.get(path).text
    if (source === doc.text) continue
    const old = project.logicFiles.get(path)
    check(!old || old.text === source, 'Заново откройте свойства ящика')
    updates.push({ key: path, old, next: { base: old?.base ?? source, text: doc.text } })
  }
  // Stock xr_box checks section_exist. Only editor-created entries need deregistration.
  if (/^compass_box_[a-f0-9]{16}$/.test(key)) {
    const path = 'scripts/xr_box.script',
      old = project.logicFiles.get(path)
    const base =
      old?.base ?? decodeConfig(new Uint8Array(await (await localFile(directory, path)).arrayBuffer()))
    const boxGroups = (old?.boxGroups || []).filter((k) => k !== key)
    const removed = [...(old?.removed || [])]
    if (!old?.boxGroups?.includes(key)) removed.push(key)
    const text = registerBoxGroups(base, boxGroups, removed)
    updates.push({ key: path, old, next: { base, boxGroups, removed, text } })
  }
  return updates
}

function mountBoxLoot(input, stash, currentBox) {
  let deletion

  const editor = input.parentElement
  const panel = document.createElement('section')
  panel.className = 'inventory boxLoot'
  editor.replaceWith(panel)
  const modes = lv(panel, 'div', '', 'boxModes')
  const host = lv(panel, 'div')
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
  let created, previousText
  const empty = lvButton(modes, 'Пустой', () => switchMode('empty'))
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
    if (!input.value.trim()) mode = 'empty'
    model = null
    render()
  }
  function switchMode(next) {
    if (next === mode) return
    if (next === 'empty') {
      previousText = input.value
      input.value = ''
      mode = next
      render()
      notify()
      return
    }
    if (mode === 'empty') input.value = previousText || ''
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
    empty.setAttribute('aria-pressed', mode === 'empty')
    if (mode === 'empty') {
      lv(host, 'small', 'Добыча не задана.')
      return
    }
    if (stash || mode === 'fixed') {
      direct()
      return
    }
    const groups = lv(host, 'details')
    groups.open = !group
    const summary = lv(groups, 'summary', 'Выберите набор добычи')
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
        const titles = customBoxTitles(docs)
        if (group) summary.textContent = 'Набор · ' + (titles.get(group) || 'Другой набор')
        for (const [key, title] of titles) {
          if (!names.has(key)) continue
          const btn = lvButton(choices, title, () => {
            if (model?.changed().length && group !== key) {
              $('propError').textContent = 'Примените изменения набора перед сменой группы.'
              return
            }
            if (group !== key) {
              model = null
              if (created) {
                loading = Promise.resolve(created.original)
                created = null
              }
            }
            group = key
            input.value = boxList(input.value, group, stacks)
            render()
            notify()
          })
          btn.setAttribute('aria-pressed', key === group)
        }
        lvButton(choices, '＋ Новый набор', () => {
          if (created || model?.changed().length) {
            $('propError').textContent = 'Примените изменения текущего набора.'
            return
          }
          const d = boxDialog('Новый набор')
          const field = lv(d, 'input')
          field.placeholder = 'Название набора'
          field.maxLength = 50
          lv(
            d,
            'small',
            'При сборке редактор добавит набор в таблицу добычи и зарегистрирует его в xr_box.script.',
          )
          const error = lv(d, 'small')
          const submit = lvButton(d, 'Создать', async () => {
            submit.disabled = true
            try {
              check(local && directory, 'Подключите папку игры')
              const script = decodeConfig(
                new Uint8Array(await (await localFile(directory, 'scripts/xr_box.script')).arrayBuffer()),
              )
              if (!d.open || seq !== epoch) return
              created = newBoxGroup(docs, field.value, script)
              loading = Promise.resolve(created.docs)
              group = created.key
              model = null
              input.value = boxList(input.value, group, stacks)
              d.close()
              render()
              notify()
            } catch (e) {
              error.textContent = e.message
              submit.disabled = false
            }
          })
          field.onkeydown = (e) => {
            if (e.key === 'Enter') submit.click()
          }
          field.focus()
        })
        if (!group) return
        model ??= boxLootModel(docs, group, level)
        drawGroup(docs)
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
  function drawGroup(docs) {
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
      const del = lvButton(card, '×', () => {
        const remaining = [...model.cards.values()].filter((item) => item !== row && item.chance > 0)
        if (remaining.length) {
          row.removed = true
          row.chance = 0
          body.remove()
          drawGroup(docs)
          notify()
          return
        }
        const d = boxDialog('Удалить последний предмет?')
        const title = customBoxTitles(docs).get(group) || 'Другой набор'
        lv(d, 'p', 'Вместе с последним предметом будет удалён набор «' + title + '».')
        const status = lv(d, 'small')
        const actions = lv(d, 'div', '', 'boxModes')
        lvButton(actions, 'Отмена', () => d.close()).focus()
        try {
          const linked = created ? [] : linkedBoxEdits(group, currentBox)
          status.textContent = linked.length
            ? 'Другие ящики с этим набором тоже останутся пустыми · ' + linked.length
            : 'Ящик останется пустым.'
          const confirm = lvButton(actions, 'Удалить набор', async () => {
            confirm.disabled = true
            try {
              const updates = created ? [] : await removeBoxPreset(docs, group)
              if (!d.open) return
              d.close()
              deletion = { updates, linked }
              input.value = ''
              mode = 'empty'
              group = null
              model = null
              created = null
              render()
              if (updates.length) {
                fixed.disabled = random.disabled = true
                lv(host, 'small', 'Набор будет удалён после применения изменений.')
              } else {
                deletion = null
                loading = null
                previousText = ''
              }
              notify()
            } catch (error) {
              status.textContent = error.message
              confirm.disabled = false
            }
          })
          confirm.className = 'danger'
        } catch (error) {
          status.textContent = error.message
        }
      })
      del.className = 'boxDelete'
      del.title = 'Удалить предмет из набора'
      del.setAttribute('aria-label', 'Удалить ' + card.querySelector('strong').textContent)
      boxStepper(card, 'Шанс', row.chance, 0, 100, (n) => {
        row.chance = n
        update()
      })
      const limits = lv(card, 'div', '', 'boxRange')
      lv(limits, 'small', 'От')
      const low = boxNumber(limits, 'Минимум', range[0], 0, 65535, (n) => {
        range[0] = n
        update()
      })
      lv(limits, 'small', 'до')
      const high = boxNumber(limits, 'Максимум', range[1], 0, 65535, (n) => {
        range[1] = n
        update()
      })
      const steps = lv(card, 'div', '', 'boxSteps')
      function shift(delta) {
        if (range[0] + delta < 0 || range[1] + delta > 65535) return
        low.value = range[0] += delta
        high.value = range[1] += delta
        update()
        notify()
      }
      lvButton(steps, '−', () => shift(-1)).title = 'Уменьшить диапазон'
      const result = lv(steps, 'small', '', 'boxResult')
      lvButton(steps, '+', () => shift(1)).title = 'Увеличить диапазон'
      const settings = lv(card, 'details')
      lv(settings, 'summary', 'Множитель')
      const mult = lv(settings, 'label', '×')
      boxNumber(
        mult,
        'Множитель',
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
        '×1 сохраняет количество, ×2 удваивает его для всех наборов.' +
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
                (row.ammo ? ' патр. за раз' : ' ' + attemptLabel(b)) +
                (row.chance % 1 ? ' · ' + Math.floor(row.chance) + '%' : '')
      }
      update()
    }
    if (!visible.size)
      lv(
        body,
        'small',
        [...model.cards.values()].some((row) => row.chance > 0)
          ? 'Остались предметы для других локаций или уровней сложности.'
          : 'Добавьте первый предмет в набор.',
      )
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
        drawGroup(docs)
        notify()
        focusLast()
      },
    )
  }
  $('fields').boxLoot = {
    dirty: () => !!deletion || (mode === 'random' && !!model?.changed().length),
    linked: () => deletion?.linked || [],
    prepare() {
      if (deletion) return deletion.updates
      check(stash || mode !== 'random' || group, 'Выберите набор случайной добычи')
      if (mode !== 'random') return []
      if (created && group === created.key) {
        check(
          model && [...model.cards.values()].some((row) => row.chance >= 1),
          'Добавьте предмет в новый набор',
        )
        return [...model.prepare(), created.update]
      }
      if (!model?.changed().length) return []
      check(local && directory, 'Для изменения таблиц добычи подключите папку игры')
      return model.prepare()
    },
  }
  input.addEventListener('input', reset)
  reset()
}
