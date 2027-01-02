// Each task is an XML fragment. Only splice the edited fragment into the source file.
;(() => {
  const panel = $('quest'),
    body = $('qBody'),
    list = $('qList'),
    search = $('qSearch')
  const files = new Map(),
    infos = new Map(),
    tasks = new Map(),
    pending = new Map(),
    articles = new Map(),
    articleDrafts = new Map(),
    registeredArticles = new Set()
  const status = (text) => ($('qStatus').textContent = text)
  let newsDoc, newsArt, newsText, factions
  let src,
    path,
    task,
    original,
    current,
    busy = false,
    changed = false,
    tables = []
  const registeredInfos = new Set(),
    dialogs = new Map()
  const dirty = () => changed
  const xml = new XMLSerializer()
  const tr = (k) => src.cat.strings.get(k) || src.cat.strings.get(k?.toLowerCase()) || k || ''
  const basename = (p) => p.split('/').pop()
  const children = (n, key) => [...n.children].filter((e) => e.tagName === key)
  const first = (n, key) => children(n, key)[0]
  const get = (n, key) => first(n, key)?.textContent.trim() || ''
  const steps = () => children(task, 'objective')
  const id = () => task.getAttribute('id')
  const btn = (p, label, fn, cls = '') => {
    const b = lvButton(p, label, fn)
    b.className = cls
    return b
  }
  const row = (p) => lv(p, 'div', '', 'qRow')
  const grid = (p) => lv(p, 'div', '', 'qGrid')
  const tips = {
    Приоритет:
      'Приоритет определяет, какой квест игра сделает активным и к какой цели поведёт указатель. Чем меньше число, тем выше приоритет. Например, задание с 0 станет активным вместо задания с 250. При равных значениях текущее задание остаётся активным. «Авто» оставляет выбор значения движку. Можно ввести своё число справа.',
    'Выдача квеста':
      'Получив любую из этих инфопорций, игрок получит задание. Кнопка × убирает связь с квестом и сохраняет саму инфопорцию.',
    'Описание квеста':
      'При выдаче задания игра добавит выбранную статью в КПК. Можно открыть статью для правки или создать новую. «Убрать» снимает привязку к заданию.',
    'Отметка на карте':
      'Выберите объект и вид метки. Story ID связывает метку с объектом в игре. Подсказка появится при наведении в КПК. Введите её по-русски, редактор создаст ключ и сохранит перевод.',
    'Задание в КПК':
      'Для нового квеста достаточно уникального ID. Редактор создаст ключи названия и задач, а также записи в таблице строк. Нажмите на картинку, чтобы сменить значок.',
    'Весь квест':
      'Эти условия определяют исход всего задания. Отдельные этапы настраиваются на вкладках задач.',
    'Статьи КПК':
      'Выберите тип статьи или найдите статью по тексту. Новая статья создаётся для задания. Изменения существующей статьи увидят все задания, которые на неё ссылаются. Нажмите «Применить и выбрать», затем сохраните квест.',
  }
  function help(host, title, text = tips[title]) {
    if (!text) return
    const b = btn(
      host,
      '?',
      () => {
        const d = logicPopup(title)
        lv(d, 'p', text, 'qHelpText')
      },
      'qHelp',
    )
    b.setAttribute('aria-label', 'Справка · ' + title)
  }
  const block = (p, title) => {
    const box = lv(p, 'section', '', 'qBlock')
    help(lv(box, 'h3', title), title)
    return box
  }
  function pictogram(host, path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    svg.classList.add('qGlyph')
    const shape = document.createElementNS(svg.namespaceURI, 'path')
    shape.setAttribute('d', path)
    svg.append(shape)
    host.append(svg)
  }
  function removeButton(box, title, fn) {
    const b = btn(box.querySelector('h3'), '', fn, 'qRemove')
    b.title = title
    b.setAttribute('aria-label', title)
    pictogram(b, 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7')
  }
  function controls() {
    $('qWork').inert = busy
    $('qNew').disabled = busy || !path
    $('qReset').disabled = busy || !changed
    $('qSave').disabled = busy || !changed || src?.root.kind !== 'directory'
    $('qFile').disabled = busy || !tasks.size
  }
  function change() {
    changed = true
    status(
      src.root.kind === 'directory'
        ? 'Есть несохранённые изменения'
        : 'Просмотр · для записи подключите локальную папку игры в настройках',
    )
    controls()
  }
  function reset() {
    src = path = task = original = current = null
    for (const map of [files, infos, tasks, pending, articles, articleDrafts, registeredArticles]) map.clear()
    dialogs.clear()
    nativeTasks.clear()
    targets.clear()
    targetAreas.clear()
    weatherCycles.clear()
    hints.clear()
    hintSources.clear()
    registeredInfos.clear()
    grant = ''
    tables = []
    changed = false
    search.value = ''
    list.replaceChildren()
    body.replaceChildren()
    status('')
    $('questIntro').hidden = false
    $('qFile').textContent = 'Разделы квестов'
    controls()
  }
  const editor = { name: 'Редактор квестов', reset, dirty, busy: () => busy }
  gamedata.register(editor)
  panel.onkeydown = (e) => e.stopPropagation()
  for (const key of ['talkTool', 'settings', 'work', 'npcTool', 'mutTool', 'facTool', 'gearTool'])
    $(key).addEventListener(
      'click',
      () => {
        panel.hidden = true
        $('questTool').classList.remove('on')
      },
      true,
    )
  window.addEventListener('beforeunload', (e) => {
    if (changed) {
      e.preventDefault()
      e.returnValue = true
    }
  })
  $('questTool').onclick = editorLanding(
    'quest',
    () => {
      if (!src && !busy) load()
    },
    editor,
  )
  function nodes(doc, name) {
    return doc.roots.flatMap((n) => (n.name === name ? [n] : n.children.filter((c) => c.name === name)))
  }
  const nodeId = (n) => n.tag.match(/\sid\s*=\s*["']([^"']+)/)?.[1]
  function index(path, doc) {
    files.set(path, doc)
    const entries = nodes(doc, 'game_task')
    if (
      tasks.has(path) ||
      entries.length ||
      /^(?:game_)?tasks?[_.]/.test(basename(path)) ||
      doc.roots.some((n) => n.name === 'game_tasks')
    ) {
      const cat = {}
      indexLogicXml(cat, path, doc.text)
      tasks.set(
        path,
        entries.map((node) => {
          const id = nodeId(node)
          return { node, id, ...cat.logicResources?.task.get(id) }
        }),
      )
    }
    for (const node of nodes(doc, 'info_portion')) infos.set(nodeId(node), path)
    for (const node of nodes(doc, 'dialog')) if (nodeId(node)) dialogs.set(nodeId(node), path)
    for (const node of nodes(doc, 'article')) {
      const key = nodeId(node)
      if (!key) continue
      const content = (name) => {
        const child = node.children.find((c) => c.name === name)
        return child ? doc.text.slice(child.body, child.close).trim() : ''
      }
      articles.set(key, {
        path,
        node,
        type: node.tag.match(/\sarticle_type\s*=\s*["']([^"']+)/)?.[1]?.toLowerCase() || 'encyclopedia',
        group: node.tag.match(/\sgroup\s*=\s*["']([^"']+)/)?.[1] || '',
        title: node.tag.match(/\sname\s*=\s*["']([^"']+)/)?.[1] || content('name') || key,
        text: content('text'),
        icon: content('texture') || content('icon'),
      })
    }
  }
  const nativeTasks = new Map()
  let nativeDraft
  function registerTasks(p, bytes, text) {
    const records = taskSections(text).filter((s) => s.title || s.fields.has('condlist_0'))
    if (!records.length && !nativeTasks.has(p) && !text.startsWith('; '+EditorFiles.marker)) return
    for (const rec of records)
      rec.icon = rec.fields.get(gameId === 'cs' ? 'compass_icon' : 'icon') || 'ui_pda2_mtask_overlay'
    nativeTasks.set(p, { bytes: new Uint8Array(bytes), text })
    tasks.set(p, records)
  }
  // Display the fallback branch without evaluating story conditions or changing the stored expression.
  function nativePreview(value) {
    const key = value
      ?.split(',')
      .pop()
      .replace(/\{[^}]*\}/g, '')
      .trim()
    return tr(key)
  }
  function nativeForm(rec) {
    original = rec
    changed = false
    body.replaceChildren()
    const cs = gameId === 'cs'
    const keys = cs ? ['name', 'text'] : ['title', 'descr']
    const fields = new Map(
      rec?.fields ||
        Object.entries(
          cs
            ? { type: 'storyline', task_type: 'storyline', prior: '1', target_cond: 'true' }
            : { storyline: 'true', prior: '1' },
        ),
    )
    const draft = (nativeDraft = { id: rec?.id || '', fields, words: new Map() })
    const main = block(body, 'Задание в КПК')
    const iconKey = cs ? 'compass_icon' : 'icon'
    const defaultIcon = 'ui_pda2_mtask_overlay'
    const { head, icon } = questHeader(main, () => {
      const d = logicPopup('Значок задания')
      d.classList.add('qPicker', 'qArtPicker')
      if (cs) lv(d, 'small', 'Для своего значка редактор подготовит изменение scripts/task_objects.script.')
      const gallery = lv(d, 'div', '', 'qTiles qGallery')
      for (const [id, sprite] of src.cat.sprites) {
        if (id !== defaultIcon && !/^(ui_mt_image_|ui_iconstotal_|ui_ingame2_)/.test(id)) continue
        if (!/ui_(iconstotal|actor_newsmanager_icons|pda2_noice)$/i.test(sprite.name)) continue
        const tile = btn(gallery, '', () => {
          fields.set(iconKey, sprite.id || id)
          paint()
          change()
          d.close()
        })
        tile.setAttribute('aria-pressed', String(id === chosen()))
        tile.title = id === defaultIcon ? 'По умолчанию' : sprite.id || id
        tile.setAttribute('aria-label', tile.title)
        src.drawSprite(tile, sprite)
      }
    })
    const chosen = () => (fields.get(iconKey) || defaultIcon).toLowerCase()
    function paint() {
      const preview = document.createElement('span')
      preview.textContent = '◎'
      icon.replaceChildren(preview)
      src.drawSprite(preview, src.cat.sprites.get(chosen()))
    }
    paint()
    field(head, 'ID квеста', draft.id, rec ? null : (v) => (draft.id = v), 'test_quest')
    function localized(parent, k, label) {
      const value = fields.get(k) || ''
      const complex = /[{},]/.test(value)
      if (complex) {
        const preview = field(parent, label + ' · по умолчанию', nativePreview(value), null)
        const detail = lv(parent === head ? main : parent, 'details', '', 'qTechnical')
        lv(detail, 'summary', 'Варианты по условиям')
        const editor = lv(detail, 'textarea')
        editor.value = value
        editor.oninput = () => {
          preview.value = nativePreview(editor.value)
          fields.set(k, editor.value.trim())
          change()
        }
        return
      }
      if (parent === head) field(parent, label, tr(value), (v) => draft.words.set(k, v))
      else {
        const input = lv(lv(parent, 'label', label), 'textarea')
        input.value = tr(value)
        input.rows = 2
        input.oninput = () => {
          draft.words.set(k, input.value.trim())
          change()
        }
      }
    }
    localized(head, keys[0], 'Название')
    priority(main, fields)
    if (!cs) {
      const line = row(main)
      lv(line, 'span', 'Сюжетное задание')
      const modes = lv(line, 'div', '', 'qModes')
      modes.setAttribute('role', 'group')
      modes.setAttribute('aria-label', 'Сюжетное задание')
      // task_objects.script defaults storyline to true when the key is absent.
      const story = /^(true|yes|on|1)$/i.test(fields.get('storyline') ?? 'true')
      for (const value of [true, false]) {
        const option = btn(modes, value ? 'Да' : 'Нет', () => {
          if (option.getAttribute('aria-pressed') === 'true') return
          fields.set('storyline', String(value))
          for (const item of modes.children) item.setAttribute('aria-pressed', String(item === option))
          change()
        })
        option.setAttribute('aria-pressed', String(story === value))
      }
    }
    const whole = block(body, 'Весь квест')
    localized(whole, keys[1], 'Текст в журнале')
    const target = cs ? 'target_story_ids' : 'target'
    const location = row(whole)
    location.classList.add('qTargetLine')
    const entry = field(location, cs ? 'Story ID цели' : 'Цель', fields.get(target), (v) =>
      fields.set(target, v),
    )
    if (cs)
      btn(location, 'Выбрать объект на карте', () =>
        pickTarget('', [0, 1, 2, 8, 9, 12], (t) => {
          entry.value = String(t.sid)
          fields.set(target, entry.value)
          change()
        }),
      )
    const pair = grid(body)
    pair.classList.add('qOutcomes')
    const panels = {}
    function condition(k, v) {
      const simple = v.match(/^\{\+([\w.-]+)\}\s+(complete|fail|reversed)$/)
      // Keep compound conditions intact, including actions after the result.
      const results = new Set(
        [...v.replace(/%[^%]*%|\{[^}]*\}/g, ' ').matchAll(/\b(complete|fail|reversed)\b/g)].map((m) => m[1]),
      )
      const result = results.size === 1 ? [...results][0] : null
      const host = panels[result] || (panels.other ||= block(body, 'Другие условия'))
      const line = row(host)
      if (simple) {
        const edit = btn(line, simple[1], () =>
          pickInfo(
            edit.textContent,
            (info) => {
              fields.set(k, '{+' + info + '} ' + result)
              edit.textContent = info
              change()
            },
            false,
            portionContext,
          ),
        )
        edit.classList.add('qInfoKey')
      } else field(line, result === 'reversed' ? 'Отмена' : 'Условие LTX', v, (value) => fields.set(k, value))
      btn(line, '×', () => {
        fields.set(k, '')
        line.remove()
        change()
      }).title = 'Удалить условие'
    }
    for (const [outcome, title] of [
      ['complete', '✓ Завершение'],
      ['fail', '× Провал'],
      ['reversed', '⊘ Отмена'],
    ]) {
      const box = (panels[outcome] = block(pair, title))
      box.classList.add(outcome)
      const actions = row(box)
      lv(actions, 'span', 'Инфопорции')
      btn(actions, '＋ Выбрать', () =>
        pickInfo(
          '',
          (info) => {
            let i = 0
            while (fields.get('condlist_' + i)) i++
            const key = 'condlist_' + i,
              value = '{+' + info + '} ' + outcome
            fields.set(key, value)
            condition(key, value)
            change()
          },
          false,
          portionContext,
        ),
      )
    }
    for (const [k, v] of fields) if (/^condlist_\d+$/.test(k) && v) condition(k, v)
    const extra = lv(body, 'details', '', 'qBlock qTechnical')
    lv(extra, 'summary', 'Дополнительные параметры')
    const props = grid(extra)
    const captions = {
      type: 'Тип',
      task_type: 'Тип задачи',
      storyline: 'Сюжетное задание',
      target_cond: 'Условие выбора цели',
      auto_name: 'Автоматическое название',
      reward_money: 'Награда в рублях',
      reward_item: 'Предметы в награду',
    }
    for (const [k, v] of fields) {
      if (!cs && k === 'storyline') continue
      if ([...keys, 'prior', 'icon', iconKey, target].includes(k) || /^condlist_\d+$/.test(k)) continue
      field(props, captions[k] || k, v, (value) => fields.set(k, value))
    }
    extra.hidden = !props.childElementCount
    if (rec)
      removeButton(whole, 'Удалить квест', async () => {
        if (await compassPrompt('Удалить задание ' + rec.id + '?', 'Удалить')) await saveNative(true)
      })
    drawList()
    controls()
    status('')
  }
  async function saveNative(remove = false) {
    if (busy) return
    busy = true
    controls()
    try {
      await allow(src.root, 'readwrite')
      const { id, fields, words } = nativeDraft
      if (!original) check(![...tasks.values()].flat().some((s) => s.id === id), 'Такой ID уже существует')
      const doc = nativeTasks.get(path)
      if (!remove && fields.get('prior') !== original?.fields.get('prior'))
        check(
          /^\d+$/.test(fields.get('prior')) && Number(fields.get('prior')) <= 255,
          'Приоритет должен быть от 0 до 255',
        )
      const before = new Map(),
        writes = new Map(),
        translations = {}
      if (!remove)
        for (const [k, v] of words) {
          const key = 'compass_task_' + id + '_' + k
          fields.set(k, v ? key : '')
          if (v) translations[key] = v
        }
      if (!remove) check(fields.get(gameId === 'cs' ? 'name' : 'title'), 'Введите название')
      const next = patchTask(doc.text, original, id, fields, gameId === 'cs', remove)
      const bytes = LevelImport.encodeLike(doc.bytes, next)
      if (!remove && gameId === 'cs' && fields.get('compass_icon')) {
        const script = 'scripts/task_objects.script'
        const data = new Uint8Array(await src.read(script))
        const text = decodeConfig(data)
        const updated = csTaskIconScript(text)
        if (updated !== text) {
          before.set(script, data)
          writes.set(script, LevelImport.encodeLike(data, updated))
        }
      }
      if (Object.keys(translations).length) {
        const table = 'config/text/rus/st_quests_general.xml'
        const xml = NpcXml.open(await src.read(table))
        const result = NpcXml.translations(xml, null, translations).result
        before.set(table, xml.bytes)
        writes.set(table, result.bytes)
      }
      before.set(path, doc.bytes)
      writes.set(path, bytes)
      await LevelImport.commit(src.root, { before, writes }, () => {})
      for (const [k, v] of Object.entries(translations)) src.cat.strings.set(k, v)
      tasks.set(path, [])
      registerTasks(path, bytes, next)
      changed = false
      openFile(
        path,
        Math.max(
          0,
          tasks.get(path).findIndex((r) => r.id === id),
        ),
      )
      status('Сохранено в папке игры')
    } catch (e) {
      status(e.message)
    } finally {
      busy = false
      controls()
    }
  }
  async function load() {
    busy = true
    controls()
    status('Чтение заданий и инфопорций…')
    try {
      check(gamedata.root, 'Выберите папку игры в настройках.')
      src = new NpcSource(gamedata.root)
      await src.index({ quests: true })
      const online = typeof src.root === 'string'
      const groups = { game_tasks: new Set(), info_portions: new Set(), encyclopedia: new Set() }
      try {
        const sys = logicDocument(decodeConfig(await src.read('config/system.ltx')))
        for (const [group, set] of Object.entries(groups))
          for (const ref of (logicField(sys, group, 'files') || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean))
            set.add(
              logicPath(
                'config/gameplay/root.xml',
                ref.replace(/^gameplay[\\/]/i, '').replace(/\.xml$/i, '') + '.xml',
              ).toLowerCase(),
            )
      } catch {}
      const paths = new Set(
        [...src.paths.keys()].filter((p) => /^config\/(gameplay|text\/(rus|eng)|ui)\/.*\.xml$/.test(p)),
      )
      for (const p of src.paths.keys()) if (/^config\/(misc|weapons)\/.*\.ltx$/.test(p)) paths.add(p)
      if (online) {
        paths.clear()
        for (const p of src.paths.keys()) if (/^config\/(misc|weapons)\/.*\.ltx$/.test(p)) paths.add(p)
        for (const p of [...groups.game_tasks, ...groups.info_portions]) paths.add(p)
        for (const name of [
          'escape',
          'bar',
          'yantar',
          'sarcofag',
          'military',
          'radar',
          'garbage',
          'deadcity',
          'darkvalley',
          'aes',
          'agroprom',
        ]) {
          paths.add('config/gameplay/tasks_' + name + '.xml')
          paths.add('config/text/eng/string_table_mapspots_' + name + '.xml')
          paths.add('config/text/eng/string_table_tasks_' + name + '.xml')
        }
        for (const p of [
          'gameplay/game_tasks_by_vendor',
          'gameplay/info_l01escape',
          'gameplay/info_l03agroprom',
          'ui/ui_iconstotal',
          'ui/map_spots',
        ])
          paths.add('config/' + p + '.xml')
      }
      const texts = new Map(),
        included = new Map()
      const read = async (p) => {
        try {
          const bytes = await src.read(p),
            text = decodeConfig(bytes)
          if (p.endsWith('.ltx')) {
            if (gameId !== 'soc' && /^config\/misc\/(?:tm_\w+|task_manager)\.ltx$/.test(p))
              registerTasks(p, bytes, text)
            readLtx(src.cat, text)
            return
          }
          if (p.includes('/text/')) {
            texts.set(p, text)
            return
          }
          if (/\/gameplay\/(?:character_desc|npc_profile)/.test(p)) readXml(src.cat, p, text)
          if (p.includes('/ui/')) {
            if (text.includes('<file_name>') || text.includes('<file name=') || p.includes('/map_spots')) {
              readXml(src.cat, p, text)
              if (p === QuestAtlas.path) files.set(p, NpcXml.open(bytes))
            }
            return
          }
          const clean = text.replace(/<!--[\s\S]*?-->/g, '')
          const links = []
          for (const match of clean.matchAll(/^\s*#include\s+["']([^"']+)["']/gm)) {
            try {
              links.push(logicPath(p, match[1]))
            } catch {
              /* A custom include must not hide the tasks defined in this file. */
            }
          }
          included.set(p, links)
          if (
            !/<(?:game_tasks?|info_portion|game_information_portions|encyclopedia|article|dialog)\b/.test(
              clean,
            ) &&
            !/^(?:game_)?tasks?[_.]/.test(basename(p))
          )
            return
          index(p, NpcXml.open(bytes))
        } catch (e) {
          if (!online) console.debug('Пропущен ресурс', p, e.message)
        }
      }
      let completed = 0
      await src.pool([...paths], async (p) => {
        await read(p)
        const percent = Math.floor((100 * ++completed) / paths.size)
        if (percent !== Math.floor((100 * (completed - 1)) / paths.size))
          operation('Чтение заданий и инфопорций…', percent, $('qStatus'))
      })
      status('Подготовка объектов и условий…')
      for (const [group, set] of Object.entries(groups)) {
        for (const p of set) {
          if (online && !paths.has(p)) {
            paths.add(p)
            await read(p)
          }
          for (const link of included.get(p) || []) set.add(link)
        }
        if (group === 'encyclopedia') for (const p of set) registeredArticles.add(p)
        if (group === 'info_portions' && [...set].some((p) => included.has(p))) {
          for (const p of set) registeredInfos.add(p)
          for (const [key, p] of infos) if (!set.has(p)) infos.delete(key)
        }
      }
      for (const p of [...texts.keys()].sort()) {
        readXml(src.cat, p, texts.get(p))
        for (const m of texts.get(p).matchAll(/<string\b[^>]*?\bid\s*=\s*["']([^"']+)/gi))
          hintSources.set(m[1], p)
        if (/<string\b/.test(texts.get(p)) || /<string_table\b/.test(texts.get(p))) tables.push(p)
      }
      check(tasks.size, 'Не найдены задания. Проверьте подключённую папку игры.')
      await Promise.all([loadTargets(src), QuestRules.load(src)])
      try {
        const text = decodeConfig(await src.read('config/weathers/environment.ltx'))
        const body = text.split(/^\s*\[weathers\]/im)[1]?.split(/^\s*\[/m)[0] || ''
        for (const m of body.matchAll(/^\s*([\w.-]+)\s*=/gm)) weatherCycles.add(m[1])
      } catch {}
      newsDoc = null
      try {
        newsDoc = QuestNews.parse(await src.read(QuestNews.path))
      } catch {}
      factions = new Map()
      try {
        const text = decodeConfig(await src.read('config/creatures/game_relations.ltx'))
        const cat = makeCatalog()
        readLtx(cat, text)
        const custom = new Map([...text.matchAll(/^; COMPASS name (\w+) = (.+)$/gm)].map((m) => [m[1], m[2]]))
        const pairs = settingsFor(cat, 'game_relations').communities.split(/\s*,\s*/)
        for (let i = 0; i < pairs.length; i += 2) {
          const code = pairs[i].trim().toLowerCase()
          if (code) factions.set(code, communityTitle(code, src.cat.strings.get(code) || custom.get(code)))
        }
      } catch {}
      if (!factions.size) {
        const codes = new Set([
          'actor',
          'stalker',
          'bandit',
          'dolg',
          'freedom',
          'military',
          'killer',
          'ecolog',
          'monolith',
          'zombied',
          'trader',
          'arena_enemy',
          'stranger',
          'actor_dolg',
          'actor_freedom',
        ])
        for (const p of src.cat.portraits.values()) if (p.community) codes.add(p.community)
        for (const code of codes) factions.set(code, communityTitle(code, src.cat.strings.get(code)))
      }
      const ordered = [...tasks.keys()].sort()
      openFile(
        ordered.find((p) => /tm_(marsh|zaton)\.ltx$/.test(p)) ||
          ordered.find((p) => tasks.get(p).length) ||
          ordered[0],
      )
    } catch (e) {
      reset()
      $('questIntro').hidden = true
      status(e.message)
    } finally {
      busy = false
      controls()
    }
  }
  function picker(title, options, done, extra, selection = path, showId = true, createFile) {
    const d = logicPopup(title)
    d.classList.add('qPicker')
    const input = lv(d, 'input')
    input.placeholder = title.startsWith('Раздел') ? 'Найти раздел…' : 'Поиск по названию или ID'
    if (extra) extra(d)
    const items = lv(d, 'div', '', 'qTiles')
    const createTile = createFile && EditorFiles.tile(items, () => createFile(d))
    function draw() {
      items.replaceChildren()
      const found = options.filter(([k, s]) =>
        (k + ' ' + s).toLowerCase().includes(input.value.trim().toLowerCase()),
      )
      let i = 0
      function more() {
        for (const [k, s] of found.slice(i, i + 60)) {
          const b = btn(items, '', () => {
            d.close()
            done(k)
          })
          lv(b, 'strong', s || k)
          if (showId && !k.includes('/') && s && s !== k) lv(b, 'small', k)
          if (k === selection) b.setAttribute('aria-pressed', 'true')
        }
        i += 60
        if (i < found.length) {
          const next = btn(items, 'Ещё ↓', () => {
            next.remove()
            more()
          })
        }
        if (createTile) items.append(createTile)
      }
      if (!found.length) lv(items, 'p', 'Нет совпадений')
      more()
    }
    input.oninput = draw
    draw()
    input.focus()
  }
  const discard = async () =>
    !changed || (await compassPrompt('Сбросить несохранённые изменения квеста и инфопорций?', 'Сбросить'))
  $('qFile').onclick = () =>
    picker(
      'Разделы квестов',
      [...tasks].sort().map(([k, v]) => [k, '▤  ' + sectionLabel(k) + ' · ' + v.length]),
      async (p) => {
        if (p !== path && (await discard())) openFile(p)
      },
      null,
      path,
      false,
      async (d) => {
        if (!(await discard())) return
        EditorFiles.ask(src, 'quest', ({ path: p, bytes, text, manifest, next, updated }) => {
          if (nativeTasks.has(manifest)) registerTasks(manifest, next, updated)
          if (p.endsWith('.ltx')) registerTasks(p, bytes, text)
          else index(p, NpcXml.open(bytes))
          d.close()
          openFile(p)
        })
      },
    )
  function openFile(p, pos = 0) {
    path = p
    search.value = ''
    $('qFile').textContent = '▤  ' + sectionLabel(p) + ' · ' + tasks.get(p).length
    const records = tasks.get(p)
    if (records.length) return select(records[Math.min(pos, records.length - 1)])
    original = task = current = null
    pending.clear()
    articleDrafts.clear()
    changed = false
    drawList()
    body.replaceChildren()
    lv(body, 'p', 'В разделе нет квестов. Нажмите «Новый квест», чтобы добавить задание.')
    controls()
    status('')
  }
  function drawList() {
    list.replaceChildren()
    for (const rec of tasks.get(path)) {
      const title = rec.fields ? nativePreview(rec.title) || questTitle(rec.id) : tr(rec.title || rec.id)
      if (
        ![rec.id, title, ...(rec.steps || []).map((o) => tr(o.text))]
          .join(' ')
          .toLowerCase()
          .includes(search.value.toLowerCase())
      )
        continue
      const b = btn(
        list,
        '',
        async () => {
          if (rec !== original && (await discard())) select(rec)
        },
        'questCard' + (original === rec ? ' on' : ''),
      )
      src.drawSprite(
        lv(b, 'span', '◎', 'questIcon'),
        questSprite(rec.steps?.[0], src.cat.sprites) || src.cat.sprites.get(rec.icon?.toLowerCase()),
      )
      const info = lv(b, 'div')
      lv(info, 'strong', title)
      lv(info, 'small', rec.id)
      const lines = lv(b, 'div', '', 'questSteps')
      if (rec.fields) {
        const key = rec.fields.get(gameId === 'cs' ? 'text' : 'descr')
        if (key && key !== rec.title) lv(lines, 'div', nativePreview(key), 'qExcerpt')
      }
      for (const step of (rec.steps || []).slice(1)) lv(lines, 'div', tr(step.text))
    }
    if (!list.children.length) lv(list, 'p', 'Квестов не найдено')
  }
  search.oninput = drawList
  $('qNew').onclick = async () => {
    if (await discard()) select(null)
  }
  $('qReset').onclick = async () => {
    if (await discard()) original ? select(original) : openFile(path)
  }
  let labels, comments
  function select(rec, stepIndex = 0) {
    if (nativeTasks.has(path)) return nativeForm(rec)
    const doc = files.get(path)
    comments = []
    const raw = rec
      ? doc.text.slice(rec.node.start, rec.node.end)
      : '<game_task id="">\n\t\t<title></title>\n\t\t<objective><text></text></objective>\n\t\t<objective><text></text></objective>\n\t</game_task>'
    const parsed = new DOMParser().parseFromString(
      raw.replace(/<!--[\s\S]*?-->/g, (m) => '<!--qref' + (comments.push(m) - 1) + '-->'),
      'application/xml',
    )
    if (parsed.querySelector('parsererror')) {
      status('Не удалось разобрать XML квеста · ' + rec?.id)
      return
    }
    removedGrants.clear()
    grant = ''
    task = parsed.documentElement
    for (const obj of steps()) QuestRules.unwrap(obj)
    original = rec
    const news = rec && newsDoc?.entries.get(rec.id)
    newsArt =
      news?.art ||
      (rec && QuestAtlas.read(files.get(QuestAtlas.path), rec.id)?.marker
        ? { icon: QuestAtlas.name(rec.id) }
        : undefined)
    newsText = news?.key ? tr(news.key) : ''
    pending.clear()
    articleDrafts.clear()
    changed = !rec
    hints.clear()
    labels = new Map()
    if (!steps().length) append(task, 'objective')
    current = steps()[stepIndex] || steps()[0]
    drawList()
    render()
    controls()
    body.scrollTop = 0
    status(
      src.root.kind === 'directory'
        ? ''
        : 'Просмотр · для записи подключите локальную папку игры в настройках',
    )
  }
  function append(parent, key, value = '') {
    const n = parent.ownerDocument.createElement(key)
    const pad = parent === task ? '\n\t\t' : '\n\t\t\t'
    parent.append(pad, n)
    n.textContent = value
    return n
  }
  function put(parent, key, value) {
    let node = first(parent, key)
    if (!value) {
      node?.remove()
      return
    }
    node ??= append(parent, key)
    node.textContent = value
  }
  function field(p, name, value, fn, hint = '') {
    const label = lv(p, 'label', name)
    const input = lv(label, 'input')
    input.value = value ?? ''
    input.placeholder = hint
    input.readOnly = !fn
    if (fn)
      input.oninput = () => {
        fn(input.value.trim())
        change()
      }
    return input
  }
  const labelOf = (n, k) => labels.get(n) ?? tr(get(n, k))
  function nav(host) {
    host.replaceChildren()
    steps().forEach((n, i) => {
      const b = btn(
        host,
        '',
        () => {
          current = n
          render()
        },
        current === n ? 'on' : '',
      )
      b.title = i ? 'Задача ' + i : 'Весь квест'
      b.setAttribute('aria-label', b.title)
      b.setAttribute('aria-pressed', String(current === n))
      b.innerHTML = i
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5H4v17h16V5h-4M8 3h8v4H8zM8 14l3 3 6-6"/></svg>'
    })
    const add = btn(host, '＋', () => {
      current = append(task, 'objective')
      change()
      render()
    })
    add.title = 'Добавить задачу'
    add.setAttribute('aria-label', add.title)
  }
  let grant = ''
  const removedGrants = new Set()
  function infoIndex() {
    const ids = new Map(infos),
      byFile = new Map()
    for (const [key, record] of pending) ids.set(key, record.path)
    for (const [p, doc] of files)
      if (
        (!registeredInfos.size || registeredInfos.has(p)) &&
        doc.roots.some((n) => n.name === 'game_information_portions' && !n.single)
      )
        byFile.set(p, new Set())
    for (const [key, p] of ids) {
      if (!byFile.has(p)) byFile.set(p, new Set())
      byFile.get(p).add(key)
    }
    return { ids, byFile, missing: [] }
  }
  const portionContext = {
    label: sectionLabel,
    index: infoIndex,
    create(selected, done) {
      const options = [...infoIndex().byFile.keys()].filter((p) =>
        files.get(p).roots.some((n) => n.name === 'game_information_portions' && !n.single),
      )
      const open = (p) => createPortion(p, done, portionContext)
      if (options.includes(selected)) return open(selected)
      if (!options.length) return status('Нет доступных разделов для записи инфопорций.')
      if (options.length === 1) return open(options[0])
      picker(
        'Раздел для новой инфопорции',
        options.sort().map((p) => [p, sectionLabel(p)]),
        open,
      )
    },
    pick(kind, done) {
      if (kind === 'info') return pickInfo('', done, false, portionContext)
      if (kind === 'task') {
        const choices = [...tasks.values()].flat().map((t) => [t.id, tr(t.title) || t.id])
        if (!original && id()) choices.unshift([id(), labelOf(task, 'title') || id()])
        return picker('Выдать задание', choices, done)
      }
      if (kind === 'article') return pickArticle('', done)
      const records = dialogs
      picker(
        'Темы диалогов',
        [...records.keys()].map((key) => [key, tr(key)]),
        done,
      )
    },
    stage(p, key, fields) {
      check(
        !infos.has(key) &&
          !pending.has(key) &&
          ![...(project?.logicFiles?.values() || [])].some((f) => f.portions?.some((v) => v.id === key)),
        'Такая инфопорция уже существует.',
      )
      insertPortions(files.get(p).text, [{ id: key, fields }])
      pending.set(key, { path: p, fields })
    },
  }
  function newInfo(done) {
    portionContext.create('', done)
  }
  function pickInfoId(done) {
    pickInfo('', done, true, portionContext)
  }
  const conditions = [
    [
      'M3 7 12 2 21 7 12 12Z M3 7v10l9 5 9-5V7 M12 12v10 M7 5l9 5',
      'Предметы',
      { has: 'В инвентаре', absent: 'Нет в инвентаре', equipped: 'В слоте экипировки' },
    ],
    ['M2 20 12 4l10 16H2 M9 2l3 5 3-5 M8 20l4-7 4 7', 'Лагеря', { camp: 'Все сталкеры лагеря погибли' }],
    [
      'M8 7a4 4 0 1 1 8 0 4 4 0 0 1-8 0 M4 21v-2a8 6 0 0 1 16 0v2Z',
      'Персонажи',
      { alive: 'Персонаж жив', dead: 'Персонаж погиб', wounded: 'Персонаж ранен', enemy: 'Враждебен игроку' },
    ],
    [
      'M4 10a8 8 0 1 1 16 0q0 5-8 12-8-7-8-12 M9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
      'Местоположение',
      { location: 'На локации', inside: 'Внутри рестриктора', distance: 'Расстояние до объекта' },
    ],
    ['M8 21V3h6a5 5 0 1 1 0 10H4 M4 17h10', 'Деньги', { money: 'Деньги игрока' }],
    [
      'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
      'Состояние игрока',
      { health: 'Здоровье', power: 'Выносливость', radiation: 'Радиация' },
    ],
    [
      'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z',
      'Отношения',
      { rank: 'Ранг', reputation: 'Репутация', goodwill: 'Отношение группировки' },
    ],
    [
      'M2 12a10 10 0 1 1 20 0 10 10 0 0 1-20 0 M12 6v6l4 2',
      'Время',
      { hour: 'Час суток', time: 'Минут с получения задания' },
    ],
    [
      'M3 6l2 2 4-5 M12 6h9 M3 16l2 2 4-5 M12 16h9',
      'Задания',
      { completed: 'Квест выполнен', fail: 'Квест провален', in_progress: 'Квест активен' },
    ],
    ['M2 12 12 2 22 12 12 22Z M12 11v5 M12 8v.2', 'Инфопорции', { info: 'Получена', missing: 'Отсутствует' }],
    [
      'M4 12a8 8 0 1 1 16 0 8 8 0 1 1-16 0 M12 1v6 M12 17v6 M1 12h6 M17 12h6',
      'Убийства',
      { npc: 'Сталкеров убито игроком', monster: 'Мутантов убито игроком' },
    ],
    [
      'M5 15a4 4 0 0 1 0-8 7 7 0 0 1 13 1 3.5 3.5 0 0 1 0 7H5 M9 18l-1 3 M15 18l-1 3',
      'Погода',
      { rain: 'Осадки', weather: 'Погодный цикл' },
    ],
  ]
  const thresholds = {
    health: [0, 100, 50, '%'],
    power: [0, 100, 50, '%'],
    radiation: [0, 100, 50, '%'],
    money: [0, 10000000, 1000, '₽'],
    rank: [0, 100000, 100, ''],
    reputation: [-10000, 10000, 0, ''],
    goodwill: [-10000, 10000, 0, ''],
    hour: [0, 23, 12, 'ч'],
    time: [1, 100800, 60, 'мин'],
    npc: [1, 999, 5, ''],
    monster: [1, 999, 5, ''],
    distance: [1, 5000, 20, 'м'],
  }
  const weatherNames = {
    default: 'Обычная',
    rain: 'Дождливая',
    indoor: 'В помещении',
    indoor_x18: 'X18',
    pripyat: 'Припять',
    radar: 'Радар',
    sarkofag: 'Саркофаг',
    stancia: 'ЧАЭС-1',
    stancia2: 'ЧАЭС-2',
    yantar: 'Янтарь',
    yantar_indoor: 'Янтарь · в помещении',
  }
  const weatherCycles = new Set()
  function describeRule(r) {
    const text = conditions.find((c) => Object.hasOwn(c[2], r.kind))?.[2][r.kind] || r.kind
    return [text, r.label, thresholds[r.kind] ? r.op + ' ' + r.amount + ' ' + thresholds[r.kind][3] : '']
      .filter(Boolean)
      .join(' · ')
  }
  function pickCallback(action, active, done, infoDone, context) {
    const rules = context?.rules || QuestRules
    const groups = context?.groups || conditions
    if (action) return pickItem(true, active, done, 'give')
    const d = logicPopup(context?.title || 'Условие задания')
    d.classList.add('qPicker', 'qCallback')
    const previous = context?.previous || rules.rules.get(active)
    d.classList.add('qConditions')
    const menu = lv(d, 'div', '', 'qRuleMenu')
    const pane = lv(d, 'div', '', 'qRulePane')
    function choose(value) {
      d.close()
      done(value)
    }
    function open(group) {
      for (const b of menu.children) b.setAttribute('aria-pressed', String(b.value === group[1]))
      pane.replaceChildren()
      const tabs = lv(pane, 'div', '', 'qFilters')
      const host = lv(pane, 'div')
      function configure(kind) {
        const r = previous?.kind === kind ? { ...previous } : { kind }
        for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.value === kind))
        host.replaceChildren()
        if (
          context?.configure(kind, host, (field, value) => {
            d.close()
            context.accept(field, value)
          })
        )
          return
        if (['has', 'absent', 'equipped'].includes(kind)) {
          btn(host, '▣  Выбрать предмет', () => pickItem(false, active, choose, kind, context), 'primary')
          return
        }
        if (kind === 'info' || kind === 'missing') {
          btn(
            host,
            '◆  Выбрать инфопорцию',
            () =>
              pickInfo(
                r.value || '',
                (v) => {
                  if (kind === 'info') {
                    d.close()
                    infoDone(v)
                  } else choose(QuestRules.add({ kind, value: v, label: v }))
                },
                true,
                portionContext,
              ),
            'primary',
          )
          return
        }
        const objectKinds = {
          camp: [6],
          alive: [0],
          dead: [0],
          wounded: [0],
          enemy: [0],
          inside: [1],
          distance: [0, 1, 2, 8, 9, 12],
        }
        const options = {
          location: context ? [] : [...targetAreas],
          rain: [
            ['wet', 'Идёт дождь'],
            ['dry', 'Без дождя'],
          ],
          weather: [...(weatherCycles.size ? weatherCycles : Object.keys(weatherNames))].map((v) => [
            v,
            weatherNames[v] || v,
          ]),
          goodwill: context ? [] : [...factions],
        }
        if (['completed', 'fail', 'in_progress'].includes(kind))
          options[kind] = [...tasks.values()]
            .flat()
            .filter((t) => t.id !== id())
            .map((t) => [t.id, tr(t.title) || t.id])
        const details = {
          camp: 'Лагерь должен быть заселён. Учитываются замеченные сталкеры и подкрепление. Уход из лагеря не засчитывается как гибель. Для лагеря без Story ID проверка начинается при загрузке его локации.',
          dead: 'Проверяется смерть объекта ALife. Отсутствие объекта не считается гибелью.',
          wounded: 'Проверяется персонаж на загруженной локации.',
          enemy: 'Проверяется персонаж на загруженной локации.',
          distance: 'Расстояние проверяется до загруженного объекта.',
          inside: 'Игрок должен находиться внутри выбранной зоны.',
          npc: 'Учитываются личные убийства сталкеров любых группировок с момента получения задания.',
          monster: 'Учитываются личные убийства мутантов с момента получения задания.',
          hour: 'Сравнивается целый час игрового времени. Например, 15 означает интервал с 15:00 до 15:59.',
        }
        if (details[kind]) help(tabs, group[2][kind], details[kind])
        if (objectKinds[kind]) {
          const select = btn(
            host,
            r.label || '◎  Выбрать на карте',
            () =>
              pickTarget('', objectKinds[kind], (t) => {
                r.value = kind === 'camp' ? t.name : String(t.sid)
                if (kind === 'camp' && t.sid < 65535) r.sid = t.sid
                else delete r.sid
                r.label = t.title + ' · ' + t.level
                select.textContent = r.label
                refresh()
              }),
            'qRuleObject',
          )
        }
        if (options[kind]) {
          const list = lv(host, 'div', '', 'qTiles qRuleList')
          if (kind === 'goodwill') list.classList.add('qFactions')
          for (const [value, label] of options[kind]) {
            const b = btn(list, label, () => {
              r.value = value
              r.label = label
              for (const item of list.children) item.setAttribute('aria-pressed', String(b === item))
              refresh()
            })
            b.title = value
            b.setAttribute('aria-pressed', String(value === r.value))
          }
        }
        if (thresholds[kind]) {
          const [min, max, start, unit] = thresholds[kind]
          r.amount ??= start
          r.op ??= kind === 'distance' ? '<=' : kind === 'hour' ? '==' : '>='
          const ops = lv(host, 'div', '', 'qFilters')
          for (const [i, op] of QuestRules.comparator.entries()) {
            const b = btn(ops, ['Не менее', 'Не более', 'Ровно', 'Больше', 'Меньше'][i], () => {
              r.op = op
              for (const item of ops.children) item.setAttribute('aria-pressed', String(b === item))
              refresh()
            })
            b.setAttribute('aria-pressed', String(r.op === op))
          }
          const counter = lv(host, 'div', '', 'qQuantity')
          const out = document.createElement('output')
          const increments = [1, 10, 100, 1000, 10000, 100000].filter((n) => n < max - min)
          function adjust(n) {
            r.amount = Math.max(min, Math.min(max, r.amount + n))
            out.textContent = r.amount + ' ' + unit
            refresh()
          }
          for (const n of [...increments.map((n) => -n).reverse(), ...increments]) {
            if (n === 1) counter.append(out)
            btn(counter, (n > 0 ? '+' : '') + n, () => adjust(n))
          }
          out.textContent = r.amount + ' ' + unit
        }
        const footer = lv(host, 'div', '', 'qLuaFooter')
        const description = lv(footer, 'strong')
        const accept = btn(footer, 'Выбрать', () => choose(rules.add(r)), 'primary')
        function refresh() {
          accept.disabled = !!(options[kind] || objectKinds[kind]) && !r.value
          description.textContent = describeRule(r)
        }
        refresh()
      }
      for (const [kind, title] of Object.entries(group[2]))
        btn(tabs, title, () => {
          tabs.querySelector('.qHelp')?.remove()
          configure(kind)
        }).value = kind
      configure(previous && Object.hasOwn(group[2], previous.kind) ? previous.kind : Object.keys(group[2])[0])
    }
    for (const group of groups) {
      const b = btn(menu, '', () => open(group))
      pictogram(lv(b, 'b'), group[0])
      lv(b, 'strong', group[1])
      b.value = group[1]
    }
    open(groups.find((c) => Object.hasOwn(c[2], previous?.kind)) || groups[0])
  }
  function pickItem(action, active, done, kind, context) {
    const source = context?.source || src
    const rules = context?.rules || QuestRules
    const d = logicPopup(
      action
        ? 'Выдать предметы'
        : kind === 'equipped'
          ? 'Предмет в слоте экипировки'
          : kind === 'absent'
            ? 'Нет в инвентаре'
            : 'Предметы в инвентаре',
    )
    d.classList.add('qPicker', 'qCallback')
    const content = lv(d, 'div')
    const spec = QuestLua.parse(active) || { item: rules.rules.get(active)?.value }
    const quantityEnabled = action || kind === 'has'
    function choose(key) {
      d.close()
      done(key)
    }
    function show() {
      const options = QuestLua.items(source).filter(
        (o) =>
          kind !== 'equipped' ||
          settingsFor(source.cat, o.cls).slot != null ||
          /^(wpn_|grenade_)|outfit/.test(o.cls),
      )
      if (!options.length) {
        lv(content, 'p', 'В подключённой gamedata не найдены подходящие предметы.')
        return
      }
      let selected = options.find((o) => o.cls === spec?.item)
      let category =
        selected?.category ||
        options.find((o) => o.category === (context ? null : sectionLabel(path)))?.category ||
        options[0].category
      let count = spec?.count || 1
      const categories = lv(content, 'div', '', 'qFilters')
      const tiles = lv(content, 'div', '', 'qTiles qLuaTiles')
      const footer = lv(content, 'div', '', 'qLuaFooter')
      const description = lv(footer, 'strong')
      if (quantityEnabled) {
        const quantity = lv(footer, 'div', '', 'qQuantity')
        const output = document.createElement('output')
        function update(n) {
          count = Math.max(1, Math.min(999, n))
          output.textContent = count
          for (const b of quantity.querySelectorAll('button'))
            b.disabled = count + Number(b.value) < 1 || count + Number(b.value) > 999
        }
        for (const step of [-10, -1, 1, 10]) {
          if (step === 1) quantity.append(output)
          const b = btn(quantity, step === 1 ? '+' : step === -1 ? '−' : step > 0 ? '+10' : '−10', () =>
            update(count + step),
          )
          b.value = step
          b.title = (step > 0 ? 'Добавить ' : 'Убрать ') + Math.abs(step)
        }
        update(count)
      }
      const apply = btn(
        footer,
        'Выбрать',
        () =>
          choose(
            quantityEnabled
              ? QuestLua.itemKey(action, count, selected.cls)
              : rules.add({ kind, value: selected.cls, label: selected.title }),
          ),
        'primary',
      )
      function highlight() {
        description.textContent = selected
          ? (quantityEnabled ? (action ? 'Выдать · ' : 'Не менее · ') : '') + selected.title
          : 'Выберите предмет'
        apply.disabled = !selected
        for (const b of tiles.children) b.setAttribute('aria-pressed', String(b.value === selected?.cls))
      }
      function draw() {
        for (const b of categories.children) b.setAttribute('aria-pressed', String(b.value === category))
        tiles.replaceChildren()
        for (const item of options.filter((o) => o.category === category)) {
          const card = btn(tiles, '', () => {
            selected = item
            highlight()
          })
          card.value = item.cls
          source.drawSprite(lv(card, 'span', '▣', 'qTargetIcon'), item.sprite)
          const caption = lv(card, 'div')
          lv(caption, 'strong', item.title)
          card.title = item.cls
        }
        highlight()
        tiles.scrollTop = 0
        tiles.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
      }
      for (const group of [...new Set(options.map((o) => o.category))].sort((a, b) =>
        a.localeCompare(b, 'ru'),
      )) {
        btn(categories, group, () => {
          category = group
          selected = null
          draw()
        }).value = group
      }
      draw()
    }
    show()
  }
  // Dialogue and quest editors keep independent sources, drafts and callback registries.
  window.questPicker = {
    sections(title, options, active, done, createFile) {
      picker(title, options, done, null, active, false, createFile)
    },
    describeRule,
    conditions,
    pictogram,
    row,
    open(context) {
      pickCallback(false, context.active, (key) => context.accept('precondition', key), null, context)
    },
    give(context, done) {
      pickItem(true, context.active, done, 'give', context)
    },
  }
  function outcomes(parent, suffix, title) {
    const box = block(parent, title)
    box.classList.add(suffix)
    help(
      box.querySelector('h3'),
      title,
      'Провал проверяется первым. Режим «Все» требует выполнения всех условий и наличия всех инфопорций. «Любое» требует хотя бы одного совпадения. В исходной схеме ТЧ срабатывает вся группа инфопорций или вся группа функций. Две нижние строки выполняются после изменения статуса.',
    )
    const modes = lv(box, 'div', '', 'qModes')
    const policy = QuestRules.mode(current, suffix)
    const choices = [
      ['all', 'Все условия'],
      ['any', 'Любое условие'],
    ]
    if (policy === 'native') choices.push(['native', 'Как в ТЧ'])
    for (const [mode, label] of choices) {
      const b = btn(modes, label, () => {
        QuestRules.setMode(current, suffix, mode)
        change()
        render()
      })
      b.setAttribute('aria-pressed', String(policy === mode))
    }
    const side = suffix === 'complete' ? 'успеха' : 'провала'
    for (const [key, label, isInfo] of [
      ['infoportion_', 'Инфопорции', true],
      ['function_', 'Условия', false],
      ['infoportion_set_', 'Выдать инфопорции после ' + side, true],
      ['function_call_', 'Действия после ' + side, false],
    ]) {
      const tag = key + suffix
      const line = row(box)
      help(
        lv(line, 'span', label),
        label,
        {
          infoportion_:
            'Выберите полученные игроком инфопорции. Режим вверху блока определяет, нужны все или достаточно одной.',
          function_:
            'Выберите категорию и настройте проверку. При сохранении редактор создаст нужные функции в scripts/compass_quests.script.',
          infoportion_set_: 'После изменения статуса игрок получит все перечисленные инфопорции.',
          function_call_:
            'После изменения статуса игра выполнит выбранные действия по порядку. Выберите предмет и количество для выдачи.',
        }[key],
      )
      function choose(n) {
        const active = n?.textContent.trim() || ''
        const accept = (value, field = tag) => {
          QuestRules.setMode(current, suffix, policy)
          if (children(current, field).some((other) => other !== n && other.textContent.trim() === value))
            return status('Этот пункт уже выбран.')
          if (n && tag === field) n.textContent = value
          else {
            n?.remove()
            append(current, field, value)
          }
          change()
          render()
        }
        if (isInfo) pickInfo(active, accept, true, portionContext)
        else pickCallback(key === 'function_call_', active, accept, (v) => accept(v, 'infoportion_' + suffix))
      }
      btn(line, '＋ Выбрать', () => choose())
      if (isInfo)
        btn(line, '＋ Создать', () =>
          newInfo((value) => {
            QuestRules.setMode(current, suffix, policy)
            append(current, tag, value)
            change()
            render()
          }),
        )
      for (const n of children(current, tag)) {
        const r = row(box)
        const key = n.textContent.trim()
        const chip = btn(
          r,
          (isInfo ? '◆  ' : '⚙  ') +
            (isInfo
              ? key
              : QuestRules.rules.has(key)
                ? describeRule(QuestRules.rules.get(key))
                : QuestLua.title(src, key)),
          () => choose(n),
          'qChoice',
        )
        chip.title = 'Заменить · ' + key
        btn(r, '×', () => {
          n.remove()
          change()
          render()
        }).title = 'Убрать из списка'
      }
    }
  }
  const artwork = (o) => ({ icon: get(o, 'icon'), rect: questRect(first(o, 'icon')) })
  const artKey = ({ icon, rect }) => icon.toLowerCase() + '/' + (rect || '')
  function defaultNews() {
    const icon = QuestAtlas.name(id())
    const data = QuestAtlas.read(files.get(QuestAtlas.path), id())
    if (data?.marker)
      return data.marker[1] === 'new'
        ? { icon: 'ui_iconsTotal_locations' }
        : { icon: data.texture, rect: data.marker[1].split(',').map(Number) }
    return { icon: src.cat.sprites.has(icon.toLowerCase()) ? icon : 'ui_iconsTotal_locations' }
  }
  async function pickQuestIcon(message = false) {
    const dialog = logicPopup(message ? 'Значок сообщения' : 'Значок задания')
    dialog.classList.add('qPicker', 'qArtPicker')
    const gallery = lv(dialog, 'div', '', 'qTiles qGallery')
    const currentIcon = artKey(message ? newsArt || defaultNews() : artwork(steps()[0]))
    const options = questIcons(tasks, src.cat.sprites)
    await Promise.all(
      options.map(async ([id, sprite, rect], i) => {
        const selected = artKey({ icon: id, rect }) === currentIcon
        const tile = btn(gallery, '', () => {
          dialog.close()
          if (selected) return
          if (message) {
            newsArt = { icon: id, rect }
            change()
            render()
            return
          }
          for (const [index, o] of steps().entries()) {
            if (index && (!get(o, 'icon') || artKey(artwork(o)) !== currentIcon)) continue
            put(o, 'icon', id)
            const el = first(o, 'icon')
            ;['x', 'y', 'width', 'height'].forEach((k, j) =>
              rect ? el.setAttribute(k, rect[j]) : el.removeAttribute(k),
            )
          }
          change()
          render()
        })
        tile.setAttribute('aria-label', 'Иллюстрация ' + (i + 1))
        tile.setAttribute('aria-pressed', String(selected))
        tile.disabled = true
        await src.drawSprite(tile, sprite, tile)
        if (tile.disabled) tile.remove()
      }),
    )
    if (!gallery.childElementCount)
      lv(dialog, 'p', 'Не удалось найти изображения заданий в игровых текстурах.')
    gallery.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  }
  function articleData(key) {
    const item = articleDrafts.get(key) || articles.get(key)
    if (!item || articleDrafts.has(key)) return item
    return { ...item, title: tr(item.title), text: tr(item.text) }
  }
  function articlePreview(host, key) {
    host.replaceChildren()
    if (!key) {
      lv(host, 'small', 'Статья не выбрана')
      return
    }
    const data = articleData(key)
    const sprite = src.cat.sprites.get(data?.icon?.toLowerCase())
    if (sprite) src.drawSprite(lv(host, 'span', '', 'questIcon'), sprite)
    lv(host, 'strong', data?.title || key)
    lv(
      host,
      'p',
      data?.text?.replace(/%c\[[^\]]*\]/g, '').replaceAll('\\n', '\n') || 'Текст статьи не найден.',
    )
  }
  function articleTarget() {
    const choices = [...files].filter(
      ([p, f]) =>
        (!registeredArticles.size || registeredArticles.has(p)) &&
        (nodes(f, 'article').some(nodeId) || f.roots.some((n) => n.name === 'encyclopedia')),
    )
    return (
      choices.find(([p]) => [...articles.values()].some((a) => a.path === p && a.type === 'task'))?.[0] ||
      choices.find(([p]) => /encyclopedia_infos|storyline_info/.test(p))?.[0] ||
      choices[0]?.[0]
    )
  }
  function pickArticle(active, done) {
    const d = logicPopup('Статьи КПК')
    d.classList.add('qPicker', 'qLibrary')
    help(d.querySelector('.lvBar'), 'Статьи КПК')
    const top = row(d)
    const search = lv(top, 'input')
    search.placeholder = 'Поиск по названию или содержанию'
    const create = btn(top, '＋ Новая статья', () => edit(true))
    const types = lv(d, 'div', '', 'qFilters')
    const split = lv(d, 'div', '', 'qArticles')
    const results = lv(split, 'div', '', 'qResults'),
      preview = lv(split, 'div', '', 'qPreview')
    const foot = row(d)
    const apply = btn(
      foot,
      'Выбрать статью',
      () => {
        d.close()
        done(active)
      },
      'primary',
    )
    const modify = btn(foot, 'Изменить статью', () => edit(false))
    const cancel = btn(foot, 'Отменить правку', () => {
      active = previous
      mode(false)
      draw()
    })
    const error = lv(foot, 'span', '', 'qArticleError')
    const keys = [...new Set([...articles.keys(), ...articleDrafts.keys()])]
    const names = { task: 'Задания', journal: 'Журнал', encyclopedia: 'Энциклопедия', info: 'Сведения' }
    const classify = (a) => (Object.hasOwn(names, a.type) ? a.type : 'other')
    const available = new Set(keys.map((k) => classify(articleData(k))))
    let type =
        active && articleData(active)
          ? classify(articleData(active))
          : [...Object.keys(names), 'other'].find((k) => available.has(k)),
      previous
    function mode(editing) {
      for (const el of [top, types, results]) el.inert = editing
      modify.hidden = editing
      cancel.hidden = !editing
      apply.textContent = editing ? 'Применить и выбрать' : 'Выбрать статью'
      error.textContent = ''
    }
    function edit(fresh) {
      const target = fresh ? articleTarget() : articleData(active)?.path
      if (!target) {
        error.textContent = 'Нет доступного файла статей. Подключите энциклопедию игры.'
        return
      }
      previous = active
      mode(true)
      apply.disabled = false
      let item = articleData(active)
      if (fresh) {
        const base = (id() || 'quest') + '_article'
        active = base
        for (let i = 2; keys.includes(active); i++) active = base + '_' + i
        item = { path: target, title: '', text: '', type: 'task', group: '', icon: '' }
        results.querySelector('.on')?.classList.remove('on')
      }
      const entry = fresh ? btn(results, 'Новая статья', null, 'on') : results.querySelector('.on')
      if (fresh) results.prepend(entry)
      results.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
      preview.replaceChildren()
      const form = lv(preview, 'div', '', 'qArticleForm')
      const title = lv(lv(form, 'label', 'Название статьи'), 'input')
      title.value = item.title
      title.oninput = () => {
        if (entry) entry.textContent = title.value.trim() || 'Без названия'
      }
      const text = lv(lv(form, 'label', 'Текст статьи'), 'textarea')
      text.value = item.text.replaceAll('\\n', '\n')
      title.focus()
      apply.onclick = () => {
        if (!title.value.trim() || !text.value.trim()) {
          error.textContent = 'Заполните название и текст.'
          return
        }
        articleDrafts.set(active, { ...item, title: title.value.trim(), text: text.value.trim() })
        change()
        d.close()
        done(active)
      }
    }
    function draw() {
      apply.onclick = () => {
        d.close()
        done(active)
      }
      types.replaceChildren()

      results.replaceChildren()
      preview.replaceChildren()
      const all = keys.map((k) => [k, articleData(k)])
      const filter = (parent, label, on, fn) => btn(parent, label, fn, on ? 'on' : '')
      for (const [value, label] of Object.entries({ ...names, other: 'Прочее' })) {
        const count = all.filter(([, a]) => classify(a) === value).length
        if (count)
          filter(types, label + ' · ' + count, type === value, () => {
            type = value
            draw()
          })
      }
      const q = search.value.trim().toLowerCase()
      const choices = all.filter(
        ([key, a]) => classify(a) === type && [key, a.title, a.text].join(' ').toLowerCase().includes(q),
      )
      if (!choices.some(([key]) => key === active)) active = choices[0]?.[0]
      modify.disabled = apply.disabled = !active
      if (!active) {
        lv(results, 'p', 'Нет совпадений')
        return
      }
      let selected
      for (const [key, a] of choices) {
        const b = btn(results, a.title, () => {
          selected?.classList.remove('on')
          selected = b
          active = key
          b.classList.add('on')
          articlePreview(preview, key)
          preview.scrollTop = 0
        })
        if (key === active) {
          selected = b
          b.classList.add('on')
        }
      }
      articlePreview(preview, active)
      selected.scrollIntoView({ block: 'nearest' })
    }
    search.oninput = draw
    mode(false)
    draw()
    search.focus()
  }
  function questHeader(summary, open) {
    const head = lv(summary, 'div', '', 'qHead')
    const icon = btn(head, '◎', open, 'questIcon')
    icon.title = 'Выбрать значок из игровых текстур'
    return { head, icon }
  }
  function priority(host, fields) {
    const bar = lv(host, 'div', '', 'qPriority')
    help(
      lv(bar, 'strong', 'Приоритет'),
      'Приоритет',
      fields
        ? 'Выберите приоритет или введите точное значение справа. Авто использует стандартное значение игры.'
        : undefined,
    )
    const values = [
      ['', 'Авто'],
      [fields ? '1' : '0', 'Высокий'],
      [fields ? '2' : '250', 'Обычный'],
      [fields ? '10' : '500', 'Низкий'],
    ]
    const controls = values.map(([value, label]) =>
      btn(bar, label, () => {
        input.value = value
        update()
      }),
    )
    const input = lv(bar, 'input')
    input.type = 'number'
    input.min = fields ? '0' : '-1'
    input.max = fields ? '255' : '4294967295'
    input.setAttribute('aria-label', 'Точный приоритет')
    input.placeholder = 'Авто'
    input.value =
      (fields ? (fields.get('prior') === '0' ? '' : fields.get('prior')) : task.getAttribute('prio')) || ''
    function sync() {
      controls.forEach((b, i) => b.setAttribute('aria-pressed', String(input.value === values[i][0])))
    }
    function update() {
      if (fields) fields.set('prior', input.value || '0')
      else if (input.value) task.setAttribute('prio', input.value)
      else task.removeAttribute('prio')
      sync()
      change()
    }
    input.oninput = update
    sync()
  }
  const targetAreas = new Map(),
    targets = new Map(),
    hints = new Map(),
    hintSources = new Map()
  async function loadTargets(source) {
    const registry = new Map(),
      objectTitles = new Map()
    try {
      readLtx(source.cat, decodeConfig(await source.read('config/game_maps_single.ltx')))
      finishMaps(source.cat)
    } catch {}
    try {
      const text = decodeConfig(await source.read('config/game_story_ids.ltx'))
      for (const [sid, key] of questStoryIds(text)) registry.set(sid, key)
      for (const [sid, title] of storyLabels(text)) objectTitles.set(sid, title)
    } catch {}
    let spawn
    try {
      if (project && directory === source.root) spawn = project
      else {
        const bytes = new Uint8Array(await source.read('spawns/all.spawn'))
        let vertices
        try {
          vertices = graphLevels(await source.read('game.graph'), bytes)
        } catch {}
        spawn = parse(bytes, vertices)
      }
    } catch {}
    if (source !== src) return
    for (const code of source.cat.maps.keys())
      if (!serviceLevel(code)) targetAreas.set(code, levelLabel(source.cat, code))
    indexTargets(source, spawn, registry, objectTitles)
  }
  function indexTargets(source, spawn, registry, objectTitles) {
    const campsOnly = !registry
    if (campsOnly) {
      for (const [key, target] of targets) if (target.kind === 6) targets.delete(key)
    }
    const add = (key, item = {}) => {
      if (!key) return
      const data = { key, kind: kinds.length, area: 'unknown', ...item }
      data.title = questTargetTitle(data)
      data.search = [key, data.name, data.title, data.level, data.area, data.sid, kinds[data.kind]?.[0]]
        .join(' ')
        .toLowerCase()
      targets.set(key.toLowerCase(), data)
    }
    if (registry) for (const [sid, key] of registry) add(key, { sid })
    if (!spawn) return
    const cat = spawn === project ? catalog : source.cat
    for (const [file, rows] of spawn.groups) {
      if (!file.startsWith('alife_')) continue
      const area = file.slice(6, -4),
        level = levelLabel(cat, area)
      if (!serviceLevel(area)) targetAreas.set(area, level)
      for (const r of rows) {
        if (campsOnly && r.cls !== 'smart_terrain') continue
        const live = spawn === project && drafts.has(r) ? values(r) : null
        const sid = Number(live?.story_id ?? r.fields.get('story_id')?.value)
        const isCamp = r.cls === 'smart_terrain'
        if (
          isCamp &&
          /^\s*type\s*=\s*(?:general_lair|general_monster|monster_lair)\b/im.test(
            live?.custom_data || r.fields.get('custom_data')?.value || '',
          )
        )
          continue
        const key = isCamp ? 'camp:' + area + ':' + r.id : registry.get(sid)
        if (!key || spawn.deleted?.has(r.id)) continue
        const meta = metadata(r, null, cat)
        const kind = categoryOf(r, r.fields.get('visual_name')?.value || '')
        const pos = String(live?.position || r.fields.get('position')?.value || '')
          .split(',')
          .map(Number)
        const symbol = ['♙', '◇', '▣', '☀', '✧', '☢', '⚑', '⊕', '⇄', '⚙', '⌖', '▥', '⬡', '☣', '▤'][kind]
        add(key, {
          sid: sid < 65535 ? sid : undefined,
          area,
          level,
          symbol,
          kind,
          sprite: meta.sprite,
          title: isCamp
            ? campLabel(live?.custom_data ?? r.fields.get('custom_data')?.value) || live?.name || r.name
            : objectTitles.get(sid) || meta.title,
          name: live?.name || r.name,
          pos: pos.length === 3 && pos.every(Number.isFinite) ? pos : null,
        })
      }
    }
  }
  function targetCard(button, target) {
    if (!target) {
      button.textContent = '◎  Выбрать объект'
      return
    }
    const icon = lv(button, 'span', target.symbol || '◎', 'qTargetIcon')
    if (target.sprite) src.drawSprite(icon, target.sprite)
    const text = lv(button, 'span')
    lv(text, 'strong', target.title || target.key)
    const detail = [
      target.level || 'Без привязки к локации',
      target.kind !== 6 && target.title && target.title !== target.key && target.key,
    ]
      .filter(Boolean)
      .join(' · ')
    if (detail) lv(text, 'small', detail)
  }
  function pickTarget(key, restrict, done) {
    const camps = restrict?.includes(6)
    if (camps && project && directory === src.root) indexTargets(src, project)
    const d = logicPopup(camps ? 'Выбор лагеря' : 'Объект на карте')
    d.classList.add('qPicker', 'qTargetBrowser')
    const search = lv(d, 'input')
    search.placeholder = camps
      ? 'Название или ID лагеря на любой локации'
      : 'Имя объекта, локация или Story ID'
    const filters = lv(d, 'div', '', 'qKinds')
    const layout = lv(d, 'div', '', 'qTargetLayout')
    const locations = lv(layout, 'div', '', 'qLocations')
    const grid = lv(layout, 'div', '', 'qTiles qTargets')
    const view = lv(layout, 'div', '', 'qTargetView')
    const caption = lv(view, 'strong')
    const map = lv(view, 'div', '', 'qMiniMap')
    const info = lv(view, 'small')
    const source = src,
      cache = new Map()
    const types = new Map([
      [0, ['Сталкеры', 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a8 5 0 0 1 16 0v2z']],
      [1, ['Рестрикторы', 'M12 2l10 10-10 10L2 12zM12 8v5m0 3v.3']],
      [2, ['Ящики', 'M3 5h18v15H3zM3 10h18M10 9h4v4h-4zM7 14v6m10-6v6']],
      [8, ['Переходы', 'M11 3H4v18h7M9 12h13m-5-5 5 5-5 5']],
      [9, ['Транспорт', 'M3 11l3-6h12l3 6v8H3zM3 11h18M6 15h2m8 0h2M5 19v2m14-2v2']],
      [12, ['Физ-объекты', 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10']],
    ])
    if (camps) types.set(6, ['Лагеря', 'M3 21V3l17 4-17 5'])
    if (restrict) for (const k of types.keys()) if (!restrict.includes(k)) types.delete(k)
    const areas = [...targetAreas].sort(([a], [b]) => a.localeCompare(b))
    const pool = [...targets.values()]
      .filter((t) => types.has(t.kind) && targetAreas.has(t.area))
      .sort((a, b) => a.title.localeCompare(b.title, 'ru', { numeric: true }))
    const selectedTarget = pool.find((t) => t.key.toLowerCase() === key.toLowerCase())
    let area =
        selectedTarget?.area ||
        (restrict && areas.find(([, title]) => title === sectionLabel(path))?.[0]) ||
        areas[0]?.[0],
      kind = selectedTarget?.kind ?? types.keys().next().value,
      previewed,
      buttons = new Map()
    async function background(area, config, size = 1024) {
      for (const path of mapTextures(area, config?.texture)) {
        try {
          return dds(await source.read(path), true, size)
        } catch {}
      }
    }
    function preview(target) {
      if (previewed === target) return
      buttons.get(previewed)?.classList.remove('preview')
      previewed = target
      buttons.get(target)?.classList.add('preview')
      caption.textContent = target.level || 'Без привязки к локации'
      info.textContent = [
        target.name,
        target.kind !== 6 && target.key,
        target.sid != null ? 'Story ID ' + target.sid : '',
        target.pos ? 'X ' + Math.round(target.pos[0]) + ' · Z ' + Math.round(target.pos[2]) : '',
      ]
        .filter(Boolean)
        .join('\n')
      map.replaceChildren()
      if (!target.pos) {
        map.textContent = 'Положение неизвестно'
        return
      }
      const local = levelMap(source.cat, target.area)
      const terrain = validTerrain(local?.rect) ? local : null
      const nearby = pool.filter((t) => t.area === target.area && t.pos)
      const rect = terrain?.rect || targetBounds(nearby)
      const [a, b, c, e] = rect
      const canvas = lv(map, 'canvas')
      canvas.width = 490
      canvas.height = 600
      const ctx = canvas.getContext('2d')
      const scale = Math.min(462 / (c - a), 572 / (e - b))
      const coords = (t) => [245 + (t.pos[0] - (a + c) / 2) * scale, 300 - (t.pos[2] - (b + e) / 2) * scale]
      function paint(image) {
        if (!canvas.isConnected) return
        if (image)
          ctx.drawImage(
            image,
            245 - ((c - a) * scale) / 2,
            300 - ((e - b) * scale) / 2,
            (c - a) * scale,
            (e - b) * scale,
          )
        else {
          ctx.fillStyle = '#141914'
          ctx.fillRect(0, 0, 490, 600)
          ctx.strokeStyle = '#353a30'
          ctx.beginPath()
          for (let j = 0; j < 600; j += 40) {
            ctx.moveTo(0, j)
            ctx.lineTo(490, j)
            ctx.moveTo(j, 0)
            ctx.lineTo(j, 600)
          }
          ctx.stroke()
          ctx.fillStyle = '#cac8b5'
          ctx.font = '21px sans-serif'
          ctx.fillText('Схема · север ↑', 12, 29)
        }
        for (const t of nearby)
          if (buttons.has(t)) {
            ctx.beginPath()
            ctx.arc(...coords(t), 6, 0, 2 * Math.PI)
            ctx.fillStyle = '#eee9cf'
            ctx.fill()
            ctx.strokeStyle = '#171914'
            ctx.lineWidth = 2
            ctx.stroke()
          }
        const [x, y] = coords(target)
        for (const r of [21, 8]) {
          ctx.beginPath()
          ctx.arc(x, y, r, 0, 2 * Math.PI)
          ctx.strokeStyle = '#15120c'
          ctx.lineWidth = 10
          ctx.stroke()
          ctx.strokeStyle = '#ffc14a'
          ctx.lineWidth = 5
          ctx.stroke()
          if (r === 8) {
            ctx.fillStyle = '#ffc14a'
            ctx.fill()
          }
        }
      }
      paint()
      if (terrain) {
        if (!cache.has(target.area)) cache.set(target.area, background(target.area, terrain))
        cache.get(target.area).then((image) => {
          if (image) paint(image)
        })
      }
      canvas.onclick = (event) => {
        const bounds = canvas.getBoundingClientRect()
        let best,
          dist = 32
        for (const t of nearby)
          if (buttons.has(t)) {
            const [x, y] = coords(t)
            const delta = Math.hypot(
              x - (event.offsetX * 490) / bounds.width,
              y - (event.offsetY * 600) / bounds.height,
            )
            if (delta < dist) {
              best = t
              dist = delta
            }
          }
        if (best) {
          const card = buttons.get(best)
          card.focus({ preventScroll: true })
          card.scrollIntoView({ block: 'nearest' })
        }
      }
    }
    function choose(target) {
      if (done) {
        d.close()
        done(target)
        return
      }
      put(current, 'object_story_id', target.key)
      if (!get(current, 'map_location_type'))
        put(
          current,
          'map_location_type',
          src.cat.spotTypes?.has('green_location')
            ? 'green_location'
            : src.cat.spotTypes?.keys().next().value || 'green_location',
        )
      d.close()
      change()
      render()
    }
    const typeButtons = new Map(),
      locationButtons = new Map()
    for (const [code, [title, icon]] of types) {
      const b = btn(filters, '', () => {
        kind = code
        draw()
      })
      pictogram(b, icon)
      lv(b, 'span', title)
      typeButtons.set(code, b)
    }
    for (const [code, title] of areas) {
      const b = btn(locations, '', () => {
        area = code
        if (camps) search.value = ''
        draw()
      })
      const thumb = lv(b, 'span', '', 'qMapThumb')
      pictogram(thumb, 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17')
      lv(b, 'span', title)
      locationButtons.set(code, b)
    }
    async function thumbnails() {
      for (const [code, b] of locationButtons) {
        if (!d.isConnected) return
        const image = await background(code, levelMap(source.cat, code), 128)
        if (image) b.firstElementChild.replaceChildren(image)
      }
    }
    thumbnails()
    function draw() {
      const terms = search.value.toLowerCase().trim().split(/\s+/)
      const globalSearch = camps && !!terms[0]
      for (const [code, b] of typeButtons) b.setAttribute('aria-pressed', String(code === kind))
      for (const [code, b] of locationButtons)
        b.setAttribute('aria-pressed', String(!globalSearch && code === area))
      grid.replaceChildren()
      buttons.clear()
      previewed = null
      const matches = pool.filter(
        (t) =>
          (globalSearch || t.area === area) &&
          t.kind === kind &&
          terms.every((term) => t.search.includes(term)),
      )
      for (const t of matches) {
        const card = btn(grid, '', () => choose(t), 'qTarget')
        buttons.set(t, card)
        card.setAttribute('aria-pressed', String(t.key === key))
        targetCard(card, t)
        card.onmouseenter = card.onfocus = () => preview(t)
      }
      view.hidden = !matches.length
      if (!matches.length) {
        lv(
          grid,
          'p',
          camps
            ? globalSearch
              ? 'Лагеря не найдены'
              : 'На этой локации лагеря не найдены'
            : !pool.length
              ? 'Нет доступных объектов со Story ID'
              : search.value
                ? 'Ничего не найдено'
                : 'На этой локации нет объектов выбранного типа с зарегистрированным Story ID',
        )
        if (search.value)
          btn(grid, 'Очистить поиск', () => {
            search.value = ''
            draw()
          })
        return
      }
      grid.scrollTop = 0
      const initial = matches.find((t) => t.key === key) || matches[0]
      preview(initial)
      buttons.get(initial).scrollIntoView({ block: 'nearest' })
    }
    search.oninput = draw
    draw()
    locationButtons.get(area)?.scrollIntoView({ block: 'nearest' })
    search.focus()
  }
  function spotButton(host, key, fn) {
    const b = btn(host, '', fn)
    const [symbol, title] = spotLabels[key] || ['◎', key.replaceAll('_', ' ') || 'Выбрать метку']
    const icon = lv(b, 'span', symbol)
    b.append(title)
    const asset = src.cat.spotTypes?.get(key)
    const sprite = typeof asset === 'string' ? src.cat.sprites.get(asset) : asset
    if (sprite) src.drawSprite(icon, sprite)
    return b
  }
  function markerPanel() {
    const box = block(body, 'Отметка на карте')
    const story = get(current, 'object_story_id'),
      kind = get(current, 'map_location_type')
    const area = lv(box, 'div', '', 'qMarker')
    const target = btn(area, '', () => pickTarget(story), 'qTarget')
    targetCard(target, targets.get(story.toLowerCase()) || (story ? { key: story } : null))
    spotButton(area, kind, () => {
      const d = logicPopup('Тип метки')
      d.classList.add('qPicker')
      const grid = lv(d, 'div', '', 'spotGrid qSpots')
      const options = src.cat.spotTypes?.size ? src.cat.spotTypes.keys() : Object.keys(spotLabels)
      for (const k of new Set([...options, kind].filter(Boolean))) {
        const b = spotButton(grid, k, () => {
          put(current, 'map_location_type', k)
          d.close()
          change()
          render()
        })
        b.setAttribute('aria-pressed', String(k === kind))
      }
    })
    const hint = first(current, 'map_location_type')?.getAttribute('hint')
    const input = field(
      area,
      'Подсказка метки',
      hints.get(current) ?? tr(hint),
      (v) => hints.set(current, v),
      'Текст при наведении',
    )
    input.disabled = !kind
    if (kind || story)
      removeButton(box, 'Убрать метку', () => {
        for (const k of ['map_location_type', 'object_story_id', 'map_location_hidden']) put(current, k, '')
        hints.delete(current)
        change()
        render()
      })
  }
  function render() {
    const top = body.scrollTop
    body.replaceChildren()
    const summary = block(body, 'Задание в КПК')
    const { head, icon } = questHeader(summary, () => pickQuestIcon())
    src.drawSprite(icon, questSprite(artwork(steps()[0]), src.cat.sprites))
    const keyInput = field(
      head,
      'ID квеста',
      id(),
      original
        ? null
        : (v) => {
            task.setAttribute('id', v)
            title.placeholder = questTitle(v)
            drawNews()
            nav(tabs)
          },
      'test_quest',
    )
    const title = field(
      head,
      'Название',
      labelOf(task, 'title'),
      (v) => {
        labels.set(task, v)
        drawNews()
        nav(tabs)
      },
      questTitle(id()),
    )
    if (!original && !id()) keyInput.focus()
    priority(summary)
    const issue = row(summary)
    help(lv(issue, 'span', 'Выдача квеста'), 'Выдача квеста')
    for (const [p, f] of files) {
      if (!original || !f.text.includes('<task')) continue
      for (const n of nodes(f, 'info_portion'))
        if (n.children.some((c) => c.name === 'task' && f.text.slice(c.body, c.close).trim() === id())) {
          const key = nodeId(n)
          btn(issue, removedGrants.has(key) ? '↶ ' + key : key + ' ×', () => {
            if (removedGrants.has(key)) removedGrants.delete(key)
            else removedGrants.add(key)
            change()
            render()
          }).title = removedGrants.has(key) ? 'Вернуть привязку' : 'Отвязать выдачу квеста'
        }
    }
    if (grant)
      btn(issue, grant + ' ×', () => {
        grant = ''
        change()
        render()
      })
    else
      btn(issue, '＋ Инфопорция выдачи', () =>
        pickInfoId((v) => {
          grant = v
          change()
          render()
        }),
      )
    const notification = block(body, 'Сообщение при получении квеста')
    help(
      notification.querySelector('h3'),
      'Сообщение при получении квеста',
      'Игра показывает заголовок и название задания. Картинка сообщения сохраняется в ui_iconstotal.xml. Для картинки из другой DDS или отдельного текста нужен стандартный news_manager.script. Смена картинки в XML действует также при завершении и провале. Пустое поле возвращает название задания.',
    )
    const card = lv(notification, 'div', '', 'qNews')
    const picture = btn(card, '◎', () => pickQuestIcon(true), 'questIcon')
    picture.title = 'Сменить картинку сообщения'
    const caption = src.cat.strings.get('general_new_task') || 'Получено задание'
    const defaultMessage = () => title.value.trim() || questTitle(id())
    let resetNews
    const message = field(
      card,
      caption,
      newsText,
      newsDoc
        ? (v) => {
            newsText = v === defaultMessage() ? '' : v
            resetNews.disabled = !newsArt && !newsText
          }
        : null,
    )
    function drawNews() {
      picture.replaceChildren()
      const holder = lv(picture, 'span', '◎')
      src.drawSprite(holder, questSprite(newsArt || defaultNews(), src.cat.sprites))
      if (!newsText) message.value = defaultMessage()
    }
    message.onblur = () => {
      if (!newsText) message.value = defaultMessage()
    }
    drawNews()
    if (newsDoc || files.has(QuestAtlas.path)) {
      btn(card, 'Сменить картинку', () => pickQuestIcon(true))
      btn(card, 'Как в КПК', () => {
        newsArt = artwork(steps()[0])
        change()
        render()
      }).disabled = !get(steps()[0], 'icon')
      resetNews = btn(card, 'По умолчанию', () => {
        newsArt = undefined
        newsText = ''
        change()
        render()
      })
      resetNews.disabled = !newsArt && !newsText
    } else {
      picture.disabled = true
      lv(card, 'small', 'Не найден ui_iconstotal.xml или совместимый news_manager.script.')
    }
    const tabs = lv(body, 'div', '', 'qTabs')
    nav(tabs)
    const i = steps().indexOf(current)
    const detail = block(body, i ? 'Задача ' + i : 'Весь квест')
    const line = row(detail)
    field(
      line,
      i ? 'Текст задачи' : 'Текст в журнале',
      labelOf(current, 'text'),
      (v) => {
        labels.set(current, v)
        nav(tabs)
      },
      i ? 'Что нужно сделать' : 'Как название квеста',
    )
    if (i) {
      for (const [delta, symbol] of [
        [-1, '↑'],
        [1, '↓'],
      ]) {
        const b = btn(line, symbol, () => {
          const other = steps()[i + delta]
          if (delta < 0) other.before(current)
          else other.after(current)
          change()
          render()
        })
        b.disabled = i + delta < 1 || i + delta >= steps().length
        b.title = delta < 0 ? 'Передвинуть выше' : 'Передвинуть ниже'
      }
      removeButton(detail, 'Удалить задачу', async () => {
        if (!(await compassPrompt('Удалить задачу вместе с условиями?', 'Удалить'))) return
        labels.delete(current)
        current.remove()
        current = steps()[i - 1]
        change()
        render()
      })
    } else if (!original || src.root.kind === 'directory') removeButton(detail, 'Удалить квест', deleteQuest)
    const article = get(current, 'article')
    if (!i || article) {
      const panel = block(body, 'Описание квеста')
      const actions = row(panel)
      const preview = lv(actions, 'div', '', 'qPreview')
      articlePreview(preview, article)
      const set = (value) => {
        put(current, 'article', value)
        change()
        render()
      }
      btn(actions, article ? 'Сменить статью' : 'Выбрать статью', () => pickArticle(article, set))
      if (article) btn(actions, 'Убрать', () => set(''))
    }
    if (i) markerPanel()
    const pair = grid(body)
    pair.classList.add('qOutcomes')
    outcomes(pair, 'complete', '✓ Завершение')
    outcomes(pair, 'fail', '× Провал')
    const cancel = block(pair, '⊘ Отмена')
    cancel.classList.add('reversed')
    cancel.setAttribute('aria-disabled', 'true')
    const actions = row(cancel)
    lv(actions, 'span', 'Инфопорции')
    lv(actions, 'button', '＋ Выбрать').disabled = true
    lv(cancel, 'small', 'В «Тени Чернобыля» нет отдельного статуса отмены задания.')
    body.scrollTop = top
  }
  function taskEdit(words, tipWords) {
    check(/^[\w.-]+$/.test(id()), 'Укажите ID квеста латиницей без пробелов.')
    if (!original)
      check(![...tasks.values()].flat().some((t) => t.id === id()), 'Квест с таким ID уже существует.')
    const prio = Number(task.getAttribute('prio'))
    check(Number.isInteger(prio) && prio >= -1 && prio <= 4294967295, 'Проверьте приоритет квеста.')
    const clone = task.cloneNode(true)
    const writeLabel = (node, target, key, suffix, fallback) => {
      const value =
        labelOf(node, key) ||
        (key === 'title' ? questTitle(id()) : fallback ? '' : 'Задача ' + steps().indexOf(node))
      if (!value && fallback) {
        put(target, key, fallback)
        return
      }
      check(value, 'Заполните название и тексты задач.')
      if (value === tr(get(node, key))) return
      const base = id() + '_' + suffix
      const owner = original && get(node, key) === base
      const shared =
        owner &&
        [...tasks.values()].some((records) =>
          records.some(
            (other) =>
              other !== original && (other.title === base || other.steps?.some((step) => step.text === base)),
          ),
        )
      const next = questStringKey(base, src.cat.strings, words, owner && !shared)
      words[next] = value
      put(target, key, next)
    }
    writeLabel(task, clone, 'title', 'title')
    const objs = children(clone, 'objective')
    steps().forEach((s, i) => {
      const o = objs[i]
      if (!i && get(s, 'text') === get(task, 'title') && !labels.has(s)) put(o, 'text', get(clone, 'title'))
      else writeLabel(s, o, 'text', i ? 'name_' + i : 'description', !i && get(clone, 'title'))
      const seen = new Set()
      for (const n of o.children) {
        if (!/^(infoportion|function)_(?:set_|call_)?(?:complete|fail)$/.test(n.tagName)) continue
        const v = n.textContent.trim(),
          pair = n.tagName + ' ' + v
        check(
          /^[\w.-]+$/.test(v) && !seen.has(pair),
          'Проверьте условие или действие · ' + (i ? 'задача ' + i : 'весь квест') + ' · ' + n.tagName,
        )
        seen.add(pair)
      }
      for (const suffix of ['complete', 'fail']) QuestRules.compile(s, o, suffix)
      if (!i) return
      const marker = first(o, 'map_location_type')
      if (marker && hints.has(s)) {
        const value = hints.get(s),
          old = marker.getAttribute('hint')
        if (!value) marker.removeAttribute('hint')
        else if (value !== tr(old)) {
          const base = id() + '_tips_' + i
          const shared =
            steps().some(
              (other) => other !== s && first(other, 'map_location_type')?.getAttribute('hint') === base,
            ) ||
            [...tasks].some(([p, records]) =>
              records.some(
                (r) => r !== original && files.get(p).text.slice(r.node.start, r.node.end).includes(base),
              ),
            )
          const key = questStringKey(base, src.cat.strings, tipWords, old === base && !shared)
          marker.setAttribute('hint', key)
          tipWords[key] = value
        }
      }
      if (marker || first(o, 'object_story_id'))
        check(
          get(o, 'map_location_type') && get(o, 'object_story_id'),
          'Для метки укажите её тип и Story ID.',
        )
    })
    const doc = files.get(path),
      nl = doc.text.includes('\r\n') ? '\r\n' : '\n'
    const raw = xml
      .serializeToString(clone)
      .replace(/<!--qref(\d+)-->/g, (_, n) => comments[n])
      .replace(/\r?\n/g, nl)
    return spliceQuest(doc, original?.node, raw)
  }
  function spliceQuest(doc, node, raw) {
    const nl = doc.text.includes('\r\n') ? '\r\n' : '\n'
    const root = doc.roots.find(
      (n) =>
        n.name !== 'game_task' &&
        (n.name === 'game_tasks' || n.name === 'xml' || n.children.some((c) => c.name === 'game_task')),
    )
    check(!root?.single, 'Контейнер заданий закрыт одиночным тегом.')
    const start = node?.start ?? root?.close ?? doc.text.length
    return doc.text.slice(0, start) + (node ? raw : nl + '\t' + raw + nl) + doc.text.slice(node?.end ?? start)
  }
  // Preserve every journal reference to the old rectangle, including other tasks.
  function stageArtwork(updates, key, art) {
    const atlas = files.get(QuestAtlas.path)
    const target = QuestAtlas.name(key).toLowerCase()
    const sprite = art && questSprite(art, src.cat.sprites)
    if (art && !sprite) return art
    if (!atlas || (!art && !QuestAtlas.read(atlas, key)?.marker)) return art
    const refs = new Map()
    for (const p of tasks.keys()) {
      const before = files.get(p)
      const doc = updates.has(p) ? NpcXml.open(NpcXml.encode(updates.get(p), before.encoding)) : before
      if (!doc.text.toLowerCase().includes(target)) continue
      const links = nodes(doc, 'game_task')
        .flatMap((task) => [task, ...task.children.filter((n) => n.name === 'objective')])
        .flatMap((n) =>
          n.children.filter(
            (c) => c.name === 'icon' && doc.text.slice(c.body, c.close).trim().toLowerCase() === target,
          ),
        )
      if (links.length) refs.set(p, { doc, links })
    }
    const result = QuestAtlas.plan(atlas, key, sprite, src.cat.sprites, refs.size > 0)
    if (!result) return art
    if (result.journal)
      for (const [p, { doc, links }] of refs) {
        let text = doc.text
        for (const n of links.sort((a, b) => b.body - a.body))
          text = text.slice(0, n.body) + result.journal + text.slice(n.close)
        updates.set(p, text)
      }
    if (result.text !== atlas.text) updates.set(QuestAtlas.path, result.text)
  }
  function refreshXml(p, next, key) {
    if (p !== QuestAtlas.path) return index(p, next)
    files.set(p, next)
    for (const cat of [src.cat, project && directory === src.root && catalog]) {
      if (!cat) continue
      cat.sprites.delete(QuestAtlas.name(key).toLowerCase())
      readXml(cat, p, next.text)
    }
  }
  async function xmlPlans(updates) {
    await allow(src.root, 'readwrite')
    const plans = []
    for (const [p, text] of updates) {
      check(!project?.logicFiles?.has(p), 'Сначала сохраните изменения этого файла в мини-СДК · ' + p)
      const before = files.get(p)
      if (before.text === text) continue
      const next = NpcXml.open(NpcXml.encode(text, before.encoding))
      let handle = src.root
      const parts = p.split('/')
      for (const part of parts.slice(0, -1)) handle = await child(handle, part, true)
      const dir = handle
      handle = await child(dir, parts.at(-1))
      await verify(handle, before.bytes, 'На диске изменён файл ' + p)
      plans.push({ p, before, next, handle, dir })
    }

    return plans
  }
  async function addNewsPlan(plans, key, data) {
    if (!newsDoc || JSON.stringify(newsDoc.entries.get(key)) === JSON.stringify(data)) return
    const dir = await child(src.root, 'scripts', true)
    const handle = await child(dir, 'news_manager.script')
    const next = QuestNews.patch(newsDoc, key, data)
    plans.push({ p: QuestNews.path, before: newsDoc, next, handle, dir })
    return next
  }
  async function deleteQuest() {
    const rec = original,
      p0 = path
    if (
      busy ||
      !(await compassPrompt(
        rec
          ? 'Удалить квест «' +
              tr(rec.title || rec.id) +
              '» и его выдачу из инфопорций? Изменения запишутся на диск сразу. Ссылки в Lua нужно проверить отдельно.'
          : 'Удалить черновик квеста?',
        'Удалить',
      ))
    )
      return
    if (busy || original !== rec || path !== p0) return
    busy = true
    controls()
    try {
      const pos = tasks.get(path).indexOf(rec)
      if (rec) {
        status('Удаление квеста…')
        check(
          [...tasks.values()].flat().filter((t) => t.id === rec.id).length === 1,
          'Найдено несколько квестов с одинаковым ID. Проверьте привязки выдачи.',
        )
        const updates = new Map()
        for (const [p, doc] of files) {
          const cuts = p === path ? [rec.node] : []
          for (const info of nodes(doc, 'info_portion'))
            for (const n of info.children)
              if (n.name === 'task' && doc.text.slice(n.body, n.close).trim() === rec.id) cuts.push(n)
          if (!cuts.length) continue
          let text = doc.text
          for (const n of cuts.sort((a, b) => b.start - a.start))
            text = text.slice(0, n.start) + text.slice(n.end)
          updates.set(p, text)
        }
        stageArtwork(updates, rec.id)
        const plans = await xmlPlans(updates)
        const updatedNews = await addNewsPlan(plans, rec.id, undefined)
        await commitQuests(plans)
        if (updatedNews) newsDoc = updatedNews
        for (const { p, next } of plans) if (p !== QuestNews.path) refreshXml(p, next, rec.id)
        for (const cat of [src.cat, project && directory === src.root && catalog]) {
          if (!cat) continue
          cat.logicResources?.task.delete(rec.id)
          logicInfoCache.delete(cat)
        }
      }
      openFile(path, Math.max(0, pos))
      status(rec ? 'Удалён квест · ' + rec.id : 'Черновик удалён')
    } catch (e) {
      status(e.message)
    } finally {
      busy = false
      controls()
    }
  }
  async function save() {
    if (nativeTasks.has(path)) return saveNative()
    status('Сохранение квеста…')
    busy = true
    controls()
    try {
      const words = {},
        updates = new Map()
      const tipWords = {}
      QuestRules.blocks.clear()
      updates.set(path, taskEdit(words, tipWords))
      const used = new Set([
        grant,
        ...[...task.querySelectorAll('*')]
          .filter((n) => n.tagName.startsWith('infoportion_'))
          .map((n) => n.textContent.trim()),
      ])
      const newInfos = new Map()
      for (const key of used) {
        const record = pending.get(key)
        if (!record) continue
        const p = record.path,
          fields = record.fields.slice()
        for (const [tag, value] of fields) if (portionKinds[tag][1] === 'info') used.add(value)
        if (key === grant && !fields.some(([tag, value]) => tag === 'task' && value === id()))
          fields.push(['task', id()])
        if (!newInfos.has(p)) newInfos.set(p, [])
        newInfos.get(p).push({ id: key, fields })
      }
      if (grant && !pending.has(grant)) {
        const p = infos.get(grant),
          doc = files.get(p),
          node = nodes(doc, 'info_portion').find((n) => nodeId(n) === grant)
        check(
          !node.children.some((c) => c.name === 'task' && doc.text.slice(c.body, c.close).trim() === id()),
          'Эта инфопорция уже выдаёт квест.',
        )
        const tag = '<task>' + id() + '</task>'
        const text = node.single
          ? doc.text.slice(0, node.start) +
            node.tag.replace(/\/>$/, '>') +
            tag +
            '</info_portion>' +
            doc.text.slice(node.end)
          : doc.text.slice(0, node.close) + tag + doc.text.slice(node.close)
        updates.set(p, text)
      }
      for (const [p, records] of newInfos)
        updates.set(p, insertPortions(updates.get(p) ?? files.get(p).text, records))
      for (const key of removedGrants) {
        const p = infos.get(key)
        const old = files.get(p)
        const doc = updates.has(p) ? NpcXml.open(NpcXml.encode(updates.get(p), old.encoding)) : old
        const node = nodes(doc, 'info_portion').find((n) => nodeId(n) === key)
        const link = node.children.find(
          (n) => n.name === 'task' && doc.text.slice(n.body, n.close).trim() === id(),
        )
        check(link, 'Не найдена привязка ' + key)
        updates.set(p, doc.text.slice(0, link.start) + doc.text.slice(link.end))
      }
      const linked = new Set(steps().map((s) => get(s, 'article')))
      for (const records of newInfos.values())
        for (const record of records)
          for (const [tag, value] of record.fields) if (tag === 'article') linked.add(value)
      for (const [key, draft] of articleDrafts) {
        if (!linked.has(key) && !articles.has(key)) continue
        const p = draft.path,
          base = files.get(p)
        const doc = updates.has(p) ? NpcXml.open(NpcXml.encode(updates.get(p), base.encoding)) : base
        const node = nodes(doc, 'article').find((n) => nodeId(n) === key)
        const prev = articles.get(key)
        const makeKey = (suffix, value) => {
          const k = questStringKey('article_' + key + '_' + suffix, src.cat.strings, words, false)
          words[k] = value
          return k
        }
        const title = prev && tr(prev.title) === draft.title ? null : makeKey('title', draft.title)
        const text =
          prev && tr(prev.text).replaceAll('\\n', '\n') === draft.text ? null : makeKey('text', draft.text)
        updates.set(p, patchArticle(doc, node, key, title, text))
      }
      const table =
        tables.find((p) => p.endsWith('/rus/string_table_' + basename(path))) ||
        tables.find((p) => p.includes('/rus/') && p.includes('task')) ||
        tables.find((p) => p.includes('/rus/')) ||
        tables[0]
      const translations = new Map()
      function queue(target, key, value) {
        check(target, 'Для сохранения нужна таблица строк в config/text/rus или eng.')
        if (!translations.has(target)) translations.set(target, {})
        translations.get(target)[key] = value
      }
      for (const [key, value] of Object.entries(words)) queue(table, key, value)
      const oldNews = newsDoc?.entries.get(id())
      const newsKey = newsText
        ? oldNews?.key || questStringKey(id() + '_news', src.cat.strings, words, false)
        : undefined
      if (newsKey && src.cat.strings.get(newsKey) !== newsText)
        queue(hintSources.get(newsKey) || table, newsKey, newsText)
      const localTips = questTipTable(path, tables, table)
      for (const [key, value] of Object.entries(tipWords))
        queue(hintSources.get(key) || localTips, key, value)
      for (const [p, edits] of translations) {
        const doc = NpcXml.open(await src.read(p))
        const reserved = NpcXml.stringValues(doc)
        for (const key of Object.keys(edits))
          check(
            src.cat.strings.has(key)
              ? reserved.get(key)?.replaceAll('\\n', '\n') === src.cat.strings.get(key)
              : !reserved.has(key),
            'Таблица строк изменилась. Откройте редактор заново.',
          )
        files.set(p, doc)
        updates.set(p, NpcXml.translations(doc, null, edits).result.text)
      }
      const scriptArt = stageArtwork(updates, id(), newsArt)
      check(
        !scriptArt || newsDoc,
        'Эта картинка требует совместимого news_manager.script. Выберите изображение из ui_iconsTotal.dds.',
      )
      const plans = await xmlPlans(updates)
      const updatedNews = await addNewsPlan(
        plans,
        id(),
        scriptArt || newsKey ? { art: scriptArt, key: newsKey } : undefined,
      )
      const script = await QuestLua.plan(src.root, task, QuestRules.blocks)
      if (script) plans.push(script)
      await commitQuests(plans)
      if (updatedNews) newsDoc = updatedNews
      const saved = id()
      for (const { p, next } of plans) {
        if (p.endsWith('.script')) continue
        if (translations.has(p)) {
          for (const k of Object.keys(translations.get(p))) hintSources.set(k, p)
          files.delete(p)
          readXml(src.cat, p, next.text)
        } else refreshXml(p, next, saved)
      }
      if (project && catalog && directory === src.root) {
        logicInfoCache.delete(catalog)
        indexLogicXml(catalog, path, files.get(path).text)
        for (const { p, next } of plans)
          if (p !== path && !p.endsWith('.script') && !translations.has(p))
            indexLogicXml(catalog, p, next.text)
        for (const [k, v] of Object.entries({ ...words, ...tipWords })) catalog.strings.set(k, v)
      }
      search.value = ''
      $('qFile').textContent = '▤  ' + sectionLabel(path) + ' · ' + tasks.get(path).length
      select(
        tasks.get(path).find((t) => t.id === saved),
        steps().indexOf(current),
      )
      list.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
      status('Сохранено · ' + saved)
    } catch (e) {
      status(e.message)
    } finally {
      busy = false
      controls()
    }
  }
  $('qSave').onclick = save
})()

async function commitQuests(plans) {
  // Publish the quest after the string table and info portions it references.
  const done = []
  try {
    for (const plan of [...plans].reverse()) {
      await verify(plan.handle, plan.before.bytes, 'На диске изменён файл ' + plan.p)
      done.push(plan)
      await writeChecked(plan.handle, plan.next.bytes, plan.created ? null : plan.dir, plan.before.bytes)
    }
  } catch (e) {
    const errors = []
    for (const plan of done.reverse()) {
      try {
        try {
          await verify(plan.handle, plan.before.bytes, 'Без изменений')
          continue
        } catch {}
        await verify(plan.handle, plan.next.bytes, 'Конфликт')
        if (!plan.created) await writeChecked(plan.handle, plan.before.bytes)
      } catch {
        errors.push(plan.p)
      }
    }
    for (const plan of done.filter((p) => p.created)) {
      try {
        const size = (await plan.handle.getFile()).size
        if (size) await verify(plan.handle, plan.next.bytes, 'Конфликт')
        await plan.dir.removeEntry(plan.handle.name)
      } catch {
        errors.push(plan.p)
      }
    }
    throw errors.length ? Error(e.message + ' · Проверьте файлы ' + errors.join(', ')) : e
  }
}

function sectionLabel(path) {
  if (path.endsWith('.ltx')) {
    const zone = path.split('/').pop().slice(0, -4).replace(/^tm_/, '')
    return (
      { task_manager: 'Общие задания', sim: 'Симуляция', garbadge: 'Свалка', upgrades: 'Улучшения' }[zone] ||
      levelLabel(catalog, zone)
    )
  }
  const key = path
    .split('/')
    .pop()
    .replace(/\.xml$/i, '')
    .toLowerCase()
  const names = {
    game_tasks: 'Основные задания',
    game_tasks_by_vendor: 'Задания торговцев',
    tasks: 'Общие задания',
    escape: 'Кордон',
    garbage: 'Свалка',
    agroprom: 'Агропром',
    darkvalley: 'Тёмная долина',
    dark_valley: 'Тёмная долина',
    dark_valley_u: 'Лаборатория X18',
    bar: 'Бар',
    rostok: 'Дикая территория',
    yantar: 'Янтарь',
    military: 'Армейские склады',
    radar: 'Радар',
    pripyat: 'Припять',
    aes: 'ЧАЭС',
    aes2: 'ЧАЭС · второй блок',
    sarcofag: 'Саркофаг',
    sarcofag2: 'Саркофаг · второй уровень',
    deadcity: 'Мёртвый город',
    darkscape: 'Тёмная Лощина',
    agroprom_underground: 'Подземелья Агропрома',
    labx18: 'Лаборатория X18',
    labx16: 'Лаборатория X16',
    bunker: 'Бункер',
    stancia: 'ЧАЭС',
    portions: 'Общие инфопорции',
    portions_light: 'Освещение',
    portions_test: 'Тестовые отметки',
    known_objects: 'Известные объекты',
    level_tips: 'Подсказки',
    lchanger_ico: 'Переходы',
    stories: 'Истории',
    storyline_info_taskmanager: 'Сюжетные задания',
    storyline_info_radar: 'Сюжет · Радар',
  }
  const part = key.replace(/^(?:tasks?|info|encyclopedia)_/, '').replace(/^l\d{1,2}_?/, '')
  return (
    (Object.hasOwn(names, key) && names[key]) ||
    (Object.hasOwn(names, part) && names[part]) ||
    part.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
  )
}

// Only illustrations referenced by the loaded quests belong in this gallery.
function questIcons(tasks, sprites) {
  const icons = new Map()
  for (const records of tasks.values()) {
    for (const rec of records)
      for (const { icon, rect } of rec.steps?.length ? rec.steps : [rec]) {
        if (rect) {
          icons.set(icon.toLowerCase() + '/' + rect, [icon, { name: icon, rect }, rect])
          continue
        }
        const key = icon?.trim().toLowerCase()
        if (key && sprites.has(key) && !icons.has(key)) icons.set(key, [icon.trim(), sprites.get(key)])
      }
  }
  const add = (name) => {
    const k = name.toLowerCase()
    if (sprites.has(k) && !icons.has(k)) icons.set(k, [name, sprites.get(k)])
  }
  for (const records of tasks.values()) {
    for (const rec of records) if (rec.id) add('ui_iconsTotal_' + rec.id)
  }
  add('ui_iconsTotal_locations')
  return [...icons.values()]
}

function questTitle(key) {
  const text = key.replace(/[_-]+/g, ' ').trim()
  return text ? text[0].toUpperCase() + text.slice(1) : 'Новый квест'
}

function questStringKey(base, strings, words, owned) {
  if (owned && !Object.hasOwn(words, base)) return base
  let key = base,
    i = 1
  while (strings.has(key) || Object.hasOwn(words, key)) key = base + '_' + i++
  return key
}

// Patch only the article's localization references, leaving the mod's markup in place.
function patchArticle(doc, node, key, title, text) {
  check(/^[\w.-]+$/.test(key), 'Проверьте ID статьи и квеста.')
  const nl = doc.text.includes('\r\n') ? '\r\n' : '\n'
  if (!node) {
    const root = doc.roots.find(
      (n) => n.name === 'encyclopedia' || n.name === 'xml' || n.children.some((c) => c.name === 'article'),
    )
    check(!root?.single, 'В файле статей нет открытого раздела.')
    const at = root?.close ?? doc.text.length
    const xml = [
      '',
      '\t<article id="' + key + '" name="' + title + '" group="Tasks" article_type="task">',
      '\t\t<text>' + text + '</text>',
      '\t</article>',
      '',
    ].join(nl)
    return doc.text.slice(0, at) + xml + doc.text.slice(at)
  }
  let tag = node.tag,
    body = doc.text.slice(node.body, node.close)
  if (title) {
    const name = /\sname\s*=\s*(?:"[^"]*"|'[^']*')/
    tag = name.test(tag)
      ? tag.replace(name, ' name="' + title + '"')
      : tag.replace(/^<article/, '<article name="' + title + '"')
  }
  if (text) {
    const child = node.children.find((n) => n.name === 'text')
    if (child) {
      check(!child.children.length, 'В тексте статьи есть вложенная разметка.')
      const a = child.single ? child.start : child.body,
        b = child.single ? child.end : child.close
      body =
        doc.text.slice(node.body, a) +
        (child.single ? '<text>' + text + '</text>' : text) +
        doc.text.slice(b, node.close)
    } else body += '<text>' + text + '</text>'
  }
  return (
    doc.text.slice(0, node.start) + tag.replace(/\/>$/, '>') + body + '</article>' + doc.text.slice(node.end)
  )
}

function questStoryIds(text) {
  const result = new Map()
  let active = false
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) active = /^\s*\[(?:game_)?story_ids\]/i.test(line)
    const m = active && line.match(/^\s*(\d+)\s*=\s*["']?([\w.-]+)/)
    if (m && +m[1] < 65535) result.set(+m[1], m[2])
  }
  return result
}
function questTipTable(path, tables, fallback) {
  const suffix = path
    .split('/')
    .pop()
    .replace(/^(?:game_)?tasks?_?/, '')
  return (
    tables.find((p) => p.endsWith('/rus/string_table_mapspots_' + suffix)) ||
    tables.find((p) => p.endsWith('/rus/string_table_mapspots.xml')) ||
    (fallback?.includes('/rus/')
      ? fallback
      : tables.find((p) => p.endsWith('/string_table_mapspots_' + suffix)) || fallback)
  )
}

function questTargetTitle(t) {
  if (t.title) return t.title
  const number = t.key.match(/(\d+)$/)?.[1]
  if (t.kind === 2)
    return (/secret|stash/i.test(t.key) ? 'Тайник' : 'Ящик') + (number ? ' №' + Number(number) : '')
  if (t.kind === 1) {
    const names = {
      esc_bandits_factory: 'Фабрика бандитов',
      esc_mill: 'Мельница',
      esc_tutorial_secret_place: 'Тайное место',
      gar_dolg_blockpost: 'Блокпост «Долга»',
      gar_boars_nest: 'Логово кабанов',
      gar_bandit_post: 'Пост бандитов',
      gar_spot_swamp: 'Болото',
      gar_spot_angar: 'Ангар',
      gar_spot_tunnel: 'Тоннель',
      gar_spot_car_graveyard: 'Кладбище техники',
    }
    if (Object.hasOwn(names, t.key)) return names[t.key]
    return 'Рестриктор №' + t.sid
  }
  if (t.kind === 8) return 'Переход №' + t.sid
  return t.name || t.key
}
function targetBounds(targets) {
  const xs = targets.map((t) => t.pos[0]),
    zs = targets.map((t) => t.pos[2])
  return [Math.min(...xs) - 25, Math.min(...zs) - 25, Math.max(...xs) + 25, Math.max(...zs) + 25]
}
