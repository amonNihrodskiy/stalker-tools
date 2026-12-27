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
  const leave = () => !dirty() || compassPrompt('Отменить несохранённые изменения НПС?')
  const message = (e) => (status.textContent = e.message || String(e))
  const all = () => [...src.docs.values()].flatMap((d) => d.people)
  function name(values) {
    const key = values.name
    if (/^GENERATE_NAME_/i.test(key)) return 'Случайное имя · ' + generatorTitle(key)
    return src.cat.strings.get(key) || key || 'Без имени'
  }
  const group = (a) => communityLabels.get(a.community) ||
    ({arena_enemy:'Бойцы арены', actor_dolg:'Герой · Долг', actor_freedom:'Герой · Свобода'})[a.community] ||
    a.community?.replaceAll('_',' ') || 'Без группировки'
  function controls() {
    $('npcReset').disabled = !dirty()
    $('npcSave').disabled = !dirty() || !src?.ready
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
    if (!src && !dirty() && !panel.querySelector('.npcLayout').inert) configured()
  }
  $('npcTool').onclick = open
  for (const id of ['settings', 'work'])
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
      fileButton.textContent = 'Файлы персонажей'
      fileButton.disabled = true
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
    if (busy || !(await leave())) return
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
          next.ready = true
          controls()
          hint.remove()
          list()
          if (page === 0 || (!dirty() && !body.contains(document.activeElement) && !body.querySelector('.npcChat strong')))
            render()
        })
        .catch((e) => {
          if (next !== src) return
          next.ready = true
          controls()
          if (person && !dirty()) render()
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
  file.onchange = async () => {
    if (await leave()) switchFile()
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
    fileButton.disabled = false
    fileButton.replaceChildren()
    el(fileButton, 'strong', fileTitle(file.value))
    const q = $('npcSearch').value.toLowerCase().trim()
    for (const p of doc.people) {
      const title = name(p.values)
      if (![p.id, title, group(p.values), p.values.community].join(' ').toLowerCase().includes(q)) continue
      const b = btn(box, title, async () => {
        if (p !== person && (await leave())) select(p)
      })
      b.classList.toggle('on', p === person)
      b.replaceChildren()
      portrait(b, p.values)
      const info = el(b, 'span')
      el(info, 'strong', title)
      el(info, 'small', group(p.values) + ' · ' + p.id)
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
    if (!dirty() || busy || !src.ready || panel.querySelector('.npcLayout').inert) return
    try {
      busy = panel.inert = true
      if (copyId !== undefined && all().some((p) => p.id.toLowerCase() === copyId.toLowerCase()))
        throw Error('ID уже занят')
      const i = person.template
        ? doc.people.length
        : doc.people.indexOf(person) + Number(copyId !== undefined)
      const edits = {}
      for (const key of ['name', 'bio'])
        if (v[key] !== person.values[key]) edits[key] = v[key].trim()
      if (!v.name.trim() && person.values.name) throw Error('Укажите имя или выберите генератор')
      const result = await src.localize(file.value, copyId ?? person.id, edits, (keys) => {
        const values = { ...v, ...keys }
        return person.template
          ? NpcXml.create(doc, person, values, copyId)
          : NpcXml.build(doc, person, values, copyId)
      })
      await src.save(file.value, result)
      doc = result
      publishNpc(file.value, doc.people[i], src)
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
    ;[main, model, inventory, dialogs, contacts][page]()
  }
  function suggest(parent, label, options, value = '') {
    const wrap = caption(parent, label)
    const input = el(wrap, 'input')
    input.setAttribute('aria-label', label)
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
    input.disabled = lock(input.parentElement, key)
    input.oninput = () => change(key, input.value)
    return input
  }
  function drawSprite(parent, sprite, button) {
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
      if (button) button.disabled = false
    })
  }
  function portrait(parent, a) {
    const sprite = portraitSprite(src.cat, a.icon.toLowerCase())
    drawSprite(el(parent, 'div', 'Нет портрета', 'npcPortrait'), sprite)
  }
  function popup(title, small = false) {
    const d = el(panel, 'dialog', undefined, 'npcPicker' + (small ? ' compact' : ''))
    const bar = el(d, 'div', undefined, 'npBar')
    el(bar, 'strong', title)
    btn(bar, 'Закрыть ×', () => d.close())
    d.setAttribute('aria-label', title)
    d.onclose = () => d.remove()
    d.showModal()
    return d
  }
  const tips = {
    'ID персонажа': 'Уникальный код профиля для спавна и скриптов. Задаётся при создании или копировании. У готового НПС он закреплён, чтобы ссылки продолжали работать.',
    'Имя': 'Введите своё имя или нажмите «Случайное». Игра подберёт имя из выбранного набора при создании НПС. Звание в генераторе не меняет ранг и группировку.',
    'Класс': 'Связывает профиль с описанием персонажа в npc_profile.xml. Изменение класса может повлиять на подбор случайных НПС.',
    'Группировка': 'Определяет союзников и противников. Отношения между группировками задаются в game_relations.ltx.',
    'Ранг': 'Числовой показатель опыта. Чем он выше, тем опытнее сталкер. Пороги званий зависят от мода. Кнопки подставляют примерные значения, число можно исправить.',
    'Репутация': 'Как окружающие оценивают персонажа. Отрицательная — дурная слава, 0 — нейтральная, положительная — хорошая. Точные границы задаёт мод.',
    'Деньги · минимум': 'Нижняя граница начальной суммы в рублях. Для фиксированного кошелька задайте одинаковые минимум и максимум.',
    'Деньги · максимум': 'Верхняя граница суммы при создании персонажа. При разных границах у торговца может оказаться меньше денег.',
    'Бесконечные деньги': 'Деньги торговца не исчерпываются после сделки, но на одну покупку действует лимит кошелька. Если минимум и максимум равны 100 000 ₽, два экзоскелета по 75 000 ₽ вместе продать нельзя. По одному в двух сделках — можно.',
    'Биография': 'История персонажа в КПК. При записи в папку редактор добавит личный текст в русскую таблицу stable_bio_name.xml, если она доступна. Старые строки сохранятся.',
    'Портрет': 'Изображение в КПК и диалогах. Выберите лист DDS и одну из областей, описанных в XML интерфейса.',
    'Голос': 'Набор реплик для разных ситуаций. Прослушайте примеры и выберите папку целиком. Сюжетные диалоги настраиваются отдельно.',
    'Путь к модели в meshes': 'Внешность персонажа в мире. Выберите модель OGF относительно папки meshes.',
    'Предмет · ID секции': 'Предмет, с которым персонаж появится в игре. Список берётся из конфигурации предметов.',
    'Количество': 'Сколько экземпляров выбранного предмета добавить в инвентарь.',
    'Начальный диалог': 'Разговор, с которого НПС начинает общение с игроком.',
    'Добавить диалог': 'Добавляет доступную игроку тему разговора. Условия диалога могут скрывать её в игре.',
    'Поиск в контактах': 'Фильтрует список контактов. Не изменяет профиль.',
    'Снаряжение': 'Исходная запись выдачи предметов при спавне. Если не знакомы с синтаксисом, используйте карточки предметов.',
  }
  function help(parent, title) {
    const b = btn(parent, '?', (e) => {
      e.preventDefault()
      e.stopPropagation()
      el(popup(title, true), 'p', tips[title])
    })
    b.className = 'npHelp'
    b.type = 'button'
    b.title = tips[title]
    b.setAttribute('aria-label', 'Справка · ' + title)
  }
  function lock(parent, key) {
    if (!person.locked.has(key)) return false
    const nodes = person.children.filter(n => n.name === (['min','max','infinitive'].includes(key) ? 'money' : key))
    const reason = nodes.length > 1 && key !== 'actor_dialog' ? 'тег повторяется' :
      nodes.some(n => n.children.length) ? 'внутри есть другие теги' :
      nodes.some(n => doc.text.slice(n.body, n.close).includes('<')) ? 'внутри есть комментарий или блок XML' :
      'у тега особые атрибуты или формат записи'
    el(parent, 'small', 'Только чтение · ' + reason + '. Правьте <' + (nodes[0]?.name || key) + '> в исходном XML.', 'npLock')
    return true
  }
  function fileTitle(path) {
    const key = path.split('/').pop().replace(/^character_desc_?|\.xml$/g, '')
    return ({
      escape:'Кордон', garbage:'Свалка', agroprom:'Агропром', darkvalley:'Тёмная долина',
      bar:'Бар', yantar:'Янтарь', military:'Армейские склады', radar:'Радар',
      pripyat:'Припять', aes:'ЧАЭС', aes2:'ЧАЭС · второй уровень', sarcofag:'Саркофаг',
      kishka:'Кишка', dar:'Лаборатория X-18', ecolog:'Учёные', general:'Общие профили', simulation:'Симуляция', deadcity:'Мёртвый город',
    })[key] || communityLabels.get(key) || key || 'Персонажи'
  }
  function chooseFile() {
    if (!src) return
    const d = popup('Файлы персонажей')
    d.classList.add('npShort')
    const find = el(d, 'input')
    find.placeholder = 'Найти локацию или группу'
    const grid = el(d, 'div', undefined, 'npGrid files')
    function show() {
      grid.replaceChildren()
      const q = find.value.trim().toLowerCase()
      for (const [path, data] of src.docs) {
        if (!fileTitle(path).toLowerCase().includes(q) && !path.includes(q) && !data.people.some(p => (name(p.values) + ' ' + p.id).toLowerCase().includes(q))) continue
        const b = btn(grid, '', async () => {
          if (data !== doc && !(await leave())) return
          d.close()
          if (data !== doc) {
            file.value = path
            switchFile()
          }
        })
        b.classList.toggle('on', data === doc)
        el(b, 'strong', fileTitle(path))
      }
      if (!grid.children.length) el(grid, 'p', 'Совпадений нет')
    }
    find.oninput = show
    show()
    find.focus()
  }
  file.hidden = true
  const fileButton = btn(file.parentElement, 'Файлы персонажей', chooseFile)
  fileButton.id = 'npFile'
  fileButton.disabled = true
  file.after(fileButton)
  function portraits() {
    const d = popup('Сменить портрет')
    const standard = src.cat.standardPortraits ? totalPortraits.map(k => 'ui_npc_u_' + k) : []
    const ids = new Set([...all().map(p => p.values.icon.toLowerCase()), ...standard,
      ...[...src.cat.sprites.keys()].filter(k => /npc|portrait/i.test(k))])
    const sheets = new Map()
    for (const key of ids) {
      const sprite = key && portraitSprite(src.cat, key)
      if (!sprite) continue
      const path = modelKey(sprite.name).replace(/\.dds$/, '') + '.dds'
      if (!sheets.has(path)) sheets.set(path, [])
      sheets.get(path).push([key, sprite])
    }
    const tabs = el(d, 'div', undefined, 'npTabs')
    const grid = el(d, 'div', undefined, 'npGrid portraits')
    let sheet
    function show(path) {
      sheet = path
      for (const b of tabs.children) b.classList.toggle('on', b.dataset.path === path)
      grid.replaceChildren()
      for (const [key, sprite] of sheets.get(path) || []) {
        const b = btn(grid, '', () => {
          change('icon', key)
          d.close()
          render()
        })
        b.classList.toggle('on', key === v.icon.toLowerCase())
        b.disabled = true
        drawSprite(el(b, 'div', 'Нет DDS', 'npcPortrait'), sprite, b)
        b.setAttribute('aria-label', 'Портрет ' + grid.children.length)
      }
      if (!grid.children.length) el(grid, 'p', 'Не найдены портреты в XML интерфейса.')
      grid.querySelector('.on')?.scrollIntoView({block:'nearest'})
    }
    for (const [path, entries] of sheets) {
      const titles = {ui_npc_unique:'Сюжетные', ui_iconstotal:'Общие', ui_icons_npc:'Сталкеры', ui_npc_monster:'Мутанты'}
      const label = titles[path.split('/').pop().replace(/\.dds$/, '')] || 'Лист ' + (tabs.children.length + 1)
      const b = btn(tabs, label, () => show(path))
      b.dataset.path = path
      if (entries.some(([k]) => k === v.icon.toLowerCase())) sheet = path
    }
    show(sheet || sheets.keys().next().value)
  }
  async function voices() {
    const source = src
    if (source.scanVoice) {
      const loading = popup('Чтение реплик…', true)
      await (source.voiceReady ??= source.scanVoice())
      if (!loading.open || source !== src) return
      loading.close()
    }
    const d = popup('Голос персонажа')
    const norm = s => s.toLowerCase().replaceAll('/', '\\').replace(/\\*$/, '\\')
    const packs = new Map(src.voices)
    const clipsByPath = [...src.voices.values()].flat()
    for (const p of all()) {
      const path = p.values.snd_config
      if (path && !packs.has(norm(path))) {
        const prefix = 'sounds/' + norm(path).replaceAll('\\', '/')
        packs.set(norm(path), clipsByPath.filter(file => file.startsWith(prefix)))
      }
    }
    const split = el(d, 'div', undefined, 'npVoice')
    const left = el(split, 'div'), right = el(split, 'div')
    const find = el(left, 'input')
    find.type = 'search'
    find.placeholder = 'Голос или группировка'
    const list = el(left, 'div', undefined, 'npScroll')
    const title = el(right, 'strong')
    const audio = el(right, 'audio')
    audio.controls = true
    const filter = el(right, 'input')
    filter.placeholder = 'Поиск по ситуации или файлу'
    const clips = el(right, 'div', undefined, 'npScroll')
    let path, url, ticket = 0
    function stop() {
      ticket++
      audio.pause()
      audio.removeAttribute('src')
      if (url) URL.revokeObjectURL(url)
      url = null
    }
    d.addEventListener('close', stop)
    const situation = el(right, 'select')
    situation.setAttribute('aria-label', 'Ситуация')
    right.insertBefore(situation, filter)
    situation.onchange = tracks
    function tracks() {
      clips.replaceChildren()
      const files = packs.get(path) || []
      if (!files.length) return el(clips, 'p', 'Нет реплик для прослушивания. Подключите папку gamedata со sounds/characters_voice.')
      for (const file of files) {
        const short = file.slice(7 + path.length)
        if (situation.value && !short.startsWith(situation.value)) continue
        if (!short.includes(filter.value.toLowerCase().trim())) continue
        const b = btn(clips, '▶  ' + short, async () => {
          stop()
          const index = ticket
          clips.querySelector('.on')?.classList.remove('on')
          b.classList.add('on')
          try {
            const data = await src.read(file)
            if (index !== ticket || !d.open) return
            url = URL.createObjectURL(new Blob([data], {type:'audio/ogg'}))
            audio.src = url
            await audio.play()
          } catch {
            if (index === ticket) b.textContent = 'Не удалось воспроизвести · ' + short
          }
        })
      }
      if (!clips.children.length) el(clips, 'p', 'Нет совпадений')
    }
    const use = btn(right, 'Выбрать этот голос', () => {
      change('snd_config', path)
      d.close()
      render()
    })
    use.className = 'primary'
    function choose(key) {
      stop()
      path = key
      title.textContent = key || 'Голос не выбран'
      use.disabled = !key
      filter.value = ''
      situation.replaceChildren(new Option('Все ситуации', ''))
      const names = { fight:'Бой', combat:'Бой', attack:'Атака', death:'Гибель', die:'Гибель',
        wounded:'Ранение', injury:'Ранение', meet:'Встреча', greetings:'Приветствия',
        idle:'Отдых', talk:'Разговор', help:'Помощь', search:'Поиск', alarm:'Тревога', danger:'Опасность' }
      const folders = new Set((packs.get(key) || []).map(f => f.slice(7 + key.length)).filter(f => f.includes('/')).map(f => f.split('/')[0]))
      for (const folder of [...folders].sort()) situation.add(new Option(names[folder] || folder.replaceAll('_', ' '), folder + '/'))
      situation.hidden = !folders.size
      tracks()
      for (const b of list.children) b.classList.toggle('on', b.dataset.path === key)
    }
    function show() {
      list.replaceChildren()
      for (const [key, files] of [...packs].sort(([a], [b]) => a.localeCompare(b))) {
        const parts = key.split('\\').filter(Boolean)
        if (!parts.length) continue
        const label = (communityLabels.get(parts.at(-1)) || parts.at(-1)) + ' · ' + (parts[1] || '')
        if (!(label + key).toLowerCase().includes(find.value.toLowerCase().trim())) continue
        const b = btn(list, label, () => choose(key))
        b.dataset.path = key
        el(b, 'small', files.length ? 'Реплик · ' + files.length : 'Только профиль')
        b.classList.toggle('on', key === path)
      }
    }
    filter.oninput = tracks
    find.oninput = show
    show()
    choose(v.snd_config ? norm(v.snd_config) : packs.keys().next().value)
    list.querySelector('.on')?.scrollIntoView({block:'nearest'})
    if (v.snd_config) btn(left, 'Снять голос', () => { change('snd_config', ''); d.close(); render() })
  }
  function section(parent, title) {
    const card = el(parent, 'section', undefined, 'npCard')
    el(card, 'strong', title)
    return card
  }
  function caption(parent, title) {
    const wrap = el(parent, 'div', undefined, 'npField')
    const line = el(wrap, 'div', title, 'npCaption')
    help(line, title)
    return wrap
  }
  function generatorTitle(code) {
    const kind = code.replace(/^GENERATE_NAME_/i, '').toLowerCase()
    return ({
      private:'Рядовой', sergeant:'Сержант', lieutenant:'Лейтенант', captain:'Капитан',
      major:'Майор', colonel:'Полковник', commander:'Командир', officer:'Офицер',
      stalker:'Сталкер', bandit:'Бандит', military:'Военный', soldier:'Солдат',
      ecolog:'Учёный', killer:'Наёмник', scientist:'Учёный', monolith:'Монолитовец',
      dolg:'Долговец', freedom:'Свободовец',
    })[kind] || communityLabels.get(kind) || kind.replaceAll('_', ' ')
  }
  function randomName(select) {
    const d = popup('Случайное имя')
    d.classList.add('npShort')
    const grid = el(d, 'div', undefined, 'npGrid files')
    const codes = new Map()
    for (const code of ['GENERATE_NAME_stalker','GENERATE_NAME_private','GENERATE_NAME_sergeant',
      ...all().map(p => p.values.name), v.name]) {
      if (/^GENERATE_NAME_[\w.-]+$/i.test(code)) codes.set(code.toLowerCase(), code)
    }
    for (const code of codes.values()) {
      const b = btn(grid, '', () => { select(code); d.close() })
      b.classList.toggle('on', code === v.name)
      el(b, 'strong', generatorTitle(code))
    }
  }
  function localized(parent, key, title) {
    const wrap = caption(parent, title)
    const input = el(wrap, key === 'bio' ? 'textarea' : 'input')
    input.id = 'npc_' + key
    input.setAttribute('aria-label', title)
    const original = person.values[key]
    const auto = code => key === 'name' && /^GENERATE_NAME_/i.test(code)
    const base = auto(original) ? '' : src.cat.strings.get(original) ?? original
    input.placeholder = title
    input.value = v[key] === original ? base : v[key]
    input.disabled = lock(wrap, key) || !src.ready
    if (!src.ready) input.value = 'Загрузка перевода…'
    input.oninput = () => change(key, !auto(original) && input.value === base ? original : input.value)
    if (key !== 'name' || input.disabled) return
    const row = el(wrap, 'div', undefined, 'npName')
    row.append(input)
    let manual = auto(v.name) ? '' : input.value
    const pick = btn(row, '', () => randomName(code => {
      if (!auto(v.name)) manual = input.value
      change('name', code)
      refresh()
    }))
    const own = btn(row, 'Своё', () => {
      input.value = manual
      input.oninput()
      refresh()
      input.focus()
    })
    function refresh() {
      const random = auto(v.name)
      input.hidden = random
      own.hidden = !random
      pick.textContent = random ? '⚄  ' + generatorTitle(v.name) : '⚄  Случайное'
      pick.classList.toggle('on', random)
    }
    refresh()
  }
  function scale(parent, key, label, presets) {
    const input = field(parent, key, label)
    input.type = 'number'
    const row = el(input.parentElement, 'div', undefined, 'npTabs')
    for (const [text, n] of presets) {
      const b = btn(row, text, () => { input.value = n; input.oninput() })
      b.disabled = input.disabled
      b.title = text + ' · ' + n
      b.dataset.value = n
    }
    function mark() {
      for (const b of row.children) b.classList.toggle('on', b.dataset.value === input.value)
    }
    input.oninput = () => { change(key, input.value); mark() }
    mark()
  }
  function main() {
    const split = el(body, 'div', undefined, 'npcSplit npMain')
    const left = el(split, 'div')
    const right = el(split, 'div')
    const basic = section(left, 'Личные данные')
    const form = el(basic, 'div', undefined, 'npcForm')
    localized(form, 'name', 'Имя')
    const wrap = caption(form, 'Группировка')
    const faction = btn(wrap, group(v), () => {
      const d = popup('Группировка')
      d.classList.add('npShort')
      const grid = el(d, 'div', undefined, 'npGrid files')
      const counts = new Map()
      for (const p of all()) {
        const k = p.values.community
        if (k) counts.set(k, (counts.get(k) || 0) + 1)
      }
      if (v.community && !counts.has(v.community)) counts.set(v.community, 0)
      for (const [key, count] of [...counts].sort((a,b) => b[1] - a[1])) {
        const b = btn(grid, '', () => {
          change('community', key)
          faction.textContent = group(v)
          d.close()
        })
        b.classList.toggle('on', key === v.community)
        el(b, 'strong', group({community:key}))
      }
    })
    faction.setAttribute('aria-label', 'Группировка')
    faction.disabled = lock(wrap, 'community')
    const id = suggest(form, 'ID персонажа', null, copyId ?? person.id)
    id.id = 'npcId'
    id.readOnly = copyId === undefined
    id.oninput = () => { copyId = id.value; controls() }
    field(form, 'class', 'Класс', all().map(p => p.values.class))
    localized(basic, 'bio', 'Биография')
    const skills = section(left, 'Положение в Зоне')
    scale(skills, 'rank', 'Ранг', [['Новичок',0],['Опытный',300],['Ветеран',600],['Мастер',900]])
    scale(skills, 'reputation', 'Репутация', [['Плохая',-500],['Нейтральная',0],['Хорошая',500]])
    const card = section(right, 'Карточка персонажа')
    const face = caption(card, 'Портрет')
    portrait(face, v)
    btn(face, 'Сменить портрет', portraits).disabled = lock(face, 'icon')
    const voice = caption(card, 'Голос')
    el(voice, 'small', v.snd_config.replace(/^characters_voice[\\/]/i, '') || 'Не назначен')
    btn(voice, '♫  Выбрать и прослушать', voices).disabled = lock(voice, 'snd_config')
    const money = section(right, 'Торговля')
    const pair = el(money, 'div', undefined, 'npcForm')
    for (const [key, label] of [['min','Деньги · минимум'],['max','Деньги · максимум']]) {
      const input = field(pair, key, label)
      input.type = 'number'
      input.min = 0
    }
    const label = caption(money, 'Бесконечные деньги')
    const inf = document.createElement('input')
    label.firstChild.prepend(inf)
    inf.setAttribute('aria-label', 'Бесконечные деньги')
    inf.type = 'checkbox'
    inf.checked = v.infinitive === '1'
    inf.disabled = lock(label, 'infinitive')
    const note = el(label, 'small', 'Кошелёк пополняется после сделки. Лимит одной покупки сохраняется.')
    note.hidden = !inf.checked
    inf.onchange = () => {
      change('infinitive', inf.checked ? '1' : '0')
      note.hidden = !inf.checked
      for (const k of ['min', 'max']) if (!v[k]) {
        $('npc_' + k).value = '0'
        change(k, '0')
      }
    }
  }
  async function npcModelParts(source, path, images = source) {
    const data = await source.read('meshes/' + modelKey(path) + '.ogf')
    const parts = ogf(data).filter(p => !ghostPart(p))
    if (!parts.length) throw Error('Нет видимой геометрии')
    await Promise.all(parts.map(async p => {
      if (p.texture) p.image = await images.image(p.texture)
    }))
    return parts
  }
  async function chooseModel(visual) {
    const source = src
    const d = popup('Выбрать модель')
    d.classList.add('npModelPicker')
    const bar = el(d, 'div', undefined, 'npModelBar')
    const folder = el(bar, 'select')
    folder.setAttribute('aria-label', 'Папка моделей')
    const search = el(bar, 'input')
    search.type = 'search'
    search.placeholder = 'Найти модель или группировку'
    const grid = el(d, 'div', undefined, 'npGrid npMeshes')
    el(grid, 'p', 'Чтение папок моделей…')
    const footer = el(d, 'div', undefined, 'npModelBar')
    let selected = modelKey(visual.value)
    const info = el(footer, 'small', visual.value || 'Выберите модель')
    const apply = btn(footer, 'Применить', () => {
      if (!visual.isConnected || src !== source) return d.close()
      visual.value = selected.replaceAll('/', '\\')
      visual.oninput()
      visual.onchange()
      d.close()
    })
    apply.className = 'primary'
    apply.disabled = true
    if (source.scanModels) await (source.modelReady ??= source.scanModels())
    if (!d.open || src !== source) return
    const keys = [...new Set([...source.models, visual.value].filter(Boolean).map(path => modelKey(path)))]
      .sort((a,b) => a.localeCompare(b, 'ru', {numeric:true}))
    const groupOf = path => path.slice(0, path.lastIndexOf('/') + 1) || './'
    const groups = new Map()
    for (const path of keys) {
      const key = groupOf(path)
      if (!groups.has(key)) groups.set(key, modelCategory(path).replace(/^Папка · /, ''))
    }
    folder.add(new Option('Все папки · ' + keys.length, ''))
    for (const [key, title] of groups) {
      const short = key.replace(/^actors?\//, '').replace(/\/$/, '')
      folder.add(new Option(short && title !== short ? title + ' · ' + short : title, key))
    }
    const cache = source.modelIcons ??= new Map()
    // Keep only a small working set of DDS textures while browsing.
    const images = Object.create(source)
    images.images = new Map()
    const pending = new Set()
    let running = 0
    function pump() {
      while (d.open && source === src && running < 2 && pending.size) {
        const tile = pending.values().next().value
        pending.delete(tile)
        if (!tile.isConnected) continue
        observer.unobserve(tile)
        const path = tile.value
        running++
        const task = cache.has(path) ? Promise.resolve(cache.get(path))
          : npcModelParts(source, path, images).then(parts => {
              if (!d.open || source !== src) return
              const icon = modelThumbnail(parts)
              if (icon) cache.set(path, icon)
              return icon
            })
        task.then(icon => {
          if (!tile.isConnected) return
          if (icon) tile.firstChild.replaceChildren(icon)
          else tile.firstChild.textContent = 'Нет миниатюры'
        }).catch(() => {
          tile.firstChild.textContent = 'Нет предпросмотра'
        }).finally(() => {
          while (images.images.size > 12) images.images.delete(images.images.keys().next().value)
          running--
          pump()
        })
      }
    }
    const observer = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting && e.target.isConnected) pending.add(e.target)
        else pending.delete(e.target)
      }
      pump()
    }, {root:grid, rootMargin:'100px'})
    d.addEventListener('close', () => {
      observer.disconnect()
      pending.clear()
      images.images.clear()
    })
    function show() {
      observer.disconnect()
      pending.clear()
      grid.replaceChildren()
      const q = search.value.trim().toLowerCase()
      for (const path of keys) {
        const key = groupOf(path)
        if (folder.value && key !== folder.value) continue
        if (q && !(path + ' ' + groups.get(key)).toLowerCase().includes(q)) continue
        const tile = btn(grid, '', () => {
          const old = grid.querySelector('.on')
          old?.classList.remove('on')
          old?.setAttribute('aria-pressed','false')
          tile.classList.add('on')
          tile.setAttribute('aria-pressed','true')
          info.textContent = selected = path
          apply.disabled = false
        })
        tile.title = tile.value = path
        tile.classList.toggle('on', path === selected)
        tile.setAttribute('aria-pressed', String(path === selected))
        el(tile, 'span', '…', 'npMeshIcon')
        el(tile, 'strong', groups.get(key))
        el(tile, 'small', path.split('/').pop().replaceAll('_',' '))
        observer.observe(tile)
      }
      if (!grid.children.length) el(grid, 'p', 'Модели не найдены')
      grid.scrollTop = 0
      const active = grid.querySelector('.on')
      apply.disabled = !active || selected === modelKey(visual.value)
      if (!q) active?.scrollIntoView({block:'nearest'})
    }
    search.oninput = folder.onchange = show
    show()
    search.focus()
  }
  function model() {
    const bar = el(body, 'div', undefined, 'npModelBar')
    const visual = field(bar, 'visual', 'Путь к модели в meshes', src.models)
    const currentSource = src
    if (src.scanModels) (src.modelReady ??= src.scanModels()).then(() => {
      if (visual.isConnected && src === currentSource)
        visual.list.replaceChildren(...[...src.models].map(path => new Option(path, path)))
    })
    btn(bar, 'Выбрать модель', () => chooseModel(visual)).disabled = visual.disabled
    body.scrollTop = 0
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
        const parts = await npcModelParts(source, visual.value)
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
    else note.textContent = 'Выберите модель, чтобы увидеть её в 3D.'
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
    help(raw.querySelector('summary'), 'Снаряжение')
    lock(body, 'supplies')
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
    add.disabled = lock(body, 'actor_dialog')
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
