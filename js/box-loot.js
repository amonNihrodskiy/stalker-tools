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
    row.chance = 10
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

function mountBoxLoot(panel, input, grid, info, picker) {
  const host = lv(panel, 'div', '', 'boxLoot')
  const form = $('fields')
  const level = $('location').value.toLowerCase()
  let lastText,
    active,
    model,
    difficulty = 1
  function notify() {
    host.dispatchEvent(new Event('input', { bubbles: true }))
  }
  function render() {
    host.replaceChildren()
    const details = lv(host, 'details')
    details.open = true
    const heading = lv(details, 'summary', 'Случайная добыча')
    lv(heading, 'small', active + ' · ' + model.cards.size)
    const body = lv(details, 'div', '', 'boxBody')
    lv(
      body,
      'small',
      'Шансы общие для [' +
        active +
        '] и наследников. 0% отключает предмет. Количество общее для всех типов ящиков на выбранной сложности.',
    )
    const bar = lv(body, 'div', '', 'boxModes')
    boxDifficulty.forEach((name, i) => {
      const button = lvButton(bar, name, () => {
        difficulty = i
        render()
      })
      button.setAttribute('aria-pressed', String(difficulty === i))
    })
    lv(
      body,
      'small',
      'Мин. – макс. × множитель [' +
        model.location +
        ']. ' +
        (model.location !== level ? 'Общий множитель для локаций без своей настройки. ' : '') +
        'Бросок 1–100 на каждую штуку, для патронов — на всю партию.',
    )
    const cards = lv(body, 'div', '', 'boxCards')
    const blocked = lv(body, 'details')
    const hiddenTitle = lv(blocked, 'summary')
    const unavailable = lv(blocked, 'div', '', 'boxCards')

    function picture(node, id) {
      const { sprite, title } = metadata({ cls: id, fields: new Map() })
      const image = lv(node, 'div', '', 'boxPicture')
      if (sprite) placeIcon(sprite, image)
      else image.textContent = '◇'
      lv(node, 'strong', title || id)
      node.title = id
    }
    function draw(row) {
      const limited = row.chance < 1 || Math.floor(row.ranges[difficulty][1] * row.multiplier) < 1
      const card = lv(limited && !row.added ? unavailable : cards, 'div', '', 'boxCard')
      picture(card, row.id)
      const chance = lv(card, 'div', '', 'boxRange boxChance')
      const range = lv(card, 'div', '', 'boxRange')
      const mult = lv(card, 'label', '×')
      const result = lv(card, 'small')
      function update() {
        card.style.setProperty('--chance', Math.min(100, Math.max(0, row.chance)) + '%')
        const [a, b] = row.ranges[difficulty].map((v) => Math.floor(v * row.multiplier))
        const disabled = row.chance < 1 || !b
        result.textContent = disabled
          ? !b
            ? 'Количество 0'
            : row.chance > 0
              ? 'Шанс меньше 1%'
              : 'Отключено'
          : (a === b ? a : a + '–' + b) +
            (row.ammo ? ' патр.' : ' попыт.') +
            (row.chance % 1 ? ' · ' + Math.floor(row.chance) + '%' : '')
        card.classList.toggle('off', disabled)
      }
      function number(parent, label, target, key, max, step = 1) {
        const n = lv(parent, 'input')
        n.type = 'number'
        n.min = 0
        n.step = step
        n.max = max
        n.value = target[key]
        n.title = label
        n.setAttribute('aria-label', label + ' · ' + row.id)
        n.oninput = () => {
          target[key] = n.valueAsNumber
          update()
        }
        return n
      }
      const decrease = lvButton(chance, '−', () => adjust(-1))
      const percent = number(chance, 'Шанс', row, 'chance', 100, 'any')
      const increase = lvButton(chance, '+', () => adjust(1))
      decrease.title = 'Уменьшить шанс'
      increase.title = 'Увеличить шанс'
      function adjust(delta) {
        percent.value = Math.min(100, Math.max(0, +(+percent.value + delta).toFixed(6)))
        percent.dispatchEvent(new Event('input', { bubbles: true }))
      }
      chance.append('%')
      number(range, 'Минимум', row.ranges[difficulty], 0, 65535)
      range.append('–')
      number(range, 'Максимум', row.ranges[difficulty], 1, 65535)
      number(mult, 'Множитель локации', row, 'multiplier', 65535, 'any')
      mult.append('на карте')
      update()
    }
    for (const row of model.cards.values()) draw(row)
    blocked.hidden = !unavailable.children.length
    hiddenTitle.textContent = 'Не выпадает · ' + unavailable.children.length
    if (!cards.children.length) lv(cards, 'small', 'На этой сложности и локации нет доступной добычи')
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
      const options = inventoryOptions().filter((o) => !model.cards.has(o.cls.toLowerCase()))
      function filter() {
        choices.replaceChildren()
        const q = search.value.trim().toLowerCase()
        for (const { cls, title } of options) {
          if (!(cls + ' ' + title).toLowerCase().includes(q)) continue
          const b = lvButton(choices, '', () => {
            model.add(cls.toLowerCase())
            render()
            notify()
            const last = host.querySelector('.boxCard:last-child')
            last?.scrollIntoView({ block: 'nearest' })
            last?.querySelector('input')?.focus()
          })
          picture(b, cls)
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
  async function sync() {
    const key = boxCommunity(input.value)
    if (active === key && key) {
      lastText = input.value
      return
    }
    if (model?.changed().length && active !== key) {
      input.value = lastText
      if (!host.querySelector('.boxNotice'))
        lv(host, 'small', 'Сначала примените изменения добычи, затем меняйте тип ящика.', 'boxNotice')
      return
    }
    lastText = input.value
    active = key
    model = null
    host.hidden = !key
    grid.hidden = info.hidden = !!key
    if (!key) {
      if (/^[ \t]*community[ \t]*=/im.test(input.value)) {
        host.hidden = false
        host.textContent = 'Задан список items. Игра выдаёт его вместо случайной добычи.'
      }
      return
    }
    picker.hidden = true
    host.textContent = 'Чтение таблиц добычи…'
    try {
      const docs = new Map(),
        errors = new Set()
      await logicTree('config/misc/ph_box_generic.ltx', docs, errors)
      if (!host.isConnected || active !== key) return
      check(!errors.size, [...errors].join(' · '))
      model = boxLootModel(docs, key, level)
      render()
    } catch (e) {
      if (active === key) host.textContent = e.message
    }
  }
  form.boxLoot = {
    dirty: () => !!model?.changed().length,
    prepare() {
      if (!model?.changed().length) return []
      check(local && directory, 'Для изменения таблиц добычи подключите папку игры')
      return model.prepare()
    },
  }
  input.addEventListener('input', sync)
  input.addEventListener('change', sync)
  sync()
}
