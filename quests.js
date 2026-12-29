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
    articles = new Map()
  const status = (text) => ($('qStatus').textContent = text)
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
  const block = (p, title) => {
    const box = lv(p, 'section', '', 'qBlock')
    lv(box, 'h3', title)
    return box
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
        : 'Просмотр · для записи подключите локальную папку gamedata в настройках',
    )
    controls()
  }
  function reset() {
    src = path = task = original = current = null
    for (const map of [files, infos, tasks, pending, articles]) map.clear()
    dialogs.clear()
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
  for (const key of ['settings', 'work', 'npcTool', 'mutTool', 'facTool', 'gearTool'])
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
        title: node.tag.match(/\sname\s*=\s*["']([^"']+)/)?.[1] || content('name') || key,
        text: content('text'),
        icon: content('texture') || content('icon'),
      })
    }
  }
  async function load() {
    busy = true
    controls()
    status('Чтение заданий и инфопорций…')
    try {
      check(gamedata.root, 'Подключите gamedata в настройках.')
      src = new NpcSource(gamedata.root)
      await src.index({ quests: true })
      const online = typeof src.root === 'string'
      const groups = { game_tasks: new Set(), info_portions: new Set() }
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
      if (online) {
        paths.clear()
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
          paths.add('config/text/eng/string_table_tasks_' + name + '.xml')
        }
        for (const p of [
          'gameplay/game_tasks_by_vendor',
          'gameplay/info_l01escape',
          'gameplay/info_l03agroprom',
          'ui/ui_iconstotal',
        ])
          paths.add('config/' + p + '.xml')
      }
      const texts = new Map(),
        included = new Map()
      const read = async (p) => {
        try {
          const bytes = await src.read(p),
            text = decodeConfig(bytes)
          if (p.includes('/text/')) {
            texts.set(p, text)
            return
          }
          if (p.includes('/ui/')) {
            if (text.includes('<file_name>')) {
              readXml(src.cat, p, text)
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
            !/<(?:game_tasks?|info_portion|game_information_portions|article|dialog)\b/.test(clean) &&
            !/^(?:game_)?tasks?[_.]/.test(basename(p))
          )
            return
          index(p, NpcXml.open(bytes))
        } catch (e) {
          if (!online) console.debug('Пропущен ресурс', p, e.message)
        }
      }
      await src.pool([...paths], read)
      for (const [group, set] of Object.entries(groups)) {
        for (const p of set) {
          if (online && !paths.has(p)) {
            paths.add(p)
            await read(p)
          }
          for (const link of included.get(p) || []) set.add(link)
        }
        if (group === 'info_portions' && [...set].some((p) => included.has(p))) {
          for (const p of set) registeredInfos.add(p)
          for (const [key, p] of infos) if (!set.has(p)) infos.delete(key)
        }
      }
      for (const p of [...texts.keys()].sort()) {
        readXml(src.cat, p, texts.get(p))
        if (/<string\b/.test(texts.get(p)) || /<string_table\b/.test(texts.get(p))) tables.push(p)
      }
      check(tasks.size, 'Не найдены задания. Проверьте подключённую папку игры.')
      const ordered = [...tasks.keys()].sort()
      openFile(ordered.find((p) => tasks.get(p).length) || ordered[0])
    } catch (e) {
      reset()
      $('questIntro').hidden = true
      status(e.message)
    } finally {
      busy = false
      controls()
    }
  }
  function picker(title, options, done, extra) {
    const d = logicPopup(title)
    d.classList.add('qPicker')
    const input = lv(d, 'input')
    input.placeholder = title.startsWith('Раздел') ? 'Найти раздел…' : 'Поиск по названию или ID'
    if (extra) extra(d)
    const items = lv(d, 'div', '', 'qTiles')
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
          if (!k.includes('/') && s && s !== k) lv(b, 'small', k)
          if (k === path) b.setAttribute('aria-pressed', 'true')
        }
        i += 60
        if (i < found.length) {
          const next = btn(items, 'Ещё ↓', () => {
            next.remove()
            more()
          })
        }
      }
      more()
      if (!found.length) lv(items, 'p', 'Нет совпадений')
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
    )
  function openFile(p) {
    path = p
    search.value = ''
    $('qFile').textContent = '▤  ' + sectionLabel(p) + ' · ' + tasks.get(p).length
    select(tasks.get(p)[0] || null)
  }
  function drawList() {
    list.replaceChildren()
    for (const rec of tasks.get(path)) {
      const title = tr(rec.title || rec.id)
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
      src.drawSprite(lv(b, 'span', '◎', 'questIcon'), src.cat.sprites.get(rec.icon?.toLowerCase()))
      const info = lv(b, 'div')
      lv(info, 'strong', title)
      lv(info, 'small', rec.id)
      const lines = lv(b, 'div', '', 'questSteps')
      for (const step of (rec.steps || []).slice(1)) lv(lines, 'div', tr(step.text))
    }
    if (!list.children.length) lv(list, 'p', 'Квестов не найдено')
  }
  search.oninput = drawList
  $('qNew').onclick = async () => {
    if (await discard()) select(null)
  }
  $('qReset').onclick = async () => {
    if (await discard()) select(original || tasks.get(path)[0] || null)
  }
  let labels, comments
  function select(rec) {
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
    original = rec
    pending.clear()
    changed = !rec
    labels = new Map()
    if (!steps().length) append(task, 'objective')
    current = steps()[0]
    drawList()
    render()
    controls()
    body.scrollTop = 0
    status(
      src.root.kind === 'directory'
        ? ''
        : 'Просмотр · для записи подключите локальную папку gamedata в настройках',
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
      lv(b, 'small', i ? 'Задача ' + i : 'Весь квест')
      lv(b, 'strong', labelOf(n, 'text') || (i ? 'Новая задача' : labelOf(task, 'title') || questTitle(id())))
    })
    btn(host, '＋ Задача', () => {
      current = append(task, 'objective')
      change()
      render()
    })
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
  function outcomes(parent, suffix, title) {
    const box = block(parent, title)
    box.classList.add(suffix)
    const side = suffix === 'complete' ? 'успеха' : 'провала'
    for (const [key, label, isInfo] of [
      ['infoportion_', 'Инфопорции', true],
      ['function_', 'Функции проверки', false],
      ['infoportion_set_', 'Выдать после ' + side, true],
      ['function_call_', 'Вызвать после ' + side, false],
    ]) {
      const tag = key + suffix
      const line = row(box)
      lv(line, 'span', label)
      const add = (value) => {
        append(current, tag, value)
        change()
        render()
      }
      btn(line, isInfo ? '＋ Выбрать' : '＋ Lua', () => (isInfo ? pickInfoId(add) : add('')))
      if (isInfo) btn(line, '＋ Создать', () => newInfo(add))
      for (const n of children(current, tag)) {
        const r = row(box)
        const input = lv(r, 'input')
        input.value = n.textContent.trim()
        input.placeholder = isInfo ? 'ID инфопорции' : 'escape_tasks.check_task'
        input.oninput = () => {
          n.textContent = input.value.trim()
          change()
        }
        if (isInfo)
          btn(r, '…', () =>
            pickInfoId((v) => {
              n.textContent = v
              change()
              render()
            }),
          ).title = 'Заменить инфопорцию'
        btn(r, '×', () => {
          n.remove()
          change()
          render()
        }).title = 'Убрать из списка'
      }
    }
  }
  async function pickQuestIcon() {
    const dialog = logicPopup('Значок задания')
    dialog.classList.add('qPicker')
    const gallery = lv(dialog, 'div', '', 'qTiles qGallery')
    const currentIcon = get(steps()[0], 'icon').toLowerCase()
    const options = questIcons(tasks, src.cat.sprites)
    await Promise.all(
      options.map(async ([id, sprite], i) => {
        const tile = btn(gallery, '', () => {
          dialog.close()
          if (id.toLowerCase() === currentIcon) return
          put(steps()[0], 'icon', id)
          change()
          render()
        })
        tile.setAttribute('aria-label', 'Иллюстрация ' + (i + 1))
        tile.setAttribute('aria-pressed', String(id.toLowerCase() === currentIcon))
        tile.disabled = true
        await src.drawSprite(tile, sprite, tile)
        if (tile.disabled) tile.remove()
      }),
    )
    if (!gallery.childElementCount)
      lv(dialog, 'p', 'Не удалось найти изображения заданий в игровых текстурах.')
    gallery.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  }
  function articlePreview(host, key) {
    host.replaceChildren()
    const data = articles.get(key)
    if (!key) {
      lv(host, 'small', 'Статья не выбрана')
      return
    }
    const sprite = src.cat.sprites.get(data?.icon.toLowerCase())
    if (sprite) src.drawSprite(lv(host, 'span', '', 'questIcon'), sprite)
    lv(host, 'strong', tr(data?.title || key))
    const text = tr(data?.text)
    lv(
      host,
      'p',
      text && !(text === data?.text && /^[\w.-]+$/.test(text))
        ? text.replace(/%c\[[^\]]*\]/g, '').replaceAll('\\n', '\n')
        : 'Текст статьи не найден в подключённых ресурсах.',
    )
  }
  function pickArticle(active, done) {
    const d = logicPopup('Статьи КПК')
    d.classList.add('qPicker')
    const search = lv(d, 'input')
    search.placeholder = 'Поиск по названию или содержанию'
    const split = lv(d, 'div', '', 'qArticles')
    const results = lv(split, 'div', '', 'qResults')
    const preview = lv(split, 'div', '', 'qPreview')
    const apply = btn(
      d,
      'Выбрать статью',
      () => {
        d.close()
        done(active)
      },
      'primary',
    )
    function draw() {
      results.replaceChildren()
      const q = search.value.trim().toLowerCase()
      const choices = [...articles].filter(([key, a]) =>
        [key, tr(a.title), tr(a.text)].join(' ').toLowerCase().includes(q),
      )
      if (!choices.some(([k]) => k === active)) active = choices[0]?.[0]
      apply.disabled = !active
      preview.replaceChildren()
      if (!active) {
        lv(results, 'p', articles.size ? 'Ничего не найдено' : 'Нет доступных статей')
        return
      }
      let selected
      for (const [key, a] of choices) {
        const b = btn(results, tr(a.title), () => {
          selected?.classList.remove('on')
          selected = b
          active = key
          b.classList.add('on')
          articlePreview(preview, key)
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
    draw()
    search.focus()
  }
  function priority(host) {
    const bar = lv(host, 'div', '', 'qPriority')
    lv(bar, 'strong', 'Приоритет')
    const values = [
      ['', 'Авто'],
      ['0', 'Высокий'],
      ['250', 'Обычный'],
      ['500', 'Низкий'],
    ]
    const controls = values.map(([value, label]) =>
      btn(bar, label, () => {
        input.value = value
        update()
      }),
    )
    const input = lv(bar, 'input')
    input.type = 'number'
    input.min = '-1'
    input.max = '4294967295'
    input.setAttribute('aria-label', 'Точный приоритет')
    input.placeholder = 'Авто'
    input.value = task.getAttribute('prio') || ''
    function sync() {
      controls.forEach((b, i) => b.setAttribute('aria-pressed', String(input.value === values[i][0])))
    }
    function update() {
      if (input.value) task.setAttribute('prio', input.value)
      else task.removeAttribute('prio')
      sync()
      change()
    }
    input.oninput = update
    sync()
    lv(
      host,
      'small',
      'Чем меньше число, тем выше приоритет. В режиме «Авто» игра использует значение по умолчанию.',
    )
  }
  function render() {
    const top = body.scrollTop
    body.replaceChildren()
    const summary = block(body, 'Задание в КПК')
    const head = lv(summary, 'div', '', 'qHead')
    const icon = btn(head, '◎', pickQuestIcon, 'questIcon')
    icon.title = 'Выбрать значок из игровых текстур'
    src.drawSprite(icon, src.cat.sprites.get(get(steps()[0], 'icon').toLowerCase()))
    const keyInput = field(
      head,
      'ID квеста',
      id(),
      original
        ? null
        : (v) => {
            task.setAttribute('id', v)
            title.placeholder = questTitle(v)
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
        nav(tabs)
      },
      questTitle(id()),
    )
    if (!original && !id()) keyInput.focus()
    priority(summary)
    const issue = row(summary)
    lv(issue, 'span', 'Выдача квеста')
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
      btn(line, 'Удалить задачу', async () => {
        if (!(await compassPrompt('Удалить задачу вместе с условиями?', 'Удалить'))) return
        labels.delete(current)
        current.remove()
        current = steps()[i - 1]
        change()
        render()
      })
    }
    if (!i) {
      const versions = grid(detail)
      for (const [key, title] of [
        ['version', 'Версия квеста'],
        ['objectives_version', 'Версия задач'],
      ])
        field(
          versions,
          title,
          task.getAttribute(key),
          (v) => (v ? task.setAttribute(key, v) : task.removeAttribute(key)),
          'По умолчанию',
        )
    }
    const article = get(current, 'article')
    if (!i || article) {
      const panel = block(body, 'Статья в КПК')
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
    const fields = lv(block(body, 'Отметка на карте'), 'div', '', 'qMap')
    for (const [key, name] of [
      ['object_story_id', 'Story ID объекта'],
      ['map_location_type', 'Тип метки'],
    ])
      field(fields, name, get(current, key), (v) => put(current, key, v))
    field(fields, 'Подсказка метки', first(current, 'map_location_type')?.getAttribute('hint'), (v) => {
      const mark = first(current, 'map_location_type') || append(current, 'map_location_type')
      if (v) mark.setAttribute('hint', v)
      else mark.removeAttribute('hint')
    })
    lv(
      body,
      'small',
      'Срабатывает полный набор инфопорций или все функции проверки. Провал проверяется первым. Функции Lua указывайте без скобок.',
    )
    const pair = grid(body)
    outcomes(pair, 'complete', '✓ Завершение')
    outcomes(pair, 'fail', '× Провал')
    body.scrollTop = top
  }
  function taskEdit(words) {
    check(/^[\w.-]+$/.test(id()), 'Укажите ID квеста латиницей без пробелов.')
    if (!original)
      check(![...tasks.values()].flat().some((t) => t.id === id()), 'Квест с таким ID уже существует.')
    const prio = Number(task.getAttribute('prio'))
    check(Number.isInteger(prio) && prio >= -1 && prio <= 4294967295, 'Проверьте приоритет квеста.')
    for (const key of ['version', 'objectives_version'])
      check(/^\d+$/.test(task.getAttribute(key) ?? '0'), 'Версия должна быть целым неотрицательным числом.')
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
      if (first(o, 'map_location_type') || first(o, 'object_story_id'))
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
  async function save() {
    busy = true
    controls()
    try {
      const words = {},
        updates = new Map()
      updates.set(path, taskEdit(words))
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
      let table
      if (Object.keys(words).length) {
        table =
          tables.find((p) => p.endsWith('/rus/string_table_' + basename(path))) ||
          tables.find((p) => p.includes('/rus/') && p.includes('task')) ||
          tables.find((p) => p.includes('/rus/')) ||
          tables[0]
        check(table, 'Для названий нужна таблица строк в config/text/rus или eng.')
        const doc = NpcXml.open(await src.read(table))
        const reserved = NpcXml.stringValues(doc)
        for (const key of Object.keys(words))
          check(
            src.cat.strings.has(key)
              ? reserved.get(key)?.replaceAll('\\n', '\n') === src.cat.strings.get(key)
              : !reserved.has(key),
            'Таблица строк изменилась. Откройте редактор заново.',
          )
        files.set(table, doc)
        updates.set(table, NpcXml.translations(doc, null, words).result.text)
      }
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
        handle = await child(handle, parts.at(-1))
        await verify(handle, before.bytes, 'На диске изменён файл ' + p)
        plans.push({ p, before, next, handle })
      }
      await commitQuests(plans)
      const saved = id()
      for (const { p, next } of plans) {
        if (p === table) {
          files.delete(p)
          readXml(src.cat, p, next.text)
        } else index(p, next)
      }
      if (project && catalog && directory === src.root) {
        logicInfoCache.delete(catalog)
        indexLogicXml(catalog, path, files.get(path).text)
        for (const [k, v] of Object.entries(words)) catalog.strings.set(k, v)
      }
      search.value = ''
      $('qFile').textContent = '▤  ' + sectionLabel(path) + ' · ' + tasks.get(path).length
      select(tasks.get(path).find((t) => t.id === saved))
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
      await writeChecked(plan.handle, plan.next.bytes)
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
        await writeChecked(plan.handle, plan.before.bytes)
      } catch {
        errors.push(plan.p)
      }
    }
    throw errors.length ? Error(e.message + ' · Проверьте файлы ' + errors.join(', ')) : e
  }
}

function sectionLabel(path) {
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
    for (const { icon } of records) {
      const key = icon?.trim().toLowerCase()
      if (key && sprites.has(key) && !icons.has(key)) icons.set(key, [icon.trim(), sprites.get(key)])
    }
  }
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
