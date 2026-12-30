;(() => {
  const panel = $('talk'),
    view = $('talkView'),
    tools = $('talkTools'),
    list = $('talkList'),
    search = $('talkSearch'),
    kind = $('talkKind'),
    file = $('talkFile')
  const hero = { soc: 'Меченый', cs: 'Шрам', cop: 'Дегтярёв' }[gameId]
  const friend = gameId === 'soc' ? 'Седьмое Марта' : 'Кирилл Левшин'
  const labels = {
    has_info: 'Есть инфопорция',
    dont_has_info: 'Нет инфопорции',
    give_info: 'Выдать инфопорцию',
    disable_info: 'Убрать инфопорцию',
    precondition: 'Проверка',
    action: 'Действие',
  }
  const areas = {
    escape: 'Кордон',
    garbage: 'Свалка',
    garbadge: 'Свалка',
    marsh: 'Болота',
    zaton: 'Затон',
    jupiter: 'Юпитер',
    pripyat: 'Припять',
    agroprom: 'Агропром',
    darkvalley: 'Тёмная долина',
    military: 'Армейские склады',
    redforest: 'Рыжий лес',
    limansk: 'Лиманск',
    yantar: 'Янтарь',
    bar: 'Бар',
    radar: 'Радар',
    aes: 'ЧАЭС',
    sarcofag: 'Саркофаг',
    deadcity: 'Мёртвый город',
    dar: 'Лаборатория Х-18',
    general: 'Общие',
  }
  const area = (p) =>
    areas[
      p
        .split('/')
        .pop()
        .replace(/^(dialogs|info)_?/, '')
        .replace('.xml', '')
    ] || (/\/dialogs.xml$/.test(p) ? 'Общие' : 'Другие')
  const examples = new Map()
  const infoPath = 'config/gameplay/info_portions.xml'
  const docs = new Map(),
    starts = new Set(),
    actors = new Set(),
    infos = new Set(),
    funcs = { action: new Set(), precondition: new Set() },
    inventory = new Map(),
    flags = new Set(),
    bag = new Set()
  let src,
    rows = [],
    current,
    d,
    focus,
    busy = false,
    dirty = false,
    build = false,
    table,
    zoom = 1,
    scroll = null,
    cash = 0,
    test = false,
    first = false
  const status = (s) => ($('talkStatus').textContent = s)
  function reset() {
    src = current = d = focus = null
    dirty = false
    rows = []
    docs.clear()
    starts.clear()
    actors.clear()
    kind.value = ''
    infos.clear()
    examples.clear()
    inventory.clear()
    flags.clear()
    bag.clear()
    cash = 0
    test = false
    for (const set of Object.values(funcs)) set.clear()
    file.replaceChildren()
    list.replaceChildren()
    view.replaceChildren()
    tools.replaceChildren()
    search.value = ''
    $('talkIntro').hidden = false
    $('talkWork').hidden = true
    status('')
    controls()
  }
  const editor = { name: 'Редактор диалогов', reset, dirty: () => dirty, busy: () => busy }
  gamedata.register(editor)
  $('talkTool').onclick = editorLanding(
    'talk',
    () => {
      if (!src && !busy) load()
    },
    editor,
  )
  for (const k of ['settings', 'work', 'npcTool', 'mutTool', 'gearTool', 'facTool', 'questTool'])
    $(k).addEventListener(
      'click',
      () => {
        panel.hidden = true
        $('talkTool').classList.remove('on')
      },
      true,
    )
  panel.onkeydown = (e) => e.stopPropagation()
  window.addEventListener('beforeunload', (e) => {
    if (dirty) {
      e.preventDefault()
      e.returnValue = true
    }
  })
  function controls() {
    $('talkSave').disabled = $('talkReset').disabled = !dirty || busy
    $('talkNew').disabled = busy || !src || !table
    $('talkWork').inert = busy
  }
  function changed() {
    dirty = true
    status('')
    controls()
  }
  const textOf = (p) =>
    p?.value ||
    (p?.dynamic ? 'Реплика из сценария' : p?.text[0] ? 'Текст реплики не найден' : 'Переход без реплики')
  function title(obj) {
    if (!obj.phrases.length)
      return (
        {
          dm_traveler_dialog: 'Проводник',
          dm_universal_dialog: 'Общий разговор',
          dm_hello_dialog: 'Приветствие',
        }[obj.id] || 'Разговор по сценарию'
      )
    const turns = dialogTurns(nodesFor(obj)).begin(starts.has(obj.id))
    return (turns.find((t) => t.npc) || turns[0])?.line || 'Без реплик'
  }
  function nodesFor(obj) {
    return new Map(
      obj.phrases.map((p) => [
        p.id,
        {
          p,
          next: p.next,
          line: (p.value || p.dynamic || p.text[0] ? textOf(p) : '').replace(/%c\[[^\]]*\]/gi, '').trim(),
        },
      ]),
    )
  }
  async function load() {
    busy = true
    controls()
    status('Загрузка разговоров…')
    try {
      src = new NpcSource(gamedata.root)
      await src.index({ quests: true })
      const paths = [...src.paths.keys()]
        .filter((p) => /^config\/(?:(?:gameplay|text\/rus)\/.*\.xml|(?:misc|weapons)\/.*\.ltx)$/.test(p))
        .sort()
      const skipped = []
      await src.pool(paths, async (p) => {
        const bytes = await src.read(p),
          text = decodeConfig(bytes)
        if (p.endsWith('.ltx')) {
          readLtx(src.cat, text)
          return
        }
        if (p.includes('/text/')) {
          readXml(src.cat, p, text)
          return
        }
        const plain = text.replace(/<!--[\s\S]*?-->/g, '')
        for (const m of plain.matchAll(/<actor_dialog>\s*([^<]+)<\/actor_dialog>/g)) actors.add(m[1].trim())
        for (const m of plain.matchAll(/<start_dialog>\s*([^<]+)<\/start_dialog>/g)) starts.add(m[1].trim())
        for (const m of plain.matchAll(/<info_portion\s+[^>]*?\bid\s*=\s*["']([^"']+)/g)) infos.add(m[1])
        if (p === infoPath) {
          try {
            const doc = NpcXml.open(bytes)
            if (doc.roots.some((r) => r.name === 'game_information_portions' && !r.single)) docs.set(p, doc)
          } catch {}
        }
        if (/<game_dialogs\b|<dialog\s+id=/.test(plain)) {
          try {
            docs.set(p, NpcXml.open(bytes))
          } catch {
            skipped.push(p)
          }
        }
      })
      table = null
      for (const p of paths
        .filter((p) => p.includes('/text/rus/') && /dialog/.test(p))
        .sort((a, b) => Number(b.endsWith('/st_dialogs.xml')) - Number(a.endsWith('/st_dialogs.xml')))) {
        try {
          const doc = NpcXml.open(await src.read(p))
          if (doc.roots.some((r) => r.name === 'string_table' && !r.single)) {
            table = p
            docs.set(p, doc)
            break
          }
        } catch {}
      }
      for (const item of QuestLua.items(src)) inventory.set(item.cls, item.title)
      file.add(new Option('Все разделы', ''))
      for (const p of paths) {
        const doc = docs.get(p)
        if (!doc || p === table) continue
        const nodes = doc.roots.flatMap((n) =>
          n.name === 'dialog' ? [n] : n.children.filter((c) => c.name === 'dialog'),
        )
        if (!nodes.length) continue
        file.add(new Option(area(p) + ' · ' + nodes.length, p))
        for (const node of nodes) {
          const obj = DialogData.parse(doc, node, src.cat.strings)
          for (const b of [obj, ...obj.phrases]) {
            for (const f of Object.keys(labels))
              for (const key of b[f]) {
                funcs[f]?.add(key)
                const phrase = b.value || title(obj)
                if (!examples.has(key) && /[а-яё]/i.test(phrase) && phrase !== 'Текст реплики не найден')
                  examples.set(key, phrase)
              }
          }
          rows.push({
            p,
            node,
            id: obj.id,
            label: title(obj),
            count: obj.phrases.length,
            query: [obj.id, ...obj.phrases.map((p) => p.value)].join(' ').toLowerCase(),
          })
        }
      }
      check(rows.length, 'В папке игры не найдены диалоги')
      $('talkWork').hidden = false
      select(rows.find((r) => r.count > 4 && r.count < 15 && /[а-яё]/i.test(r.label)) || rows[0])
      status(
        skipped.length
          ? 'Пропущены файлы с ошибками разметки · ' + skipped.join(', ')
          : !table
            ? 'Не найдена русская таблица диалогов. Доступно только чтение.'
            : '',
      )
    } catch (e) {
      reset()
      $('talkIntro').hidden = true
      status(e.message)
    } finally {
      busy = false
      controls()
    }
  }
  function index() {
    const q = search.value.trim().toLowerCase(),
      y = list.scrollTop
    list.replaceChildren()
    for (const row of rows) {
      if (
        (kind.value === 'start_dialog' && !starts.has(row.id)) ||
        (kind.value === 'actor_dialog' && !actors.has(row.id))
      )
        continue
      if ((file.value && row.p !== file.value) || !row.query.includes(q)) continue
      const btn = lvButton(list, '', async () => {
        if (row !== current && (await discard())) select(row)
      })
      btn.classList.toggle('on', row === current)
      btn.title = row.id
      lv(btn, 'small', area(row.p) + '  ·  ' + (row.count ? 'Реплик ' + row.count : 'Сценарий'))
      lv(btn, 'span', row.label)
    }
    if (!list.childElementCount) lv(list, 'p', 'Ничего не найдено')
    list.scrollTop = y
  }
  kind.onchange = () => {
    index()
    if (
      current &&
      !dirty &&
      kind.value &&
      (kind.value === 'start_dialog' ? starts : actors).has(current.id)
    ) {
      first = kind.value === 'start_dialog'
      render()
    }
  }
  file.onchange = search.oninput = index
  const discard = () =>
    !dirty || compassPrompt('Отменить несохранённые изменения диалога?', 'Отменить изменения')
  function select(row) {
    current = row
    if (table) status('')
    d = DialogData.parse(docs.get(row.p), row.node, src.cat.strings)
    first = kind.value ? kind.value === 'start_dialog' : starts.has(d.id)
    focus = d.phrases.find((p) => p.id === '0') || d.phrases[0]
    zoom = null
    scroll = null
    dirty = false
    index()
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
    render()
    controls()
  }
  $('talkReset').onclick = async () => {
    if (await discard()) select(current || rows[0])
  }
  $('talkNew').onclick = async () => {
    if (!(await discard())) return
    const p = file.value || rows.find((r) => r.p.endsWith('/dialogs.xml'))?.p || rows[0].p
    const modal = logicPopup('Новый диалог')
    modal.classList.add('talkModal')
    lv(modal, 'label', 'Техническое имя для привязки к НПС')
    const input = lv(modal, 'input')
    input.placeholder = 'my_dialog'
    lv(modal, 'small', 'Раздел · ' + area(p) + ' · ' + p.split('/').pop())
    const error = lv(modal, 'output')
    lvButton(modal, 'Создать', () => {
      const id = input.value.trim()
      if (!/^[\w.-]+$/.test(id) || rows.some((r) => r.id === id)) {
        error.textContent = 'Нужно уникальное имя латиницей без пробелов'
        return
      }
      modal.close()
      current = null
      d = DialogData.block(null, null, id)
      d.removed = []
      focus = DialogData.block(null, null, '0')
      d.phrases = [focus]
      d.path = p
      build = true
      first = false
      scroll = null
      zoom = 1
      index()
      changed()
      render()
    }).className = 'primary'
    input.focus()
  }
  $('talkBuild').onclick = () => {
    build = true
    render()
  }
  $('talkRead').onclick = () => {
    build = false
    render()
  }
  function render() {
    view.replaceChildren()
    tools.replaceChildren()
    $('talkBuild').classList.toggle('on', build)
    $('talkRead').classList.toggle('on', !build)
    if (!d.phrases.length) {
      lv(view, 'p', 'Этот разговор создаётся игровым сценарием. Заранее заданных реплик нет.')
      return
    }
    const levels = DialogData.layout(d)
    if (build) graph(levels)
    else read()
  }
  const speaker = (p) => (!!(p.depth % 2) !== first ? friend : hero)
  function caption(k) {
    return (
      spec(k)?.name ||
      {
        'dialogs.break_dialog': 'Завершить разговор',
        'dialogs.actor_has_medkit': 'У героя есть аптечка',
        'dialogs.actor_has_money': 'У героя есть деньги',
        'dialogs.actor_has_vodka': 'У героя есть водка',
      }[k] ||
      src.cat.strings.get(k) ||
      QuestLua.title(src, k)
    )
  }
  function spec(fn) {
    const m = /^compass_quests\.talk_(has|lacks|money)_(\w+)$/.exec(fn)
    if (!m) return
    const key = m[2].replace(/_([uhd])/g, (_, k) => ({ u: '_', h: '-', d: '.' })[k])
    if (m[1] === 'money') return { name: 'Деньги от ' + key + ' ₽', ok: () => cash >= +key }
    const has = m[1] === 'has'
    return {
      key,
      name: (has ? 'Есть · ' : 'Нет · ') + (inventory.get(key) || key),
      ok: () => bag.has(key) === has,
    }
  }
  function read() {
    const state = new Set(flags)
    const box = lv(view, 'div', '', 'npTalk'),
      header = lv(box, 'div', '', 'npTalkHead')
    const img = lv(lv(header, 'div', '', 'npcPortrait'), 'img')
    img.src = 'assets/images/npc-avatars/' + (gameId === 'soc' ? 'march' : 'kirill') + '.jpg'
    img.alt = friend
    const identity = lv(header, 'div')
    lv(identity, 'strong', friend)
    lv(
      identity,
      'small',
      test ? 'Проверка условий без запуска скриптов' : 'Просмотр без проверки условий и запуска скриптов',
    )
    const mode = lvSelect(
      tools,
      { start_dialog: 'Старт · начинает НПС', actor_dialog: 'Актор · начинает игрок' },
      first ? 'start_dialog' : 'actor_dialog',
      (v) => {
        first = v === 'start_dialog'
        render()
      },
    )
    mode.setAttribute('aria-label', 'Кто начинает при чтении')
    lvButton(header, 'Условия' + (test ? ' ✓' : ''), sandbox)
    lvButton(header, 'Сначала', render)
    function available(b, flags = state) {
      return (
        !test ||
        (b.has_info.every((k) => flags.has(k)) &&
          b.dont_has_info.every((k) => !flags.has(k)) &&
          b.precondition.every((fn) => spec(fn)?.ok() ?? true))
      )
    }
    function apply(b, flags) {
      if (!test) return
      b.give_info.forEach((k) => flags.add(k))
      b.disable_info.forEach((k) => flags.delete(k))
    }
    const g = dialogTurns(nodesFor(d), ({ p }, via) => {
      if (!test) return true
      const candidate = new Set(state)
      for (const n of via) apply(n.p, candidate)
      return available(p, candidate)
    })
    g.enter = (turn) => {
      for (const n of turn.via) apply(n.p, state)
      apply(turn.p, state)
      focus = turn.p
      scroll = null
    }
    if (!available(d)) g.begin = () => []
    dialogReader(box, {
      speaker: friend,
      graph: () => g,
      greeting: 'Привет! Добро пожаловать в compass!',
      blocked: test ? 'Разговор недоступен при выбранных условиях' : 'Нет доступных реплик',
    })(d.id, first)
  }
  function sandbox() {
    const modal = logicPopup('Условия чтения')
    modal.classList.add('talkModal')
    lv(
      modal,
      'small',
      'Без проверки видны все ветки. Игровые сценарии здесь не запускаются. Выдача и снятие инфопорций действуют до перезапуска чтения.',
    )
    const all = [d, ...d.phrases]
    for (const k of new Set(all.flatMap((b) => [...b.has_info, ...b.dont_has_info])))
      toggle(modal, 'Получено · ' + k, flags, k)
    for (const k of new Set(all.flatMap((b) => b.precondition.map((f) => spec(f)?.key)).filter(Boolean)))
      toggle(modal, 'В рюкзаке · ' + (inventory.get(k) || k), bag, k)
    lv(modal, 'label', 'Деньги, ₽')
    const v = lv(modal, 'input')
    v.type = 'number'
    v.min = 0
    v.value = cash
    for (const on of [true, false])
      lvButton(modal, on ? 'Проверять условия' : 'Показать все ветки', () => {
        cash = +v.value
        test = on
        modal.close()
        render()
      })
  }
  function toggle(parent, name, set, k) {
    const label = lv(parent, 'label'),
      c = lv(label, 'input')
    c.type = 'checkbox'
    c.checked = set.has(k)
    c.onchange = () => (c.checked ? set.add(k) : set.delete(k))
    label.append(name)
  }
  function graph(levels) {
    const map = new Map(d.phrases.map((p) => [p.id, p]))
    const frame = lv(view, 'div', '', 'talkFrame'),
      pan = lv(frame, 'div', '', 'talkPan'),
      board = lv(pan, 'div', '', 'talkBoard'),
      side = lv(frame, 'div', '', 'talkSide')
    side.inert = !table
    lvButton(tools, 'Диалог', () => {
      focus = d
      render()
    })
    for (const factor of [-1, 1])
      lvButton(tools, factor === 1 ? '＋' : '−', () => {
        const before = zoom
        zoom = Math.min(1.5, Math.max(0.4, zoom + factor * 0.1))
        scroll = [
          ((pan.scrollLeft + pan.clientWidth / 2) * zoom) / before - pan.clientWidth / 2,
          ((pan.scrollTop + pan.clientHeight / 2) * zoom) / before - pan.clientHeight / 2,
        ]
        render()
      })
    zoom ??= Math.min(1, Math.max(0.7, (pan.clientWidth - 16) / (284 * Math.min(3, levels.length))))
    board.style.zoom = zoom
    const height = Math.max(
      (pan.clientHeight - 18) / zoom,
      Math.max(...levels.map((l) => l.length)) * 146 + 60,
    )
    board.style.width = levels.length * 284 + 'px'
    board.style.height = height + 'px'
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    board.append(svg)
    const menu = lv(board, 'div', '', 'talkMenu')
    menu.popover = 'auto'
    const wire = document.createElementNS(svg.namespaceURI, 'path')
    wire.classList.add('talkWire')
    const cards = new Map()
    let source = null,
      cursor = null
    function cancel() {
      wire.remove()
      menu.hidePopover()
      source = null
      board.classList.remove('linking')
      for (const card of cards.values()) card.classList.remove('target', 'origin')
    }
    function drawWire() {
      if (!source || !cursor) return
      const { x, y } = new DOMPoint(cursor.clientX, cursor.clientY).matrixTransform(
        svg.getScreenCTM().inverse(),
      )
      const a = source.x + 220,
        b = source.y + 53,
        dx = Math.max(32, Math.abs(x - a) / 2)
      wire.setAttribute('d', `M${a} ${b} C${a + dx} ${b} ${x - dx} ${y} ${x} ${y}`)
    }
    function canLink(from, to) {
      return from !== to && !from.next.includes(to.id)
    }
    function begin(p, e) {
      cancel()
      source = p
      board.classList.add('linking')
      cards.get(p).classList.add('origin')
      for (const [q, card] of cards) card.classList.toggle('target', canLink(p, q))
      svg.append(wire)
      cursor = e
      drawWire()
      pan.focus({ preventScroll: true })
    }
    pan.tabIndex = 0
    frame.onkeydown = (e) => {
      if (e.key === 'Escape') cancel()
    }
    frame.onpointermove = (e) => {
      if (source) {
        cursor = e
        drawWire()
      }
    }
    pan.oncontextmenu = (e) => {
      if (!source) return
      e.preventDefault()
      cancel()
    }
    board.title = 'ПКМ по реплике — связать с другой. Esc — отменить.'

    for (const [i, col] of levels.entries())
      col.forEach((p, j) => {
        p.x = 26 + i * 284
        p.y = 30 + ((height - 60) / col.length) * (j + 0.5) - 53
      })
    function jump(p) {
      focus = p
      scroll = [
        Math.max(0, (p.x + 110) * zoom - pan.clientWidth / 2),
        Math.max(0, (p.y + 53) * zoom - pan.clientHeight / 2),
      ]
      render()
    }
    for (const p of d.phrases) {
      for (const k of p.next) {
        const q = map.get(k)
        if (!q) continue
        const path = document.createElementNS(svg.namespaceURI, 'path')
        const x = p.x + 220,
          y = p.y + 53,
          u = q.x,
          v = q.y + 53
        path.setAttribute(
          'd',
          u > x
            ? 'M' + x + ' ' + y + ' C' + (x + 35) + ' ' + y + ' ' + (u - 35) + ' ' + v + ' ' + u + ' ' + v
            : 'M' + x + ' ' + y + ' h18 V' + (p.y - 16) + ' H' + (u - 18) + ' V' + v + ' h18',
        )
        if (p === focus || q === focus) path.classList.add('active')
        svg.append(path)
      }
      const card = lvButton(board, '', () => {
        if (source) {
          if (!canLink(source, p)) return cancel()
          source.next.push(p.id)
          focus = source
          changed()
          cancel()
          return render()
        }
        focus = p
        render()
      })
      cards.set(p, card)
      card.oncontextmenu = (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (source) return cancel()
        menu.replaceChildren()
        const command = lvButton(menu, 'Связать с…', (ev) => begin(p, ev))
        command.disabled = !table || !!p.node?.single || !d.phrases.some((q) => canLink(p, q))
        menu.showPopover()
        menu.style.left = Math.max(0, Math.min(e.clientX, innerWidth - menu.offsetWidth - 6)) + 'px'
        menu.style.top = Math.max(0, Math.min(e.clientY, innerHeight - menu.offsetHeight - 6)) + 'px'
      }
      card.className = 'talkNode' + (p === focus ? ' on' : '') + (speaker(p) === hero ? ' player' : '')
      card.style.left = p.x + 'px'
      card.style.top = p.y + 'px'
      lv(
        card,
        'strong',
        (p.id === '0' ? 'Начало · ' : '№ ' + p.id + ' · ') + (p.detached ? 'Нет связи' : speaker(p)),
      )
      lv(card, 'span', textOf(p))
      card.title = textOf(p)
      if (Object.keys(labels).some((f) => p[f].length)) lv(card, 'b', '◆')
    }
    if (!scroll) {
      const center = focus === d ? d.phrases.find((p) => p.id === '0') : focus
      scroll = [
        Math.max(0, ((center?.x || 0) + 110) * zoom - pan.clientWidth / 2),
        Math.max(0, (center?.y + 53 || height / 2) * zoom - pan.clientHeight / 2),
      ]
    }
    pan.scrollTo(...scroll)
    pan.onscroll = () => {
      if (pan.isConnected) {
        scroll = [pan.scrollLeft, pan.scrollTop]
        drawWire()
      }
    }
    pan.onpointerdown = (e) => {
      if (e.button !== 0 || e.target.closest('button')) return
      pan.setPointerCapture(e.pointerId)
      const x = pan.scrollLeft + e.clientX,
        y = pan.scrollTop + e.clientY
      pan.onpointermove = (m) => {
        if (pan.hasPointerCapture(m.pointerId)) pan.scrollTo(x - m.clientX, y - m.clientY)
      }
    }
    const b = focus || d
    lv(side, 'strong', b === d ? 'Весь диалог' : 'Реплика № ' + b.id + ' · ' + speaker(b))
    const technical = lv(side, 'details')
    lv(technical, 'summary', 'Имя диалога')
    lv(technical, 'small', d.id)
    if (b === d) {
      lv(side, 'label', 'Кто начинает при чтении')
      lvSelect(side, { 0: hero, 1: friend }, String(+first), (k) => {
        first = !!+k
        render()
      })
      const start = d.phrases.find((p) => p.id === '0')
      const flag = 'compass_seen_' + d.id
      if (start) {
        const once = d.dont_has_info.includes(flag) && start.give_info.includes(flag)
        const btn = lvButton(side, (once ? '✓ ' : '') + 'Показать один раз', () => {
          for (const [obj, f] of [
            [d, 'dont_has_info'],
            [start, 'give_info'],
          ]) {
            obj[f] = obj[f].filter((k) => k !== flag)
            if (!once) obj[f].push(flag)
          }
          changed()
          render()
        })
        btn.disabled = !docs.has(infoPath) || start.node?.single || !/^[\w.-]+$/.test(d.id)
        btn.title = btn.disabled
          ? 'Нет доступного файла инфопорций или начальной реплики'
          : 'После первой реплики герой получает отметку, скрывающую диалог'
      }
      lv(side, 'small', 'В игре начало зависит от привязки в редакторе НПС.')
    } else {
      if (b.node?.single) {
        lv(side, 'p', 'Пустая служебная реплика')
        return
      }
      const input = lv(side, 'textarea')
      input.rows = 4
      input.value = b.value
      input.placeholder = 'Введите реплику…'
      input.oninput = () => {
        b.value = input.value
        board.querySelector('.on span').textContent = textOf(b)
        changed()
      }
      if (b.dynamic) lv(side, 'small', 'Сценарий может заменить этот текст в игре.')
      lv(side, 'strong', 'Продолжение')
      for (const [i, k] of b.next.entries()) {
        const row = lv(side, 'div', '', 'talkLine'),
          q = map.get(k)
        lvButton(row, '№ ' + k + ' · ' + (q ? textOf(q) : 'Нет блока'), () => q && jump(q))
        lvButton(row, '×', () => {
          b.next.splice(i, 1)
          changed()
          render()
        }).title = 'Убрать связь'
      }
      lvButton(side, '＋ Новая реплика', () => {
        let i = 1
        while (map.has(String(i))) i++
        const p = DialogData.block(null, null, String(i))
        d.phrases.push(p)
        b.next.push(p.id)
        changed()
        focus = p
        scroll = null
        render()
        view.querySelector('textarea')?.focus()
      })
      if (d.phrases.some((p) => canLink(b, p))) lvButton(side, 'Связать с…', (e) => begin(b, e))
      const end = lvButton(side, (b.is_final[0] === '1' ? '✓ ' : '') + 'Завершить разговор', () => {
        b.is_final = b.is_final[0] === '1' ? [] : ['1']
        changed()
        render()
      })
      end.disabled = gameId !== 'cop'
      end.title = end.disabled ? 'Доступно в «Зове Припяти»' : 'Признак финальной реплики'
    }
    lv(side, 'strong', 'Условия и действия')
    for (const [f, label] of Object.entries(labels))
      for (const [i, k] of b[f].entries()) {
        const line = lv(side, 'div', '', 'talkLine'),
          text = caption(k)
        const t = lv(line, 'span', label + ' · ' + text)
        t.title = k
        lvButton(line, '×', () => {
          b[f].splice(i, 1)
          changed()
          render()
        }).title = 'Убрать'
      }
    lvButton(side, '＋ Условие или действие', () => rules(b))
    if (b !== d && b.id !== '0')
      lvButton(side, 'Удалить реплику', async () => {
        if (!(await compassPrompt('Удалить реплику и все её связи?', 'Удалить'))) return
        if (b.node) d.removed.push(b.node)
        d.phrases = d.phrases.filter((p) => p !== b)
        for (const p of d.phrases) p.next = p.next.filter((k) => k !== b.id)
        focus = map.get('0') || d
        changed()
        render()
      })
  }
  function choose(title, items, done) {
    const modal = logicPopup(title)
    modal.classList.add('talkModal')
    const input = lv(modal, 'input')
    input.placeholder = 'Поиск…'
    const results = lv(modal, 'div', '', 'talkResults')
    input.oninput = () => {
      results.replaceChildren()
      for (const [k, label] of items)
        if (
          (label + ' ' + k + ' ' + (examples.get(k) || ''))
            .toLowerCase()
            .includes(input.value.trim().toLowerCase())
        ) {
          const btn = lvButton(results, label, () => {
            modal.close()
            done(k)
          })
          btn.title = k
          if (examples.has(k))
            lv(btn, 'small', 'Встречается в разговоре «' + examples.get(k).slice(0, 115) + '»')
        }
      if (!results.childElementCount) lv(results, 'small', 'Ничего не найдено')
    }
    input.oninput()
    input.focus()
  }
  function rules(b) {
    const modal = logicPopup('Условия и действия')
    modal.classList.add('talkModal')
    function add(f, k) {
      if (!b[f].includes(k)) {
        b[f].push(k)
        changed()
      }
      modal.close()
      render()
    }
    for (const [f, label] of Object.entries(labels)) {
      if (b === d && ['give_info', 'disable_info', 'action'].includes(f)) continue
      const pool = funcs[f] || infos
      const btn = lvButton(modal, label, () =>
        choose(
          label,
          [...pool].sort().map((k) => [k, caption(k)]),
          (k) => add(f, k),
        ),
      )
      btn.disabled = !pool.size
      if (!pool.size) btn.title = 'В файлах игры не найдено'
    }
    for (const [k, name] of [
      ['has', 'Есть предмет'],
      ['lacks', 'Нет предмета'],
    ]) {
      const items = [...inventory].filter(([id]) => /^[\w.-]+$/.test(id))
      lvButton(modal, name, () =>
        choose(name, items, (id) =>
          add(
            'precondition',
            'compass_quests.talk_' +
              k +
              '_' +
              id.replaceAll('_', '_u').replaceAll('-', '_h').replaceAll('.', '_d'),
          ),
        ),
      ).disabled = !items.length
    }
    const money = lv(modal, 'div', '', 'talkLine'),
      v = lv(money, 'input')
    v.type = 'number'
    v.min = 1
    v.max = 99999999
    v.value = 1000
    lvButton(money, 'Деньги от, ₽', () => {
      if (v.reportValidity() && +v.value > 0)
        add('precondition', 'compass_quests.talk_money_' + Number(v.value))
    })
  }
  async function plan(p, next) {
    let dir = src.root
    for (const part of p.split('/').slice(0, -1)) dir = await child(dir, part, true)
    const before = docs.get(p),
      handle = await child(dir, p.split('/').pop())
    await verify(handle, before.bytes, 'Файл изменился на диске · ' + p)
    return { dir, handle, p, before, next }
  }
  $('talkSave').onclick = async () => {
    if (!dirty || busy) return
    busy = true
    controls()
    try {
      check(src.root.kind === 'directory', 'Укажите папку игры')
      const p = current?.p || d.path,
        doc = docs.get(p)
      check(!project?.logicFiles?.has(p), 'Сначала сохраните изменения файла в мини-СДК')
      const { text, edits } = DialogData.build(doc, d, src.cat.strings)
      const next = NpcXml.open(NpcXml.encode(text, doc.encoding))
      const parsed = next.roots
        .flatMap((r) => (r.name === 'dialog' ? [r] : r.children))
        .find((n) => n.name === 'dialog' && n.tag.match(/\bid\s*=\s*["']([^"']+)/)?.[1] === d.id)
      check(parsed, 'Не удалось проверить диалог')
      const blocks = new Map()
      for (const b of [d, ...d.phrases])
        for (const key of b.precondition) {
          const rule = spec(key)
          if (!rule) continue
          const name = key.split('.')[1]
          check(rule.key ? /^[\w.-]+$/.test(rule.key) : /^talk_money_\d+$/.test(name), 'Некорректное условие')
          const expr = rule.key
            ? 'db.actor:object("' + rule.key + '") ' + (name.startsWith('talk_has_') ? '~=' : '==') + ' nil'
            : 'db.actor:money() >= ' + name.slice(11)
          blocks.set(key, 'function ' + name + '()\n    return db.actor ~= nil and ' + expr + '\nend')
        }
      await allow(src.root, 'readwrite')
      const plans = [await plan(p, next)]
      if (Object.keys(edits).length)
        plans.push(await plan(table, NpcXml.translations(docs.get(table), null, edits).result))
      const flag = 'compass_seen_' + d.id
      const createFlag =
        !infos.has(flag) &&
        [d, ...d.phrases].some((b) =>
          [...b.has_info, ...b.dont_has_info, ...b.give_info, ...b.disable_info].includes(flag),
        )
      if (createFlag) {
        check(/^[\w.-]+$/.test(flag) && docs.has(infoPath), 'Не удалось зарегистрировать инфопорцию')
        check(!project?.logicFiles?.has(infoPath), 'Сначала сохраните инфопорции в мини-СДК')
        const info = docs.get(infoPath),
          at = info.roots.find((n) => n.name === 'game_information_portions').close
        const updated =
          info.text.slice(0, at) + '    <info_portion id="' + flag + '"/>\r\n' + info.text.slice(at)
        plans.push(await plan(infoPath, NpcXml.open(NpcXml.encode(updated, info.encoding))))
      }
      const lua = await QuestLua.plan(src.root, document.createElement('div'), blocks)
      if (lua) plans.push(lua)
      await commitQuests(plans)
      if (createFlag) infos.add(flag)
      document.dispatchEvent(
        new CustomEvent('compassDialogSaved', { detail: { root: src.root, p, text: next.text, edits } }),
      )
      for (const a of plans) if (!a.created && a.next.roots) docs.set(a.p, a.next)
      for (const [k, v] of Object.entries(edits)) src.cat.strings.set(k, v)
      const nodes = next.roots
        .flatMap((r) => (r.name === 'dialog' ? [r] : r.children))
        .filter((n) => n.name === 'dialog')
      for (const row of rows.filter((r) => r.p === p))
        row.node = nodes.find((n) => n.tag.match(/\bid\s*=\s*["']([^"']+)/)?.[1] === row.id)
      const created = !current
      if (created)
        for (const option of file.options)
          if (option.value === p) option.text = area(p) + ' · ' + nodes.length
      if (created) {
        current = { id: d.id, p }
        rows.unshift(current)
        kind.value = file.value = ''
        search.value = ''
      }
      Object.assign(current, {
        node: parsed,
        label: title(d),
        count: d.phrases.length,
        query: [d.id, ...d.phrases.map((p) => p.value)].join(' ').toLowerCase(),
      })
      select(current)
      status(created ? 'Сохранено. Подключите диалог в редакторе НПС · ' + d.id : 'Диалог сохранён')
    } catch (e) {
      status('Не удалось сохранить. ' + e.message)
    } finally {
      busy = false
      controls()
    }
  }
})()
