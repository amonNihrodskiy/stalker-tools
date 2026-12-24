;(() => {
  const panel = $('npc'),
    body = $('npcBody'),
    status = $('npcStatus'),
    file = $('npcFile')
  let src,
    doc,
    person,
    v,
    copyId,
    page = 0,
    release,
    generation = 0,
    busy = false,
    loading = 0
  const el = (parent, tag, text, cls) => {
    const n = document.createElement(tag)
    if (text !== undefined) n.textContent = text
    if (cls) n.className = cls
    parent.append(n)
    return n
  }
  const btn = (p, label, fn) => {
    const b = el(p, 'button', label)
    b.onclick = fn
    return b
  }
  const dirty = () =>
    !!person && (copyId !== undefined || JSON.stringify(v) !== JSON.stringify(person.values))
  const leave = () => !dirty() || confirm('Отменить несохранённые изменения НПС?')
  const message = (e) => (status.textContent = e.message || String(e))
  const all = () => [...src.docs.values()].flatMap((d) => d.people)
  function name(values) {
    const key = values.name
    if (/^GENERATE_NAME/i.test(key)) return 'Случайное имя'
    return src.cat.strings.get(key) || key || 'Без имени'
  }
  const group = (a) => communityLabels.get(a.community) || a.community || 'Без группировки'
  function controls() {
    $('npcSave').disabled = $('npcReset').disabled = !dirty()
    $('npcNew').disabled = !doc || dirty()
    $('npcClone').disabled = !person || dirty()
    $('npcSave').textContent =
      (src?.root.kind === 'directory' ? 'Сохранить XML' : 'Скачать XML') + (dirty() ? ' •' : '')
  }
  function change(k, value) {
    v[k] = value
    status.textContent = ''
    controls()
  }
  function open() {
    settings(false)
    $('workspace').hidden = true
    $('work').classList.remove('on')
    $('npcTool').classList.add('on')
    panel.hidden = false
    if (!dirty() && !panel.querySelector('.npcLayout').inert) configured()
  }
  $('npcTool').onclick = open
  for (const id of ['settings', 'source', 'work'])
    $(id).addEventListener(
      'click',
      () => {
        panel.hidden = true
        $('npcTool').classList.remove('on')
      },
      true,
    )
  panel.addEventListener('keydown', (e) => e.stopPropagation())
  window.addEventListener('beforeunload', (e) => {
    if (dirty()) {
      e.preventDefault()
      e.returnValue = true
    }
  })
  function configured() {
    const root = gamedata.root
    if (root) load(root)
    else message('Выберите gamedata в настройках ТЧ.')
  }
  $('npcReload').onclick = configured
  const editor = {
    name: 'Редактор НПС',
    dirty,
    busy: () => busy,
    reset() {
      loading++
      generation++
      release?.()
      release = src = doc = person = v = copyId = undefined
      page = 0
      panel.querySelector('.npcLayout').inert = false
      for (const elem of [
        file,
        body,
        status,
        $('npcList'),
        $('npcSource'),
        $('npcErrors').querySelector('pre'),
      ])
        elem.replaceChildren()
      $('npcErrors').hidden = true
      $('npcSearch').value = ''
      controls()
    },
  }
  gamedata.register(editor)
  async function load(root) {
    if (busy || !leave()) return
    editor.reset()
    const ticket = ++loading
    panel.querySelector('.npcLayout').inert = true
    for (const id of ['npcNew', 'npcClone', 'npcReset', 'npcSave']) $(id).disabled = true
    message('Чтение профилей…')
    try {
      const next = new NpcSource(root)
      await next.index()
      if (ticket !== loading) return
      src = next
      $('npcSource').textContent =
        (typeof root === 'string' ? root : root.name || 'Локальные файлы') +
        '   /   config/gameplay   ·   ' +
        src.docs.size +
        ' файлов   ·   ' +
        all().length +
        ' НПС' +
        (root.kind === 'directory' ? '   ·   запись в папку' : '   ·   экспорт копии XML')
      $('npcErrors').hidden = !src.errors.length
      $('npcErrors').querySelector('pre').textContent = src.errors.join('\n')
      file.replaceChildren()
      for (const [path, d] of src.docs)
        file.add(new Option(path.slice('config/gameplay/'.length) + ' · ' + d.people.length, path))
      file.value = [...src.docs.keys()].find((p) => p.endsWith('character_desc_escape.xml')) || file.value
      switchFile()
      const hint = el($('npcSource'), 'span', '   ·   загрузка ресурсов…')
      next
        .resources()
        .then(() => {
          if (next !== src) return
          hint.remove()
          list()
          if (!dirty() && !body.contains(document.activeElement) && !body.querySelector('.npcChat strong'))
            render()
        })
        .catch((e) => {
          hint.textContent = ' · ' + e.message
        })
    } catch (e) {
      if (ticket === loading) message(e)
    } finally {
      if (ticket === loading) {
        panel.querySelector('.npcLayout').inert = false
        controls()
      }
    }
  }
  function switchFile() {
    doc = src.docs.get(file.value)
    $('npcSearch').value = ''
    select(doc.people[0])
  }
  file.onchange = () => {
    if (leave()) switchFile()
    else file.value = [...src.docs].find(([, d]) => d === doc)[0]
  }
  function select(p) {
    person = p
    v = p && structuredClone(p.values)
    copyId = undefined
    status.textContent = ''
    list()
    render()
    controls()
  }
  function list() {
    const box = $('npcList')
    box.replaceChildren()
    if (!doc) return
    const q = $('npcSearch').value.toLowerCase().trim()
    for (const p of doc.people) {
      const title = name(p.values)
      if (![p.id, title, group(p.values), p.values.community].join(' ').toLowerCase().includes(q)) continue
      const b = btn(box, title, () => {
        if (p !== person && leave()) select(p)
      })
      b.classList.toggle('on', p === person)
      el(b, 'small', p.id)
    }
    if (!box.children.length) el(box, 'p', 'Нет персонажей')
  }
  $('npcSearch').oninput = list
  $('npcReset').onclick = () => select(person.template ? doc.people[0] : person)
  $('npcNew').onclick = () => {
    try {
      person = NpcXml.blank(doc)
      v = structuredClone(person.values)
      copyId = person.id
      page = 0
      list()
      render()
      controls()
      $('npcId').select()
    } catch (e) {
      message(e)
    }
  }
  $('npcClone').onclick = () => {
    copyId = person.id + '_copy'
    page = 0
    render()
    controls()
    $('npcId').select()
  }
  $('npcSave').onclick = async () => {
    if (!dirty() || busy || panel.querySelector('.npcLayout').inert) return
    try {
      busy = panel.inert = true
      if (copyId !== undefined && all().some((p) => p.id.toLowerCase() === copyId.toLowerCase()))
        throw Error('ID уже занят')
      const i = person.template
        ? doc.people.length
        : doc.people.indexOf(person) + Number(copyId !== undefined)
      const result = person.template
        ? NpcXml.create(doc, person, v, copyId)
        : NpcXml.build(doc, person, v, copyId)
      await src.save(file.value, result)
      doc = result
      file.selectedOptions[0].textContent = file.value.split('/').at(-1) + ' · ' + doc.people.length
      $('npcSearch').value = ''
      select(doc.people[i])
      message(
        (src.root.kind === 'directory' ? 'Записан и проверен ' : 'Подготовлен для скачивания ') + file.value,
      )
    } catch (e) {
      message(e)
    } finally {
      busy = panel.inert = false
    }
  }
  const tabs = ['Основное', 'Модель', 'Спавн', 'Диалоги', 'Контакты'].map((label, i) =>
    btn($('npcTabs'), label, () => {
      page = i
      render()
    }),
  )
  function render() {
    generation++
    release?.()
    release = null
    body.replaceChildren()
    tabs.forEach((b, i) => b.classList.toggle('on', page === i))
    if (!person) {
      el(body, 'p', 'Выберите файл с персонажами')
      return
    }
    const title = el(body, 'div', undefined, 'npcHeading')
    el(title, 'strong', name(v))
    el(title, 'small', group(v) + ' · ' + doc.encoding)
    const line = doc.text.slice(0, person.start).split(/\r\n|\n|\r/).length
    el(
      title,
      'small',
      src.paths.get(file.value) + (copyId !== undefined ? ' · новый профиль' : ' · строка ' + line),
      'npcOrigin',
    )
    ;[main, model, inventory, dialogs, contacts][page]()
  }
  function suggest(parent, label, options, value = '') {
    const wrap = el(parent, 'label', label),
      input = el(wrap, 'input')
    input.value = value
    if (options) {
      const data = el(wrap, 'datalist')
      data.id = 'npcOptions' + body.querySelectorAll('datalist').length
      for (const opt of new Set(options)) if (opt) data.append(new Option(opt, opt))
      input.setAttribute('list', data.id)
    }
    return input
  }
  function field(parent, key, label, options) {
    const input = suggest(parent, label, options, v[key])
    input.id = 'npc_' + key
    input.disabled = person.locked.has(key)
    if (input.disabled) input.title = 'Сложная разметка сохранена без изменений'
    input.oninput = () => change(key, input.value)
    return input
  }
  function drawSprite(parent, sprite) {
    if (!sprite) return
    const source = src
    source.image(sprite.name).then((image) => {
      if (!image || !parent.isConnected || source !== src) return
      const [x, y, w, h] = sprite.rect
      if (x < 0 || y < 0 || !(w > 0 && h > 0) || x + w > image.width || y + h > image.height) return
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      canvas.getContext('2d').drawImage(image, x, y, w, h, 0, 0, w, h)
      parent.replaceChildren(canvas)
    })
  }
  function portrait(parent, a) {
    const id = a.icon.toLowerCase(),
      i = totalPortraits.indexOf(id.replace(/^ui_npc_u_/, ''))
    const sprite =
      src.cat.sprites.get(id) ||
      (i >= 0
        ? { name: 'ui/ui_iconstotal', rect: [(4 + Math.floor(i / 21)) * 83, (i % 21) * 47, 83, 47] }
        : null)
    drawSprite(el(parent, 'div', 'Нет портрета', 'npcPortrait'), sprite)
  }
  function main() {
    const split = el(body, 'div', undefined, 'npcSplit')
    const form = el(split, 'div', undefined, 'npcForm')
    const id = suggest(form, 'ID персонажа', null, copyId ?? person.id)
    id.id = 'npcId'
    id.readOnly = copyId === undefined
    id.oninput = () => {
      copyId = id.value
      controls()
    }
    field(form, 'name', 'Имя или ключ локализации')
    field(
      form,
      'class',
      'Класс',
      all().map((p) => p.values.class),
    )
    const faction = field(
      form,
      'community',
      'Группировка',
      Array.from(new Set(all().map((p) => p.values.community))),
    )
    for (const opt of faction.list.options) opt.label = communityLabels.get(opt.value) || opt.value
    field(form, 'rank', 'Ранг')
    field(form, 'reputation', 'Репутация')
    field(form, 'min', 'Деньги · минимум')
    field(form, 'max', 'Деньги · максимум')
    const label = el(form, 'label', 'Бесконечные деньги')
    const inf = el(label, 'input')
    inf.type = 'checkbox'
    inf.checked = v.infinitive === '1'
    inf.disabled = person.locked.has('infinitive')
    inf.onchange = () => {
      change('infinitive', inf.checked ? '1' : '0')
      for (const k of ['min', 'max'])
        if (!v[k]) {
          $('npc_' + k).value = '0'
          change(k, '0')
        }
    }
    field(form, 'bio', 'Биография или ключ')
    field(
      form,
      'snd_config',
      'Голос',
      all().map((p) => p.values.snd_config),
    )
    const right = el(split, 'div')
    const frame = el(right, 'div')
    portrait(frame, v)
    const icon = field(
      right,
      'icon',
      'Портрет',
      all()
        .map((p) => p.values.icon)
        .concat([...src.cat.sprites.keys()].filter((k) => k.includes('npc'))),
    )
    icon.onchange = () => {
      frame.replaceChildren()
      portrait(frame, v)
    }
    el(right, 'p', src.cat.strings.get(v.bio) || '')
    if (person.locked.size) el(body, 'p', 'Поля со сложной разметкой доступны только для чтения.')
  }
  function model() {
    const visual = field(body, 'visual', 'Путь к модели в meshes', src.models)
    const stage = el(body, 'div', undefined, 'npcStage'),
      canvas = el(stage, 'canvas'),
      note = el(body, 'p')
    canvas.width = 800
    canvas.height = 480
    const source = src
    async function preview() {
      const token = ++generation
      release?.()
      release = null
      canvas.hidden = true
      note.textContent = 'Чтение OGF…'
      try {
        const parts = ogf(await source.read('meshes/' + modelKey(visual.value) + '.ogf')).filter(
          (p) => !ghostPart(p),
        )
        if (!parts.length) throw Error('Нет видимой геометрии')
        await Promise.all(
          parts.map(async (p) => {
            if (p.texture) p.image = await source.image(p.texture)
          }),
        )
        if (token !== generation) return
        canvas.hidden = false
        release = renderMesh(canvas, parts)
        note.textContent =
          'Тяните для вращения · колесо для приближения' +
          (parts.some((p) => !p.image) ? ' · часть текстур отсутствует' : '')
      } catch (e) {
        if (token === generation) note.textContent = 'Предпросмотр недоступен · ' + e.message
      }
    }
    visual.onchange = preview
    visual.addEventListener('input', () => {
      generation++
      canvas.hidden = true
      note.textContent = 'Подтвердите выбор клавишей Enter или перейдите в другое поле.'
    })
    visual.onkeydown = (e) => {
      if (e.key === 'Enter') visual.blur()
    }
    if (visual.value) preview()
  }
  function inventory() {
    const cat = src.cat
    const split = el(body, 'div', undefined, 'npcSplit')
    const left = el(split, 'div'),
      right = el(split, 'div')
    const grid = el(left, 'div', undefined, 'npcBag')
    const catalogIds = () =>
      [...cat.sections.keys()].filter((k) => settingsFor(cat, k).inv_grid_x !== undefined).sort()
    const item = suggest(right, 'Предмет · ID секции', catalogIds())
    for (const opt of item.list.options) {
      const cfg = settingsFor(cat, opt.value)
      opt.label = cat.strings.get(cfg.inv_name) || fallbackNames[opt.value] || opt.value
    }
    const count = suggest(right, 'Количество', null, '1')
    count.type = 'number'
    count.min = 1
    const card = el(left, 'div', undefined, 'npcCard')
    const raw = el(body, 'details')
    el(raw, 'summary', 'Содержимое <supplies>')
    const area = el(raw, 'textarea')
    area.value = v.supplies
    const locked = person.locked.has('supplies')
    area.disabled = locked
    area.oninput = () => {
      change('supplies', area.value)
      refresh()
    }
    const insert = btn(right, '＋ Выдать', () => {
      const id = item.value.trim().toLowerCase()
      if (!/^[\w.-]+$/.test(id) || !Number.isSafeInteger(+count.value) || +count.value < 1)
        return message('Проверьте предмет и количество')
      update(id, +count.value)
    })
    function update(id, n) {
      const text = v.supplies
      const block = text.match(/(?:^|\n)[ \t]*\[spawn\][^\n]*(?:\n(?![ \t]*\[)[^\n]*)*/i)
      if (!block && text) return message('Нет отдельной секции [spawn]. Проверьте supplies.')
      const old = block?.[0] || '[spawn] \\n'
      const lines = old.split('\n')
      const head = lines.shift()
      if (
        !/^\s*\[spawn\]\s*(?:\\n)?\s*$/i.test(head) ||
        lines.some((l) => (l.match(/\\n/g) || []).length > 1)
      )
        return message('Нестандартная запись. Используйте поле supplies.')
      const line = '\t\t\t' + id + (n > 1 ? ' = ' + n : '') + ' \\n'
      if (n) lines.push(line)
      else
        for (let i = lines.length - 1; i >= 0; i--) {
          const s = lines[i].replace(/\\n/g, '')
          if (inventoryItems('spawn', s).has(id)) {
            const comment = s.match(/(;|\/\/).*/)?.[0]
            if (comment) lines[i] = comment
            else lines.splice(i, 1)
          }
        }
      const updated = [head, ...lines].join('\n')
      area.value = block ? text.replace(block[0], () => updated) : updated
      change('supplies', area.value)
      refresh()
    }
    function refresh() {
      grid.replaceChildren()
      card.replaceChildren()
      const lines = v.supplies.replace(/\\n/g, '\n').split('\n')
      const start = lines.findIndex((l) => l.trim().toLowerCase() === '[spawn]')
      const content = []
      if (start >= 0)
        for (const l of lines.slice(start + 1)) {
          if (/^\s*\[/.test(l)) break
          content.push(l)
        }
      const stacks = inventoryItems('spawn', content.join('\n'))
      for (const [id, n] of stacks) {
        const cfg = settingsFor(cat, id)
        const title = cat.strings.get(cfg.inv_name) || fallbackNames[id] || id
        const w = Math.min(6, Math.max(1, +cfg.inv_grid_width || 1)),
          h = Math.min(5, Math.max(1, +cfg.inv_grid_height || 1))
        const b = btn(grid, '', describe)
        b.title = title
        b.style.gridColumn = 'span ' + w
        b.style.gridRow = 'span ' + h
        const icon = el(b, 'span', id)
        if (cfg.inv_grid_x !== undefined)
          drawSprite(icon, {
            name: cfg.icons_texture || 'ui/ui_icon_equipment',
            rect: [+cfg.inv_grid_x * 50, +cfg.inv_grid_y * 50, w * 50, h * 50],
          })
        if (n > 1) el(b, 'b', '×' + n)
        b.onmouseenter = b.onfocus = describe
        function describe() {
          card.replaceChildren()
          el(card, 'strong', title + ' ×' + n)
          el(
            card,
            'p',
            [id, cfg.cost && cfg.cost + ' ₽', cfg.inv_weight && cfg.inv_weight + ' кг']
              .filter(Boolean)
              .join(' · '),
          )
          el(card, 'p', cat.strings.get(cfg.description) || '')
          for (const [k, label, max] of [
            ['hit_power', 'Урон', 1],
            ['rpm', 'Выстрелов в минуту', 1000],
            ['fire_dispersion_base', 'Разброс, °', 5],
          ]) {
            const value = parseFloat(cfg[k])
            if (!Number.isFinite(value)) continue
            const row = el(card, 'label', label + ' · ' + value)
            const bar = el(row, 'progress')
            bar.max = Math.max(value, max)
            bar.value = value
          }
          if (!locked) btn(card, 'Убрать все копии', () => update(id, 0))
        }
      }
    }
    insert.disabled = locked
    if (locked) el(right, 'p', 'Сложная разметка supplies · только чтение')
    else el(right, 'p', 'Выберите предмет в сетке, чтобы увидеть описание или убрать его.')
    refresh()
  }
  function dialogs() {
    const ids = [...src.dialogs.keys()].sort()
    const a = field(body, 'start_dialog', 'Начальный диалог', ids)
    const listBox = el(body, 'div')
    const pick = suggest(body, 'Добавить диалог', ids)
    const add = btn(body, '＋ Назначить', () => {
      const id = pick.value.trim()
      if (!/^[\w.:-]+$/.test(id) || v.actor_dialog.includes(id)) return message('Введите новый ID диалога')
      change('actor_dialog', [...v.actor_dialog, id])
      pick.value = ''
      rows()
    })
    add.disabled = person.locked.has('actor_dialog')
    const viewer = el(body, 'div', undefined, 'npcChat')
    function rows() {
      listBox.replaceChildren()
      viewer.replaceChildren()
      for (const [i, id] of [v.start_dialog, ...v.actor_dialog].entries()) {
        if (!id) continue
        const row = el(listBox, 'div', undefined, 'row')
        btn(row, (i ? '' : 'Начало · ') + id, () => play(id, i === 0))
        if (i && !add.disabled)
          btn(row, 'Убрать', () => {
            change(
              'actor_dialog',
              v.actor_dialog.filter((_, j) => j !== i - 1),
            )
            rows()
          })
      }
    }
    a.onchange = rows
    function play(id, npcFirst) {
      viewer.replaceChildren()
      const dialog = src.dialogs.get(id)
      if (!dialog) return el(viewer, 'p', 'Диалог не найден в доступных XML.')
      el(viewer, 'small', 'Предпросмотр без выполнения скриптов и проверки условий')
      const history = el(viewer, 'div'),
        answers = el(viewer, 'div')
      const phrases = new Map(
        Array.from(dialog.querySelectorAll('phrase[id]'), (n) => [n.getAttribute('id'), n]),
      )
      // Some X-Ray phrases only branch on info portions. Skip those empty routing nodes.
      function options(key, npc, seen = new Set()) {
        const node = phrases.get(key)
        if (
          seen.has(key) ||
          !node ||
          node.querySelector('text')?.textContent.trim() ||
          !node.querySelector('next')
        )
          return [{ key, npc }]
        seen.add(key)
        return [...node.querySelectorAll('next')].flatMap((n) => options(n.textContent.trim(), !npc, seen))
      }
      const text = (node) => {
        const key = node?.querySelector('text')?.textContent.trim()
        return src.cat.strings.get(key) || key || '…'
      }
      function step(key, npc) {
        answers.replaceChildren()
        const node = phrases.get(key)
        if (!node) return el(answers, 'p', 'Нет реплики ' + key)
        if (node.querySelector('text')?.textContent.trim()) {
          el(history, 'strong', npc ? name(v) : 'Меченый')
          el(history, 'p', text(node))
        }
        const next = [...node.querySelectorAll('next')].flatMap((n) => options(n.textContent.trim(), !npc))
        if (!next.length) el(answers, 'small', 'Диалог завершён')
        for (const target of next)
          btn(answers, (target.npc ? 'Ответ НПС · ' : '') + text(phrases.get(target.key)), () =>
            step(target.key, target.npc),
          )
        answers.scrollIntoView({ block: 'nearest' })
      }
      step(phrases.has('0') ? '0' : phrases.keys().next().value, npcFirst)
    }
    rows()
  }
  function contacts() {
    const search = suggest(body, 'Поиск в контактах')
    const box = el(body, 'div')
    function show() {
      box.replaceChildren()
      const records = [
        { id: copyId ?? person.id, values: v },
        ...doc.people.filter((p) => p !== person || copyId !== undefined),
      ]
      for (const p of records) {
        const a = p.values
        if (![name(a), p.id, group(a)].join(' ').toLowerCase().includes(search.value.toLowerCase())) continue
        const tile = el(box, 'div', undefined, 'npcContact')
        portrait(tile, a)
        const info = el(tile, 'div')
        el(info, 'strong', name(a))
        el(info, 'p', group(a) + ' · Ранг ' + (a.rank || '—') + ' · Репутация ' + (a.reputation || '—'))
        el(info, 'small', p.id)
      }
    }
    search.oninput = show
    show()
  }
})()
