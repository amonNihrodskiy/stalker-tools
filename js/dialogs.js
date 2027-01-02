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
  const customFile = (p) => docs.get(p)?.text.includes('<!-- ' + EditorFiles.marker + ' -->')
  const area = (p) => customFile(p) ? p.split('/').pop() :
    areas[
      p
        .split('/')
        .pop()
        .replace(/^(dialogs|info)_?/, '')
        .replace('.xml', '')
    ] || (/\/dialogs.xml$/.test(p) ? 'Общие' : 'Прочее')
  const ruleset = createQuestRules()
  const examples = new Map(),
    infoSources = new Map(),
    quantities = new Map()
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
    clearHistory()
    src = current = d = focus = null
    dirty = false
    rows = []
    docs.clear()
    starts.clear()
    actors.clear()
    kind.value = ''
    infos.clear()
    examples.clear()
    infoSources.clear()
    quantities.clear()
    inventory.clear()
    flags.clear()
    bag.clear()
    cash = 0
    test = false
    for (const set of Object.values(funcs)) set.clear()
    file.value = ''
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
  panel.onkeydown = (e) => {
    e.stopPropagation()
    if (!build || busy || !(e.ctrlKey || e.metaKey) || e.target.closest('input,textarea,[contenteditable]'))
      return
    if (e.code !== 'KeyZ' && e.code !== 'KeyY') return
    e.preventDefault()
    travel(e.code === 'KeyY' || e.shiftKey)
  }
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
      await ruleset.load(src)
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
        for (const m of plain.matchAll(/<info_portion\s+[^>]*?\bid\s*=\s*["']([^"']+)/g)) {
          infos.add(m[1])
          infoSources.set(m[1], p)
        }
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

      for (const p of paths) {
        const doc = docs.get(p)
        if (!doc || p === table) continue
        const nodes = doc.roots.flatMap((n) =>
          n.name === 'dialog' ? [n] : n.children.filter((c) => c.name === 'dialog'),
        )
        if (!nodes.length) continue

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
            scripted: !obj.phrases.length || node.children.some((c) => c.name === 'init_func'),
            query: [obj.id, ...obj.phrases.map((p) => p.value)].join(' ').toLowerCase(),
          })
        }
      }
      const empty = [...docs.keys()].find(customFile)
      check(rows.length || empty, 'В папке игры не найдены диалоги')
      $('talkWork').hidden = false
      if (!rows.length) openEmpty(empty)
      else select(rows.find((r) => r.count > 4 && r.count < 15 && /[а-яё]/i.test(r.label)) || rows[0])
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
  const kinds = {
    start_dialog: 'Старт · начинает НПС',
    actor_dialog: 'Актор · начинает игрок',
    script: 'Скриптовые',
    other: 'Прочее',
  }
  function matchesType(row, value) {
    if (row.scripted) return value === 'script'
    if (value === 'start_dialog') return starts.has(row.id)
    if (value === 'actor_dialog') return actors.has(row.id)
    return value === 'other' && !starts.has(row.id) && !actors.has(row.id)
  }
  function inSection(row) {
    return area(row.p) === file.value
  }
  function role(row) {
    if (starts.has(row.id) && actors.has(row.id)) return 'НПС или игрок'
    if (starts.has(row.id)) return 'Начинает НПС'
    if (actors.has(row.id)) return 'Начинает игрок'
    return row.scripted ? 'По сценарию' : 'Нет привязки'
  }
  function openEmpty(p) {
    clearHistory()
    current = focus = null
    d = { path: p, phrases: [] }
    dirty = false
    file.value = area(p)
    kind.value = 'other'
    search.value = ''
    index()
    view.replaceChildren()
    tools.replaceChildren()
    lv(view, 'p', 'В файле пока нет диалогов. Нажмите «Новый диалог».')
    controls()
    status('')
  }
  function openFilter(button, title, options) {
    async function createFile(modal) {
      if (!(await discard())) return
      EditorFiles.ask(src, 'dialog', ({ path, bytes }) => {
        docs.set(path, NpcXml.open(bytes))
        modal.close()
        openEmpty(path)
        $('talkNew').click()
      })
    }
    async function choose(v) {
      if (button.value === v || !(await discard())) return
      button.value = v
      search.value = ''
      list.scrollTop = 0
      const group = rows.filter(inSection)
      if (!group.length) return openEmpty([...docs.keys()].find((p) => area(p) === file.value))
      select(group.find((row) => matchesType(row, kind.value)) || group[0])
    }
    questPicker.sections(title, options, button.value, choose, button === file ? createFile : null)
  }
  file.onclick = () => {
    const sections = new Map()
    for (const p of docs.keys()) if (customFile(p)) sections.set(area(p), 0)
    for (const row of rows) {
      const name = area(row.p)
      sections.set(name, (sections.get(name) || 0) + 1)
    }
    openFilter(
      file,
      'Разделы диалогов',
      [...sections].map(([name, n]) => [name, '▤  ' + name + ' · ' + n]),
    )
  }
  kind.onclick = () =>
    openFilter(
      kind,
      'Тип диалога',
      Object.entries(kinds).flatMap(([v, label]) => {
        const n = rows.filter((r) => inSection(r) && matchesType(r, v)).length
        return n ? [[v, label + ' · ' + n]] : []
      }),
    )
  function speakerPicker(parent) {
    const options = [
      ['start_dialog', kinds.start_dialog],
      ['actor_dialog', kinds.actor_dialog],
    ]
    const active = first ? 'start_dialog' : 'actor_dialog'
    const button = lvButton(parent, 'Просмотр · ' + (first ? 'начинает НПС' : 'начинает игрок'), () =>
      questPicker.sections('Кто начинает при чтении', options, active, (v) => {
        first = v === 'start_dialog'
        render()
      }),
    )
    button.setAttribute('aria-haspopup', 'dialog')
    return button
  }
  function index() {
    file.textContent = '▤  ' + file.value + ' · ' + rows.filter(inSection).length
    kind.textContent =
      kinds[kind.value] + ' · ' + rows.filter((r) => inSection(r) && matchesType(r, kind.value)).length
    const q = search.value.trim().toLowerCase(),
      y = list.scrollTop
    list.replaceChildren()
    for (const row of rows) {
      if (!matchesType(row, kind.value)) continue
      if (!inSection(row) || !row.query.includes(q)) continue
      const btn = lvButton(list, '', async () => {
        if (row !== current && (await discard())) select(row)
      })
      btn.classList.toggle('on', row === current)
      btn.title = row.id + ' · ' + row.p.split('/').pop()
      const head = lv(btn, 'small', '', 'talkRole')
      const badge = lv(head, 'b', role(row))
      if (starts.has(row.id) !== actors.has(row.id)) badge.className = starts.has(row.id) ? 'npc' : 'actor'
      lv(head, 'small', row.count ? 'Реплик · ' + row.count : 'Сценарий')
      lv(btn, 'span', row.label)
    }
    if (!list.childElementCount) lv(list, 'p', 'Ничего не найдено')
    list.scrollTop = y
  }
  search.oninput = index
  const discard = () =>
    !dirty || compassPrompt('Отменить несохранённые изменения диалога?', 'Отменить изменения')
  function select(row) {
    clearHistory()
    current = row
    if (table) status('')
    d = DialogData.parse(docs.get(row.p), row.node, src.cat.strings)
    loadLayout()
    file.value = area(row.p)
    if (!matchesType(row, kind.value)) kind.value = Object.keys(kinds).find((k) => matchesType(row, k))
    first = starts.has(d.id) && kind.value !== 'actor_dialog'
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
    if (!(await discard())) return
    if (!current && customFile(d.path) && !rows.some(inSection)) openEmpty(d.path)
    else select(current || rows[0])
  }
  $('talkNew').onclick = async () => {
    if (!(await discard())) return
    const paths = [...new Set(rows.filter(inSection).map((r) => r.p))]
    if (!paths.length && d?.path) paths.push(d.path)
    let p = current?.p || d.path || paths[0]
    const modal = logicPopup('Новый диалог')
    modal.classList.add('talkModal')
    lv(modal, 'label', 'Техническое имя для привязки к НПС')
    const input = lv(modal, 'input')
    input.placeholder = 'my_dialog'
    lv(modal, 'small', 'Раздел · ' + area(p))
    if (paths.length === 1) lv(modal, 'small', p.split('/').pop())
    else {
      const pick = lvButton(modal, p.split('/').pop(), () =>
        questPicker.sections(
          'Файл диалога',
          paths.map((path) => [path, path.split('/').pop()]),
          p,
          (path) => {
            p = path
            pick.textContent = p.split('/').pop()
          },
        ),
      )
    }
    const error = lv(modal, 'output')
    lvButton(modal, 'Создать', () => {
      const id = input.value.trim()
      if (!/^[\w.-]+$/.test(id) || rows.some((r) => r.id === id)) {
        error.textContent = 'Нужно уникальное имя латиницей без пробелов'
        return
      }
      modal.close()
      clearHistory()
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
    const rule = ruleset.rules.get(fn)
    if (rule) {
      const name = questPicker.describeRule(rule)
      if (rule.kind === 'absent') return { key: rule.value, name, ok: () => !bag.has(rule.value) }
      if (rule.kind === 'money')
        return {
          name,
          ok: () =>
            ({
              '>=': cash >= rule.amount,
              '<=': cash <= rule.amount,
              '==': cash === rule.amount,
              '>': cash > rule.amount,
              '<': cash < rule.amount,
            })[rule.op],
        }
      return { name, ok: () => true }
    }
    const item = QuestLua.parse(fn)
    if (item && !item.action)
      return {
        name: QuestLua.title(src, fn),
        key: item.item,
        ok: () => bag.has(item.item) && (quantities.get(item.item) || 1) >= item.count,
      }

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
    const mode = speakerPicker(tools)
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
    for (const k of new Set(all.flatMap((b) => b.precondition.map((f) => spec(f)?.key)).filter(Boolean))) {
      toggle(modal, 'В рюкзаке · ' + (inventory.get(k) || k), bag, k)
      if (
        all.some((b) =>
          b.precondition.some((fn) => {
            const it = QuestLua.parse(fn)
            return it?.item === k && it.count > 1
          }),
        )
      ) {
        const count = lv(modal, 'input')
        count.type = 'number'
        count.min = 1
        count.value = quantities.get(k) || 1
        count.oninput = () => quantities.set(k, Math.max(1, +count.value))
      }
    }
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
  // Screen layout belongs to the editor, never to the game's XML.
  const past = [],
    future = []
  function clearHistory() {
    past.length = future.length = 0
  }
  // Copy editable lists while keeping the source XML nodes used for patching.
  function snapshot() {
    const copy = (b) =>
      Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Array.isArray(v) ? v.slice() : v]))
    const data = copy(d)
    data.phrases = d.phrases.map(copy)
    return { data, selected: d.phrases.indexOf(focus), dirty }
  }
  function checkpoint() {
    past.push(snapshot())
    if (past.length > 50) past.shift()
    future.length = 0
    historyButtons()
  }
  function historyButtons() {
    const undo = tools.querySelector('.talkUndo'),
      redo = tools.querySelector('.talkRedo')
    if (undo) undo.disabled = !past.length
    if (redo) redo.disabled = !future.length
  }
  function travel(forward) {
    const state = (forward ? future : past).pop()
    if (!state) return
    const target = forward ? past : future
    target.push(snapshot())
    d = state.data
    focus = d.phrases[state.selected] || d
    dirty = state.dirty
    controls()
    status('')
    render()
    saveLayout()
  }
  function layoutKey() {
    return JSON.stringify(['compass.dialog.layout', gameId, src.root?.name, current.p, current.id])
  }
  function loadLayout() {
    try {
      const positions = new Map(JSON.parse(localStorage.getItem(layoutKey())))
      for (const p of d.phrases) {
        const pair = positions.get(p.id)
        if (
          Array.isArray(pair) &&
          pair.length === 2 &&
          pair.every((v) => Number.isFinite(v) && v >= 0 && v < 1000000)
        )
          [p.x, p.y] = pair
      }
    } catch {
      /* Storage may be unavailable or contain outdated data. */
    }
  }
  function saveLayout(saved = false) {
    if (!current || (dirty && !saved)) return
    try {
      const positions = d.phrases
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
        .map((p) => [p.id, [p.x, p.y]])
      if (positions.length) localStorage.setItem(layoutKey(), JSON.stringify(positions))
    } catch {
      status('Браузер не сохранил расположение блоков')
    }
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
    for (const [forward, label, title] of [
      [false, '↶', 'Отменить (Ctrl+Z)'],
      [true, '↷', 'Повторить (Ctrl+Y)'],
    ]) {
      const button = lvButton(tools, label, () => travel(forward))
      button.className = forward ? 'talkRedo' : 'talkUndo'
      button.title = title
      button.setAttribute('aria-label', title)
    }
    historyButtons()
    lvButton(tools, 'Выровнять', () => {
      checkpoint()
      for (const p of d.phrases) {
        delete p.x
        delete p.y
      }
      scroll = null
      render()
      saveLayout()
    }).title = 'Расставить блоки по порядку реплик'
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

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    board.append(svg)
    const menu = lv(frame, 'div', '', 'talkMenu')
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
    if (document.activeElement === document.body) pan.focus({ preventScroll: true })
    frame.onkeydown = (e) => {
      if (e.key === 'Escape') cancel()
    }
    frame.onpointermove = (e) => {
      if (source) {
        cursor = e
        drawWire()
      }
    }
    const lines = []
    const boundFirst = (first ? starts : actors).has(d.id)
    for (const [i, col] of levels.entries())
      col.forEach((p, j) => {
        p.x ??= 26 + i * 284
        p.y ??= 30 + ((height - 60) / col.length) * (j + 0.5) - 53
      })
    function resize() {
      board.style.width = Math.max(...d.phrases.map((p) => p.x + 355), pan.clientWidth / zoom - 1) + 'px'
      board.style.height = Math.max(...d.phrases.map((p) => p.y + 210), pan.clientHeight / zoom - 1) + 'px'
    }
    resize()
    function position(e) {
      return new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse())
    }
    function popup(e, commands) {
      e.preventDefault()
      e.stopPropagation()
      if (source) return cancel()
      menu.replaceChildren()
      for (const [title, fn, disabled] of commands) {
        const b = lvButton(menu, title, (event) => {
          menu.hidePopover()
          fn(event)
        })
        b.disabled = !table || !!disabled
      }
      menu.showPopover()
      menu.style.left = Math.max(0, Math.min(e.clientX, innerWidth - menu.offsetWidth - 6)) + 'px'
      menu.style.top = Math.max(0, Math.min(e.clientY, innerHeight - menu.offsetHeight - 6)) + 'px'
    }
    pan.oncontextmenu = (e) => {
      const { x, y } = position(e)
      popup(e, [
        [
          'Создать новый блок',
          () => {
            let i = 1
            while (map.has(String(i))) i++
            const p = DialogData.block(null, null, String(i))
            p.x = Math.max(12, x - 110)
            p.y = Math.max(20, y - 53)
            checkpoint()
            d.phrases.push(p)
            focus = p
            changed()
            render()
            view.querySelector('textarea')?.focus({ preventScroll: true })
          },
        ],
      ])
    }
    board.title = 'ПКМ — создать блок. Перетащите блок левой кнопкой мыши.'
    function redraw({ p, q, path, hit }) {
      const x = p.x + 220,
        y = p.y + 53,
        u = q.x,
        v = q.y + 53
      const bend = Math.max(36, (u - x) * 0.45)
      const top = Math.min(p.y, q.y) - 14
      const curve =
        u > x
          ? `M${x} ${y} C${x + bend} ${y} ${u - bend} ${v} ${u} ${v}`
          : `M${x} ${y} C${x + 42} ${y} ${x + 42} ${top} ${x} ${top} H${u} C${u - 42} ${top} ${u - 42} ${v} ${u} ${v}`
      for (const el of [path, hit]) el.setAttribute('d', curve)
    }
    function draggable(p, card) {
      card.onpointerdown = (e) => {
        if (e.button !== 0 || source) return
        const start = position(e),
          x = p.x,
          y = p.y
        const related = lines.filter((l) => l.p === p || l.q === p)
        card.setPointerCapture(e.pointerId)
        card.onpointermove = (m) => {
          if (!card.hasPointerCapture(m.pointerId)) return
          const pt = position(m)
          if (!card.classList.contains('moving') && Math.hypot(pt.x - start.x, pt.y - start.y) < 4) return
          if (!card.classList.contains('moving')) checkpoint()
          card.classList.add('moving')
          p.x = Math.max(12, x + pt.x - start.x)
          p.y = Math.max(20, y + pt.y - start.y)
          card.style.left = p.x + 'px'
          card.style.top = p.y + 'px'
          related.forEach(redraw)
          resize()
        }
        card.onlostpointercapture = () => {
          card.onpointermove = null
          card.classList.remove('moving')
          if (x !== p.x || y !== p.y) saveLayout()
          scroll = [pan.scrollLeft, pan.scrollTop]
        }
      }
    }
    async function removeBlock(p) {
      const replacement =
        p.id === '0'
          ? p.next.map((k) => map.get(k)).find((q) => q && q !== p) || d.phrases.find((q) => q !== p)
          : null
      const message =
        'Удалить блок № ' +
        p.id +
        ' и все его связи?' +
        (replacement ? ' Началом станет блок № ' + replacement.id + '.' : '')
      if (!(await compassPrompt(message, 'Удалить'))) return
      checkpoint()
      if (p.node) d.removed.push(p.node)
      d.phrases = d.phrases.filter((q) => q !== p)
      for (const q of d.phrases)
        q.next = q.next.filter((k) => k !== p.id).map((k) => (k === replacement?.id ? '0' : k))
      if (replacement) replacement.id = '0'
      focus = replacement || map.get('0') || d
      changed()
      render()
    }
    for (const p of d.phrases) {
      for (const [i, k] of p.next.entries()) {
        const q = map.get(k)
        if (!q) continue
        const path = document.createElementNS(svg.namespaceURI, 'path'),
          hit = path.cloneNode()
        if (p === focus || q === focus) path.classList.add('active')
        hit.classList.add('talkHit')
        hit.oncontextmenu = (e) =>
          popup(e, [
            [
              'Убрать связь',
              () => {
                checkpoint()
                p.next.splice(i, 1)
                focus = p
                changed()
                render()
              },
            ],
          ])
        const edge = { p, q, path, hit }
        lines.push(edge)
        redraw(edge)
        svg.append(hit, path)
      }
      const card = lvButton(board, '', () => {
        if (source) {
          if (!canLink(source, p)) return cancel()
          checkpoint()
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
      draggable(p, card)
      card.oncontextmenu = (e) =>
        popup(e, [
          ['Связать с…', (ev) => begin(p, ev), p.node?.single || !d.phrases.some((q) => canLink(p, q))],
          ['Удалить блок', () => removeBlock(p), d.phrases.length === 1],
        ])
      card.className = 'talkNode' + (p === focus ? ' on' : '') + (speaker(p) === hero ? ' player' : '')
      card.style.left = p.x + 'px'
      card.style.top = p.y + 'px'
      lv(
        card,
        'strong',
        p.id === '0'
          ? (boundFirst ? 'Начало · ' : 'Просмотр · ') + (first ? 'НПС' : 'Игрок')
          : '№ ' + p.id + ' · ' + (p.detached ? 'Нет связи' : speaker(p)),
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
    lv(side, 'small', current ? role(current) : 'Нет привязки')
    const technical = lv(side, 'details')
    lv(technical, 'summary', 'Имя диалога')
    lv(technical, 'small', d.id)
    if (b === d) {
      lv(side, 'label', 'Кто начинает при чтении')
      speakerPicker(side)
      const start = d.phrases.find((p) => p.id === '0')
      const flag = 'compass_seen_' + d.id
      if (start) {
        const once = d.dont_has_info.includes(flag) && start.give_info.includes(flag)
        const btn = lvButton(side, (once ? '✓ ' : '') + 'Показать один раз', () => {
          checkpoint()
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
      let typing = false
      input.onblur = () => {
        typing = false
      }
      input.oninput = () => {
        if (!typing) checkpoint()
        typing = true
        b.value = input.value
        board.querySelector('.on span').textContent = textOf(b)
        changed()
      }
      if (b.dynamic) lv(side, 'small', 'Сценарий может заменить этот текст в игре.')
    }
    const sections = [
      ['Условия', ['has_info', 'dont_has_info', 'precondition']],
      ['Действия', ['give_info', 'disable_info', 'action', 'is_final']],
    ]
    for (const [name, fields] of sections) {
      const action = name === 'Действия'
      if (action && b === d) continue
      const box = lv(side, 'section', '', 'qBlock')
      const h = lv(box, 'h3', name)
      const plus = lvButton(h, '＋', () => rules(b, action))
      plus.title = action ? 'Добавить действие' : 'Добавить условие'
      plus.setAttribute('aria-label', plus.title)
      let count = 0
      for (const f of fields)
        for (const [i, k] of b[f].entries()) {
          count++
          const line = questPicker.row(box)
          const chip = lvButton(line, '', () => rules(b, action, f, i))
          chip.className = 'qChoice'
          const title = f === 'is_final' ? 'Завершить разговор' : labels[f]
          lv(chip, 'small', (f.includes('info') ? '◆  ' : '⚙  ') + title)
          if (f !== 'is_final') lv(chip, 'span', caption(k))
          chip.title = 'Заменить · ' + k
          const del = lvButton(line, '', () => {
            checkpoint()
            b[f].splice(i, 1)
            changed()
            render()
          })
          del.title = 'Убрать из списка'
          questPicker.pictogram(del, 'M3 6h18M9 6V3h6v3M5 6l2 15h10l2-15M10 10v7m4-7v7')
        }
      if (!count) {
        box.append(plus)
        plus.textContent = '＋ ' + plus.title
        plus.className = 'talkAddRule'
      }
    }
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
  function rules(b, action, field, index) {
    const active = field ? b[field][index] : ''
    const groups = []
    const allowed = action
      ? { give: 'Выдать предмет', give_info: 'Выдать', disable_info: 'Убрать' }
      : {
          has: true,
          absent: true,
          equipped: true,
          info: true,
          missing: true,
          money: true,
          health: true,
          power: true,
          radiation: true,
          hour: true,
          rank: true,
          reputation: true,
          rain: true,
        }
    for (const [icon, name, types] of questPicker.conditions) {
      let filtered = Object.fromEntries(Object.entries(types).filter(([key]) => allowed[key]))
      if (action && types.has) filtered = { give: allowed.give }
      if (action && types.info)
        filtered = { give_info: allowed.give_info, disable_info: allowed.disable_info }
      if (Object.keys(filtered).length) groups.push([icon, name, filtered])
    }
    const script = action ? 'action' : 'precondition'
    groups.push([
      'M8 5l-6 7 6 7M16 5l6 7-6 7M14 3l-4 18',
      'Сценарии',
      { [script]: action ? 'Действие игры' : 'Проверка игры' },
    ])
    if (action) groups.push(['M3 4h18v13H9l-5 4v-4H3Z', 'Разговор', { is_final: 'Завершить разговор' }])
    function accept(f, k) {
      checkpoint()
      if (field === f) b[f][index] = k
      else {
        if (field) b[field].splice(index, 1)
        if (!b[f].includes(k)) b[f].push(k)
      }
      changed()
      render()
    }
    const item = QuestLua.parse(active)
    const previous = ruleset.rules.get(active) || {
      kind: item ? (action ? 'give' : 'has') : { has_info: 'info', dont_has_info: 'missing' }[field] || field,
    }
    const context = {
      active,
      previous,
      groups,
      source: src,
      rules: ruleset,
      accept,
      title: action ? 'Действие реплики' : 'Условие разговора',
      configure(key, host, done) {
        if (key === 'give') {
          lvButton(host, '▣  Выбрать предмет', () =>
            questPicker.give(context, (v) => done('action', v)),
          ).className = 'primary'
        } else if (key === 'is_final') {
          lvButton(host, 'Завершить разговор', () => done('is_final', '1')).disabled = gameId !== 'cop'
          if (gameId !== 'cop') lv(host, 'small', 'Доступно в «Зове Припяти»')
        } else if (key === script) {
          const pool = [...funcs[script]].sort().map((k) => [k, caption(k)])
          lvButton(host, action ? 'Выбрать действие игры' : 'Выбрать проверку игры', () =>
            choose(labels[key], pool, (k) => done(key, k)),
          ).disabled = !pool.length
        } else if (['info', 'missing', 'give_info', 'disable_info'].includes(key)) {
          const f = { info: 'has_info', missing: 'dont_has_info' }[key] || key
          const byFile = new Map([['Все разделы', infos]])
          for (const [id, path] of infoSources) {
            if (!byFile.has(path)) byFile.set(path, new Set())
            byFile.get(path).add(id)
          }
          lvButton(host, '◆  Выбрать инфопорцию', () =>
            pickInfo(active, (v) => done(f, v), false, {
              index: () => ({ ids: infoSources, byFile, missing: [] }),
            }),
          ).className = 'primary'
        } else return false
        return true
      },
    }
    questPicker.open(context)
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
        for (const key of [...b.precondition, ...b.action]) {
          if (QuestLua.parse(key)) {
            blocks.set(key, QuestLua.generate(key).trimEnd())
            continue
          }
          if (ruleset.rules.has(key)) {
            ruleset.emit(key)
            blocks.set(key, ruleset.blocks.get(key))
            continue
          }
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
      if (createFlag) {
        infos.add(flag)
        infoSources.set(flag, infoPath)
      }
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
      if (created) {
        current = { id: d.id, p, scripted: false }
        rows.unshift(current)
        kind.value = 'other'
        search.value = ''
      }
      Object.assign(current, {
        node: parsed,
        label: title(d),
        count: d.phrases.length,
        query: [d.id, ...d.phrases.map((p) => p.value)].join(' ').toLowerCase(),
      })
      saveLayout(true)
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
