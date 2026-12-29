// Index the resources already read by loadCatalog. Resolve labels after loading localization.
function indexLogicXml(cat, path, text) {
  if (!/<(?:game_task|article|dialog)\b[^>]*\bid\s*=/.test(text)) return
  const doc = new DOMParser().parseFromString(
    '<root>' +
      text
        .replace(/<\?xml[^>]*>|<!--[\s\S]*?-->|^\s*#include.*$/gim, '')
        .replace(/&(?!#\d+;|#x[\da-f]+;|\w+;)/gi, '&amp;') +
      '</root>',
    'application/xml',
  )
  const library = (cat.logicResources ??= { task: new Map(), article: new Map(), dialog: new Map() })
  const get = (n, key) => n.querySelector(':scope > ' + key)?.textContent.trim() || ''
  for (const el of doc.querySelectorAll('game_task[id],article[id],dialog[id]')) {
    const id = el.getAttribute('id'),
      kind = el.tagName === 'game_task' ? 'task' : el.tagName
    const steps = [...el.querySelectorAll(':scope > objective')].map((o) => ({
      text: get(o, 'text'),
      icon: get(o, 'icon'),
      rect: questRect(o.querySelector(':scope > icon')),
      article: get(o, 'article'),
    }))
    library[kind].set(id, {
      id,
      path,
      kind,
      steps,
      title:
        get(el, 'title') ||
        get(el, 'name') ||
        el.querySelector('phrase text')?.textContent.trim() ||
        steps[0]?.text ||
        id,
      icon: steps[0]?.icon || get(el, 'texture') || get(el, 'icon'),
      text: get(el, 'text'),
    })
  }
}
function resourceText(key) {
  return catalog.strings.get(key) || catalog.strings.get(key?.toLowerCase()) || key || ''
}
function resourceCard(host, record) {
  const card = lv(host, 'div', '', 'questCard')
  const badge = lv(
    card,
    'div',
    record.kind === 'task' ? '◎' : record.kind === 'article' ? '▤' : '…',
    'questIcon',
  )
  const sprite =
    questSprite(record.steps?.[0], catalog.sprites) || catalog.sprites.get(record.icon.toLowerCase())
  if (sprite)
    spriteImage(sprite)
      .then((img) => {
        if (!img || !badge.isConnected) return
        const [x, y, w, h] = sprite.rect
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        canvas.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
        badge.replaceChildren(canvas)
      })
      .catch(() => {})
  const title = resourceText(record.title)
  const body = lv(card, 'div')
  lv(body, 'strong', title)
  lv(body, 'small', record.id)
  if (record.kind === 'task') {
    const steps = lv(card, 'div', '', 'questSteps')
    record.steps.forEach((o, i) => {
      const line = resourceText(o.text)
      if (line && (i || line !== title)) lv(steps, 'div', line)
    })
  } else if (record.text) lv(card, 'p', resourceText(record.text).slice(0, 350))
  lv(card, 'small', record.path.replace('config/gameplay/', ''))
}
function pickResource(kind, done) {
  const d = logicPopup({ task: 'Задания', article: 'Энциклопедия', dialog: 'Диалоги' }[kind])
  d.classList.add('questBrowser')
  const records = [...(catalog.logicResources?.[kind]?.values() || [])]
  const search = lv(d, 'input')
  search.type = 'search'
  search.placeholder = 'Название, этап, ID или файл…'
  search.focus()
  const paths = [...new Set(records.map((o) => o.path))].sort()
  const file = lvSelect(
    d,
    { '': 'Все файлы', ...Object.fromEntries(paths.map((p) => [p, p.replace('config/gameplay/', '')])) },
    '',
    () => draw(),
  )
  const list = lv(d, 'div', '', 'questList')
  function draw() {
    list.replaceChildren()
    const q = search.value.toLowerCase().trim()
    const matches = records.filter(
      (r) =>
        (!file.value || r.path === file.value) &&
        [r.id, resourceText(r.title), r.path, ...r.steps.map((s) => resourceText(s.text))]
          .join(' ')
          .toLowerCase()
          .includes(q),
    )
    let count = 0
    function more() {
      for (const r of matches.slice(count, count + 40)) {
        const b = lvButton(list, '', () => {
          done(r.id)
          d.close()
        })
        resourceCard(b, r)
      }
      count += 40
      if (count < matches.length) {
        const b = lvButton(list, 'Показать ещё', () => {
          b.remove()
          more()
        })
      }
    }
    more()
    if (!matches.length)
      lv(
        list,
        'p',
        records.length
          ? 'Ничего не найдено'
          : 'Нет записей в загруженных XML. Проверьте config/gameplay и переоткройте игру.',
      )
  }
  search.oninput = draw
  draw()
}
const portionKinds = {
  task: ['Выдать задание', 'task'],
  article: ['Добавить статью в КПК', 'article'],
  article_disable: ['Убрать статью из КПК', 'article'],
  dialog: ['Добавить тему диалога', 'dialog'],
  disable: ['Снять инфопорцию', 'info'],
  has_info: ['Требуется отметка', 'info'],
  dont_has_info: ['Отметка должна отсутствовать', 'info'],
  give_info: ['Выдать отметку', 'info'],
  disable_info: ['Снять отметку через сценарий', 'info'],
  precondition: ['Проверка скрипта', 'script'],
  action: ['Выполнить функцию', 'script'],
  script_text: ['Функция текста', 'script'],
}
function insertPortions(xml, records) {
  const closing = /<\/game_information_portions\s*>/i
  const body = xml.replace(/<!--[\s\S]*?-->/g, (m) => ' '.repeat(m.length))
  const end = body.search(closing)
  check(end >= 0, 'Выберите XML с корневым элементом game_information_portions')
  const known = new Set(
    [...body.matchAll(/<info_portion\b[^>]*?\bid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]),
  )
  const nl = xml.includes('\r\n') ? '\r\n' : '\n'
  const lines = []
  for (const { id, fields } of records) {
    check(/^[a-zA-Z_][\w.-]*$/.test(id) && !known.has(id), 'Проверьте уникальность ID инфопорции · ' + id)
    known.add(id)
    lines.push('\t<info_portion id="' + id + '">')
    const used = new Set()
    for (const [key, val] of fields) {
      check(Object.hasOwn(portionKinds, key) && /^[\w.\-\\/]+$/.test(val), 'Проверьте значение · ' + key)
      check(
        !used.has(key + ' ' + val) && !(key === 'script_text' && used.has(key)),
        'Повторяется запись · ' + val,
      )
      used.add(key + ' ' + val)
      used.add(key)
      lines.push('\t\t<' + key + '>' + val + '</' + key + '>')
    }
    lines.push('\t</info_portion>')
  }
  return xml.slice(0, end) + nl + lines.join(nl) + nl + xml.slice(end)
}
async function createPortion(path, done, context = null) {
  const d = logicPopup('Новая инфопорция')
  d.classList.add('portionEditor')
  lv(d, 'small', context ? context.label(path) : path)
  const name = lv(d, 'input')
  name.placeholder = 'Уникальный ID, например esc_found_cache'
  name.focus()
  lv(
    d,
    'p',
    'Когда игрок получит эту отметку, игра применит выбранные действия. Можно оставить её без действий.',
  )
  const rows = [],
    cards = lv(d, 'div', '', 'portionRows')
  function add(key, val) {
    const item = [key, val]
    rows.push(item)
    const row = lv(cards, 'div', '', 'portionRow')
    const content = lv(row, 'div')
    lv(content, 'small', portionKinds[key][0])
    const explanation = {
      dialog: 'Тема станет доступна при разговоре, если выполнены условия диалога. Разговор сам не начнётся.',
      disable: 'Игрок потеряет выбранную отметку, когда получит новую.',
      article_disable: 'Игра уберёт выбранную запись из КПК, если она там есть.',
      action: 'Введите имя существующей функции Lua без скобок. Игра вызовет её при выдаче этой отметки.',
    }[key]
    if (explanation) lv(content, 'p', explanation)
    if (portionKinds[key][1] === 'script') {
      const input = lv(content, 'input')
      input.placeholder = 'Имя функции, например dialogs.check_task'
      input.oninput = () => (item[1] = input.value.trim())
    } else {
      const rec = !context && catalog.logicResources?.[portionKinds[key][1]]?.get(val)
      if (rec) resourceCard(content, rec)
      else lv(content, 'strong', val)
    }
    lvButton(row, '×', () => {
      rows.splice(rows.indexOf(item), 1)
      row.remove()
    }).title = 'Удалить действие'
    row.scrollIntoView({ block: 'nearest' })
  }
  const buttons = lv(d, 'div', '', 'portionButtons')
  function choose(key) {
    const kind = portionKinds[key][1]
    if (context && kind !== 'script') context.pick(kind, (v) => add(key, v))
    else if (kind === 'info') pickInfo('', (v) => add(key, v), false)
    else if (kind === 'script') add(key, '')
    else pickResource(kind, (v) => add(key, v))
  }
  for (const key of ['task', 'article', 'action'])
    lvButton(buttons, '+ ' + portionKinds[key][0], () => choose(key))
  const extra = lv(d, 'details', '', 'lvMore')
  lv(extra, 'summary', 'Дополнительные действия')
  lv(extra, 'p', 'Тема диалога станет доступна при разговоре. Инфопорция сама разговор не запускает.')
  const more = lv(extra, 'div', '', 'portionButtons')
  for (const key of ['dialog', 'disable', 'article_disable', 'give_info', 'disable_info'])
    lvButton(more, portionKinds[key][0], () => choose(key))
  const note = lv(
    d,
    'p',
    context
      ? 'Инфопорция будет записана при сохранении квеста.'
      : 'Создание добавит запись в проект. На диск она попадёт при компиляции all.spawn.',
  )
  const save = lvButton(d, 'Создать и выбрать', async () => {
    save.disabled = true
    try {
      if (context) {
        const id = name.value.trim()
        context.stage(
          path,
          id,
          rows.map((r) => r.slice()),
        )
        d.close()
        done(id)
        return
      }
      check(local && directory, 'Для создания подключите локальную папку игры')
      const id = name.value.trim(),
        index = await logicInfos()
      check(!index.ids.has(id), 'Такой ID уже есть в ' + index.ids.get(id))
      const before = project.logicFiles.get(path)
      const base = before?.base ?? (await logicRead(path))
      if (!d.open) return
      const portions = [...(before?.portions || []), { id, fields: rows.map((r) => r.slice()) }]
      insertPortions(base, portions)
      project.logicFiles.set(path, { base, portions })
      pushChange({ portion: path, previous: before, label: 'Инфопорция · ' + id })
      logicInfoCache.delete(catalog)
      count()
      d.close()
      done(id)
    } catch (e) {
      note.textContent = e.message
      save.disabled = false
    }
  })
  save.className = 'primary'
}

function questRect(el) {
  if (el?.textContent.trim().toLowerCase() !== 'ui\\ui_icons_task') return
  const rect = ['x', 'y', 'width', 'height'].map((k) => Number(el.getAttribute(k)))
  if (rect.every(Number.isFinite) && rect[2] > 0 && rect[3] > 0) return rect
}
function questSprite(step, sprites) {
  return step?.rect ? { name: step.icon, rect: step.rect } : sprites.get(step?.icon?.toLowerCase())
}
