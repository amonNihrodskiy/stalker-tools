async function npcModelParts(source, path, images = source) {
    const data = await source.read('meshes/' + modelKey(path) + '.ogf')
    const parts = ogf(data).filter(p => !ghostPart(p))
    if (!parts.length) throw Error('Нет видимой геометрии')
    await Promise.all(parts.map(async p => {
      if (p.texture) p.image = await images.image(p.texture)
    }))
    return parts
  }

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
    missingProfile = false,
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
  const pendingKeep = new Set()
  const customFile = () => doc?.text.includes('<!-- ' + EditorFiles.marker + ' -->')
  const profileHint = () => 'Для подключения профиля ' + person.id + ' нажмите «Сохранить».'
  const dirty = () =>
    !!person && (pendingKeep.size > 0 || copyId !== undefined || JSON.stringify(v) !== JSON.stringify(person.values))
  const leave = () => !dirty() || compassPrompt('Отменить несохранённые изменения НПС?')
  const message = (e) => (status.textContent = e.message || String(e))
  const all = () => [...src.docs.values()].flatMap((d) => d.people)
  function name(values) {
    const key = values.name
    if (/^GENERATE_NAME_/i.test(key)) return 'Случайное имя · ' + generatorTitle(key)
    return src.cat.strings.get(key) || key || 'Без имени'
  }
  const group = ({community:id})=>communityTitle(id,src?.groupNames?.get(id) || src?.cat.strings.get(id))
  window.addEventListener('gear-saved',({detail})=>{
    if (!src || src.root!==detail.root) return
    for (const id of detail.removed||[]) src.cat.sections.delete(id)
    readLtx(src.cat,detail.text)
    for (const [key,value] of Object.entries(detail.words)) src.cat.strings.set(key,value)
    if (detail.strings) src.russian.set(detail.xmlPath,{
      text:detail.strings.text,ids:new Set(NpcXml.stringValues(detail.strings).keys())
    })
    if (person && page===2) render()
  })
  window.addEventListener('factions-saved',event=>{
    if (!src || src.root!==event.detail.root) return
    src.latestFactions=event.detail
    src.syncFactions(event.detail)
    list()
    if (page===0 || page===4) render()
  })
  $('npcDelete').onclick = deleteNpc
  function controls() {
    const remove = $('npcDelete')
    remove.disabled = !person || copyId !== undefined || !src?.ready || src.root.kind !== 'directory'
    remove.title = copyId !== undefined ? 'Сначала сохраните НПС' :
      src && src.root.kind !== 'directory' ? 'Для удаления подключите папку игры' : 'Удалить НПС'
    $('npcReset').disabled = !dirty()
    $('npcSave').disabled = (!dirty() && !missingProfile) || !src?.ready
    $('npcNew').disabled = !doc || dirty()
    $('npcClone').disabled = !person || dirty()
  }
  function change(k, value) {
    v[k] = value
    status.textContent = ''
    controls()
  }
  for (const id of ['talkTool','questTool','gearTool','settings', 'work', 'mutTool', 'facTool'])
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
  const editor = {
    name: 'Редактор НПС',
    dirty,
    busy: () => busy,
    reset() {
      loading++
      generation++
      pendingKeep.clear()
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
  $('npcTool').onclick = editorLanding('npc', () => {
    if (!src && !dirty() && !panel.querySelector('.npcLayout').inert) configured()
  }, editor)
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
      await next.index({ includeAdditional: true })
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
      message('Загрузка ресурсов…')
      next
        .resources()
        .then(() => {
          if (next !== src) return
          if (next.latestFactions) next.syncFactions(next.latestFactions)
          next.ready = true
          controls()
          message(missingProfile && !dirty() ? profileHint() : '')
          list()
          if (page === 0 || page === 2 || page === 3 || page === 4 || (!dirty() && !body.contains(document.activeElement)))
            render()
        })
        .catch((e) => {
          if (next !== src) return
          if (next.latestFactions) next.syncFactions(next.latestFactions)
          next.ready = true
          controls()
          if (person && !dirty()) render()
          message(e)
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
    pendingKeep.clear()
    person = p
    missingProfile = false
    if (p && src.root.kind === 'directory' && customFile()) {
      src.profileWrite(p.id).then(link => {
        if (person !== p || copyId !== undefined || !link) return
        missingProfile = true
        controls()
        if (!dirty()) message(profileHint())
      }).catch(e => {
        if (person === p && copyId === undefined) message(e)
      })
    }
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
  function refreshCounts() {
    file.selectedOptions[0].textContent = file.value.split('/').at(-1) + ' · ' + doc.people.length
    $('npcSource').textContent=$('npcSource').textContent.replace(/\d+ НПС/,all().length+' НПС')
  }
  async function deleteNpc() {
    if (busy || !src.ready || copyId!==undefined || src.root.kind!=='directory') return
    const id=person.id
    if (!await compassPrompt('Удалить НПС «'+name(person.values)+'» ('+id+') из '+file.value.split('/').at(-1)+'? Несохранённые правки будут потеряны. Ссылки в спавне и квестах останутся.','Удалить НПС')) return
    try {
      busy=panel.inert=true
      const index=doc.people.indexOf(person)
      const result=NpcXml.remove(doc,person)
      await src.save(file.value,result)
      doc=result
      refreshCounts()
      $('npcSearch').value=''
      select(doc.people[index] || doc.people.at(-1))
      unpublishNpc(id,src)
      message('Удалён НПС · '+id)
    } catch(e) { message(e) }
    finally { busy=panel.inert=false }
  }
  $('npcSave').onclick = async () => {
    if ((!dirty() && !missingProfile) || busy || !src.ready || panel.querySelector('.npcLayout').inert) return
    try {
      busy = panel.inert = true
      if (!dirty() && missingProfile) {
        const link = await src.profileWrite(person.id)
        if (link) {
          await allow(src.root, 'readwrite')
          await LevelImport.commit(src.root, {
            before: new Map([[link.path, link.before]]), writes: new Map([[link.path, link.after]]),
          }, () => {})
        }
        missingProfile = false
        controls()
        return message('Профиль подключён · ' + person.id)
      }
      if (copyId !== undefined && all().some((p) => p.id.toLowerCase() === copyId.toLowerCase()))
        throw Error('ID уже занят')
      const i = person.template
        ? doc.people.length
        : doc.people.indexOf(person) + Number(copyId !== undefined)
      const edits = {}
      for (const key of ['name', 'bio'])
        if (v[key] !== person.values[key]) edits[key] = v[key].trim()
        else if (copyId !== undefined && v[key] && !/^GENERATE_NAME_/i.test(v[key]) && src.cat.strings.has(v[key]))
          edits[key] = src.cat.strings.get(v[key])
      if (!v.name.trim() && person.values.name) throw Error('Укажите имя или выберите генератор')
      const result = await src.localize(file.value, copyId ?? person.id, edits, (keys) => {
        const values = { ...v, ...keys }
        return person.template
          ? NpcXml.create(doc, person, values, copyId, src.paths.has('config/gameplay/character_criticals_4.xml'))
          : NpcXml.build(doc, person, values, copyId)
      })
      const extra = pendingKeep.size ? ' + ' + src.death.path : ''
      await src.save(file.value, result, pendingKeep, copyId ?? (customFile() ? person.id : null))
      doc = result
      publishNpc(file.value, doc.people[i], src)
      refreshCounts()
      $('npcSearch').value = ''
      select(doc.people[i])
      message(
        src.root.kind === 'directory' ? 'Сохранено' : 'Подготовлен для скачивания ' + file.value + extra,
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
  function portrait(parent, a) {
    const sprite = portraitSprite(src.cat, a.icon.toLowerCase())
    src.drawSprite(el(parent, 'div', 'Нет портрета', 'npcPortrait'), sprite)
  }
  function popup(title, small = false, owner = panel) {
    const d = el(owner, 'dialog', undefined, 'npcPicker' + (small ? ' compact' : ''))
    const bar = el(d, 'div', undefined, 'npBar')
    el(bar, 'strong', title)
    btn(bar, 'Закрыть ×', () => d.close())
    d.setAttribute('aria-label', title)
    d.onclose = () => d.remove()
    d.showModal()
    return d
  }
  const tips = {
    'Тип диалога': 'Старт · <start_dialog> — разговор начинает НПС, когда игрок обращается к нему. В профиль можно добавить несколько стартовых диалогов.\n\nАктор · <actor_dialog> — разговор начинает игрок, выбирая реплику. Можно подключить несколько таких диалогов.\n\nВ игре доступность реплик зависит от условий и скриптов. Здесь они не выполняются.',

    'ID персонажа': 'Уникальный код профиля для спавна и скриптов. Задаётся при создании или копировании. У готового НПС он закреплён, чтобы ссылки продолжали работать.',
    'Имя': 'Введите своё имя или нажмите «Случайное». Игра подберёт имя из выбранного набора при создании НПС. Звание в генераторе не меняет ранг и группировку.',
    'Класс': 'Класс используется для подбора случайных НПС. Для спавна конкретного персонажа по ID создаётся отдельный профиль.',
    'Группировка': 'Определяет союзников и противников. Отношения между группировками задаются в game_relations.ltx.',
    'Ранг': 'Числовой показатель опыта. Чем он выше, тем опытнее сталкер. Пороги званий зависят от мода. Кнопки подставляют примерные значения, число можно исправить.',
    'Репутация': 'Как окружающие оценивают персонажа. Отрицательная — дурная слава, 0 — нейтральная, положительная — хорошая. Точные границы задаёт мод.',
    'Деньги · минимум': 'Нижняя граница начальной суммы в рублях. Для фиксированного кошелька задайте одинаковые минимум и максимум.',
    'Деньги · максимум': 'Верхняя граница суммы при создании персонажа. При разных границах у торговца может оказаться меньше денег.',
    'Бесконечные деньги': 'Деньги торговца не исчерпываются после сделки, но на одну покупку действует лимит кошелька. Если минимум и максимум равны 100 000 ₽, два экзоскелета по 75 000 ₽ вместе продать нельзя. По одному в двух сделках — можно.',
    'Биография': 'История персонажа в КПК. В русской таблице биографий используется ID персонажа с окончанием _bio.',
    'Портрет': 'Изображение в КПК и диалогах. Выберите лист DDS и одну из областей, описанных в XML интерфейса.',
    'Голос': 'Набор реплик для разных ситуаций. Прослушайте примеры и выберите папку целиком. Сюжетные диалоги настраиваются отдельно.',
    'Модель': 'Выберите внешность персонажа в галерее и нажмите «Применить». Портрет в КПК меняется отдельно на вкладке «Основное».',
    'Поиск в контактах': 'Фильтрует список контактов. Не изменяет профиль.',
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
    const reason = nodes.length > 1 && !['start_dialog','actor_dialog'].includes(key) ? 'тег повторяется' :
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
    async function createFile() {
      if (!(await leave())) return
      EditorFiles.ask(src, 'npc', ({ path, bytes }) => {
        src.docs.set(path, NpcXml.open(bytes))
        file.add(new Option(path.split('/').pop() + ' · 0', path))
        file.value = path
        d.close()
        switchFile()
        $('npcNew').click()
      })
    }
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
      EditorFiles.tile(grid, createFile)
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
        src.drawSprite(el(b, 'div', 'Нет DDS', 'npcPortrait'), sprite, b)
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
      operation('Чтение реплик…', null, source)
      try {
        await (source.voiceReady ??= source.scanVoice())
      } finally { operation('', undefined, source) }
      if (source !== src) return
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
      if (!files.length) return el(clips, 'p', 'Нет реплик для прослушивания. Подключите папку игры с gamedata/sounds/characters_voice.')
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
      const registry=settingsFor(src.cat,'game_relations').communities
      const keys=registry?registry.split(',').filter((_,i)=>i%2===0).map(k=>k.trim().toLowerCase()):
        all().map(p=>p.values.community)
      for (const key of new Set(keys.filter(Boolean))) {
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
    const classField = caption(form, 'Класс')
    const classButton = btn(classField, v.class || 'Выбрать класс', () => {
      const d = popup('Класс персонажа')
      d.classList.add('npShort')
      const find = el(d, 'input')
      find.placeholder = 'Поиск по классу, имени или ID НПС'
      el(d, 'small', 'Чтобы добавить свой класс, введите его название латиницей.')
      const grid = el(d, 'div', undefined, 'npGrid files')
      const classes = new Map()
      for (const npc of all()) {
        const key = npc.values.class?.trim()
        if (!key) continue
        if (!classes.has(key)) classes.set(key, [])
        classes.get(key).push({ title: name(npc.values), id: npc.id })
      }
      if (v.class && !classes.has(v.class)) classes.set(v.class, [])
      const keys = [...classes.keys()].sort((a, b) =>
        Number(b === v.class) - Number(a === v.class) ||
        classes.get(b).length - classes.get(a).length || a.localeCompare(b, 'ru'))
      function choose(key) {
        change('class', key)
        classButton.textContent = key
        d.close()
      }
      function draw() {
        grid.replaceChildren()
        const input = find.value.trim(), q = input.toLowerCase()
        for (const key of keys) {
          const people = classes.get(key)
          const match = q && people.find(n => (n.title + ' ' + n.id).toLowerCase().includes(q))
          if (!key.toLowerCase().includes(q) && !match) continue
          const b = btn(grid, '', () => choose(key))
          b.classList.toggle('on', key === v.class)
          b.setAttribute('aria-pressed', String(key === v.class))
          el(b, 'strong', key).style.overflowWrap = 'anywhere'
          const example = match || people[0]
          if (example) el(b, 'small', example.title + (people.length > 1 ? ' и ещё ' + (people.length - 1) : '')).style.display = 'block'
        }
        if (/^[\w.-]+$/.test(input) && !keys.some(k => k.toLowerCase() === q))
          btn(grid, '＋ Свой класс · ' + input, () => choose(input))
        if (!grid.children.length) el(grid, 'p', 'Совпадений нет')
        grid.scrollTop = 0
      }
      find.oninput = draw
      draw()
      find.focus()
    })
    classButton.id = 'npc_class'
    classButton.setAttribute('aria-haspopup', 'dialog')
    classButton.disabled = lock(classField, 'class')
    localized(basic, 'bio', 'Биография')
    const skills = section(left, 'Положение в Зоне')
    scale(skills, 'rank', 'Ранг', [['Новичок',0],['Опытный',300],['Ветеран',600],['Мастер',900]])
    scale(skills, 'reputation', 'Репутация', [['Плохая',-500],['Нейтральная',0],['Хорошая',500]])
    const card = section(right, 'Карточка персонажа')
    const face = caption(card, 'Портрет')
    portrait(face, v)
    btn(face, 'Сменить портрет', portraits).disabled = lock(face, 'icon')
    const voice = section(right, 'Голос')
    voice.classList.add('npVoiceCard')
    help(voice.firstChild, 'Голос')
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
  async function chooseModel(barOwner, current, onSelect) {
    const source = src
    return openModelPicker({owner:panel,source,current,onSelect,
      valid:()=>barOwner.isConnected && src===source,
      models:async()=>{
        if (source.scanModels) await (source.modelReady ??= source.scanModels())
        return source.models
      }})
  }
  window.openModelPicker = async function openModelPicker({owner,source,current,onSelect,valid,models,items=false}) {
    const d = popup('Выбрать модель',false,owner)
    d.classList.add('npModelPicker')
    const bar = el(d, 'div', undefined, 'npModelBar')
    const folder = el(bar, 'select')
    folder.setAttribute('aria-label', 'Папка моделей')
    const search = el(bar, 'input')
    search.type = 'search'
    search.placeholder = items ? 'Найти модель или папку' : 'Найти модель или группировку'
    const grid = el(d, 'div', undefined, 'npGrid npMeshes')
    el(grid, 'p', 'Чтение папок моделей…')
    const footer = el(d, 'div', undefined, 'npModelBar')
    let selected = modelKey(current)
    const info = el(footer, 'small', current ? 'Выберите другую модель' : 'Выберите модель')
    const apply = btn(footer, 'Применить', () => {
      if (!valid()) return d.close()
      onSelect(selected.replaceAll('/', '\\'))
      d.close()
    })
    apply.className = 'primary'
    apply.disabled = true
    const paths = await models(d)
    if (!d.open || !valid()) return
    const keys = [...new Set([...paths, items ? null : current].filter(Boolean).map(path => modelKey(path)))]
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
    function updateApply() {
      const tile = grid.querySelector('.on')
      apply.disabled = !tile || selected === modelKey(current) || (items && !cache.has(selected))
    }
    function pump() {
      while (d.open && valid() && running < 2 && pending.size) {
        const tile = pending.values().next().value
        pending.delete(tile)
        if (!tile.isConnected) continue
        observer.unobserve(tile)
        const path = tile.value
        running++
        const task = cache.has(path) ? Promise.resolve(cache.get(path))
          : npcModelParts(source, path, images).then(parts => {
              if (!d.open || !valid()) return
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
          if (tile.value === selected) updateApply()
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
        if (q && !(path + ' ' + path.replaceAll('_',' ') + ' ' + groups.get(key)).toLowerCase().includes(q)) continue
        const tile = btn(grid, '', () => {
          const old = grid.querySelector('.on')
          old?.classList.remove('on')
          old?.setAttribute('aria-pressed','false')
          tile.classList.add('on')
          tile.setAttribute('aria-pressed','true')
          selected = path
          info.textContent = 'Модель выбрана'
          updateApply()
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
      updateApply()
      if (!q) active?.scrollIntoView({block:'nearest'})
    }
    search.oninput = folder.onchange = show
    show()
    search.focus()
  }
  function model() {
    const bar = el(body, 'div', undefined, 'npModelBar')
    const label = caption(bar, 'Модель')
    btn(bar, 'Выбрать модель', () => chooseModel(bar, v.visual, path => {
      change('visual', path)
      preview()
    })).disabled = lock(label, 'visual')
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
        const parts = await npcModelParts(source, v.visual)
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
    if (v.visual) preview()
    else note.textContent = 'Выберите модель, чтобы увидеть её в 3D.'
  }
  function inventory() {
    if (!src.ready) return void el(body, 'p', 'Чтение предметов…')
    const source = src, cat = src.cat, api = NpcSupplies
    const locked = person.locked.has('supplies')
    const pack = el(body, 'div', undefined, 'npPack')
    const top = el(pack, 'div', undefined, 'npPackTop')
    el(top, 'strong', 'Рюкзак НПС')
    const give = btn(top, '＋ Выдать', picker)
    give.className = 'primary'
    give.disabled = locked
    lock(pack, 'supplies')
    const scroll = el(pack, 'div', undefined, 'npPackScroll')
    const area = el(scroll, 'div', undefined, 'npPackArea')
    const grid = el(area, 'div', undefined, 'npcBag')
    const sets = el(pack, 'div', undefined, 'npSets')
    const foot = el(pack, 'div', undefined, 'npPackFoot')
    const summary = el(foot, 'small')
    const bundles = source.supplyFiles ??= source.bundles()
    if (!source.itemFiles) source.itemFiles = source.extraItems().catch(e => {
      if (source === src) message(e)
    })
    const names = {character_food:'Еда и напитки', character_drugs:'Медицина', character_items:'Личные вещи'}
    const setTitle = path => {
      const file = path.split('/').pop().replace(/\.xml$/i,'')
      return names[file] || file.replaceAll('_',' ')
    }
    function item(id) {
      const cfg = settingsFor(cat,id)
      const title = cat.strings.get(cfg.inv_name) || fallbackNames[id] || cfg.inv_name || id
      const w = Math.max(1, parseInt(cfg.inv_grid_width) || 1)
      const h = Math.max(1, parseInt(cfg.inv_grid_height) || 1)
      const quest = /^(true|1|yes|on)$/i.test(cfg.quest_item)
      const category = quest ? 'Квестовые' : inventoryCategories.find(([,re]) => re.test(id))[0]
      return {id,cfg,title,w,h,category,quest}
    }
    function picture(parent, it) {
      const {cfg,w,h,title} = it
      const icon = el(parent,'span',title,'npObjectIcon')
      if (cfg.inv_grid_x !== undefined && cfg.inv_grid_y !== undefined)
        src.drawSprite(icon, {name:cfg.icons_texture || 'ui/ui_icon_equipment',
          rect:[Number(cfg.inv_grid_x)*50,Number(cfg.inv_grid_y)*50,w*50,h*50]})
    }
    function update(id, amount, include = false) {
      if (locked) return false
      try {
        const text = api.edit(v.supplies, id, amount, include)
        if (!include && !api.parse(text).items.has(id)) pendingKeep.delete(id)
        change('supplies', text)
        refresh()
        return true
      } catch (e) { message(e); return false }
    }
    function keepSwitch(parent, id) {
      const label = el(parent,'label',undefined,'npKeep')
      const input = el(label,'input')
      input.type = 'checkbox'
      const saved = source.death?.enabled.has(id)
      input.checked = saved || pendingKeep.has(id)
      input.disabled = locked || saved || !source.death
      el(label,'strong','Оставлять в трупе')
      el(label,'small', !source.death ? 'В gamedata не найден death_generic.ltx с секцией [keep_items].'
        : saved ? 'Уже включено в настройках добычи для всех НПС.'
        : 'После сохранения этот предмет останется в рюкзаке после смерти у всех НПС, у которых он есть.')
      return input
    }
    function dropMenu(event, it, n) {
      event.preventDefault()
      if (locked) return
      const d = el(panel,'dialog',undefined,'npDrop')
      d.setAttribute('aria-label',it.title)
      const drop = amount => { d.close(); update(it.id,amount) }
      btn(d,'Выбросить',()=>drop(-1))
      btn(d,'Выбросить всё · ' + n,()=>drop(0))
      d.onclose = () => d.remove()
      d.onpointerdown = e => { if (e.target === d) d.close() }
      d.oncontextmenu = e => { e.preventDefault(); d.close() }
      d.showModal()
      d.style.left = Math.max(4,Math.min(event.clientX,innerWidth-d.offsetWidth-6)) + 'px'
      d.style.top = Math.max(4,Math.min(event.clientY,innerHeight-d.offsetHeight-6)) + 'px'
    }
    function describe(it, rows, adding = false) {
      const {id,cfg,title} = it
      const d = popup(title, true)
      d.classList.add('npDescription')
      const view = el(d,'div',undefined,'npItemDetails')
      picture(view,it)
      const values = []
      if (cfg.inv_weight) values.push(cfg.inv_weight + ' кг')
      if (cfg.cost) values.push(Number(cfg.cost).toLocaleString('ru') + ' ₽')
      if (!adding) values.push('В рюкзаке ×' + api.count(rows))
      el(view,'strong',values.join('   ·   '))
      const ammo = settingsFor(cat,(cfg.ammo_class || '').split(',')[0].trim().toLowerCase())
      const stats = api.stats(cfg, ammo)
      if (stats.length) {
        const gauges = el(view,'div',undefined,'npGauges')
        for (const stat of stats) {
          const row = el(gauges,'div')
          row.title = stat.tip
          el(row,'span',stat.title)
          el(row,'b',stat.value)
          const bar = el(row,'progress')
          bar.max = 100
          bar.value = stat.value
          bar.setAttribute('aria-label',stat.title)
        }
      }
      const description = cat.strings.get(cfg.description) || (/[а-яё]/i.test(cfg.description) ? cfg.description : '')
      if (description) el(view,'p',description)
      for (const row of rows)
        if (row.prob < 1) el(view,'small','Шанс появления ×' + row.n + ' · ' + Math.round(row.prob*100) + '%')
      const check = it.quest ? keepSwitch(view,id) : null
      if (adding) {
        const controls = el(d,'div',undefined,'npGive')
        controls.setAttribute('aria-label','Количество и выдача')
        const count = el(controls,'input')
        count.type = 'number'
        count.min = 1
        count.max = 9999
        count.value = 1
        count.setAttribute('aria-label','Количество')
        const minus = btn(controls,'−',()=>count.stepDown())
        controls.prepend(minus)
        btn(controls,'+',()=>count.stepUp())
        const ok = btn(controls,'Выдать',()=>{
          if (!count.value || !count.reportValidity()) return
          if (!update(id,Number(count.value))) return
          if (check?.checked && !check.disabled) pendingKeep.add(id)
          controlsChanged()
          d.close('added')
        })
        ok.className = 'primary'
        count.required = true
        count.onkeydown = e => { if (e.key === 'Enter') ok.click() }
      } else {
        if (check) check.onchange = () => {
          if (check.checked) pendingKeep.add(id)
          else pendingKeep.delete(id)
          controlsChanged()
        }
        if (!locked) btn(d,'Убрать все копии',()=>{d.close();update(id,0)}).className = 'danger'
      }
      function controlsChanged() {
        controls()
        refresh()
      }
      return d
    }
    function setDetails(path, items, attached) {
      const d = popup(setTitle(path), true)
      d.classList.add('npDescription')
      el(d,'small',path)
      const list = el(d,'div',undefined,'npItemDetails')
      if (!items) el(list,'p','Файл не найден или содержит нестандартные правила.')
      else for (const [id, rows] of items) {
        const it = item(id)
        for (const row of rows) {
          const line = el(list,'div',undefined,'npBundleLine')
          picture(line,it)
          el(line,'span',it.title + (row.n > 1 ? ' ×' + row.n : ''))
          el(line,'strong',Math.round(row.prob*100) + '%')
        }
      }
      if (!locked) btn(d,attached ? 'Убрать набор' : 'Добавить набор',()=>{
        if (update(path,attached ? 0 : 1,true)) d.close('added')
      }).className = attached ? 'danger' : 'primary'
      return d
    }
    async function picker() {
      const d = popup('Выдать в рюкзак')
      const loading = el(d,'p','Собираю список предметов…')
      await source.itemFiles
      if (!d.open || src !== source) return
      loading.remove()
      d.classList.add('npSupplyPicker')
      const bar = el(d,'div',undefined,'npTabs')
      const search = el(d,'input')
      search.type = 'search'
      search.placeholder = 'Название или секция предмета'
      const tabs = el(d,'div',undefined,'npTabs')
      const list = el(d,'div',undefined,'npGrid npGoods')
      const options = [...cat.sections.keys()].filter(id => /^[\w.-]+$/.test(id) && !/^(?:mp_)?wpn_fake_/i.test(id))
        .map(item).filter(({cfg,id}) => (cfg.inv_grid_x !== undefined || cfg.inv_name) &&
          !/_(base|hud|immunities|bones|protection|animations?|sounds|params|particles)(_|$)/.test(id))
        .sort((a,b)=>a.title.localeCompare(b.title,'ru'))
      let category = 'Все', mode = false, files
      const goods = btn(bar,'Предметы',()=>switchMode(false))
      const include = btn(bar,'Наборы из файлов',()=>switchMode(true))
      for (const name of ['Все',...new Set(options.map(o=>o.category))])
        btn(tabs,name,()=>{category=name;show()})
      function switchMode(next) {
        mode = next
        search.value = ''
        search.placeholder = next ? 'Название набора или файл' : 'Название или секция предмета'
        show()
      }
      function follow(child) {
        child.addEventListener('close',()=>{if (child.returnValue === 'added') d.close()})
      }
      function show() {
        list.replaceChildren()
        list.scrollTop = 0
        const q = search.value.toLowerCase().trim()
        goods.classList.toggle('on',!mode)
        include.classList.toggle('on',mode)
        tabs.hidden = mode
        for (const b of tabs.children) b.classList.toggle('on',b.textContent === category)
        if (mode) {
          if (!files) return void el(list,'p','Чтение наборов…')
          const active = api.parse(v.supplies).includes
          for (const [path,items] of files) {
            if (!(path + ' ' + setTitle(path)).toLowerCase().includes(q)) continue
            const b = btn(list,'',()=>follow(setDetails(path,items,active.has(path))))
            const icons = el(b,'span',undefined,'npBundleIcons')
            for (const id of [...items.keys()].slice(0,3)) picture(icons,item(id))
            el(b,'strong',setTitle(path))
            el(b,'small',active.has(path) ? 'Уже добавлен' : path)
          }
        } else for (const it of options) {
          if (category !== 'Все' && it.category !== category) continue
          if (!(it.id + ' ' + it.title).toLowerCase().includes(q)) continue
          const b = btn(list,'',()=>follow(describe(it,[],true)))
          picture(b,it)
          const name = el(b,'span')
          el(name,'strong',it.title)
          el(name,'small',it.id)
        }
        if (!list.children.length) el(list,'p',mode ? 'Подходящих наборов в config/gameplay нет' : 'Совпадений нет')
      }
      bundles.then(data=>{files=data;if(d.open && mode)show()})
      search.oninput = show
      show()
      search.focus()
    }
    function refresh() {
      const {items, includes} = api.parse(v.supplies)
      grid.replaceChildren()
      sets.replaceChildren()
      let total = 0
      for (const [id,rows] of items) {
        const it = item(id), n = api.count(rows)
        total += n
        const tile = btn(grid,'',()=>describe(it,rows))
        tile.title = it.title + (n > 1 ? ' ×' + n : '')
        tile.setAttribute('aria-label',tile.title)
        tile.style.gridColumn = 'span ' + Math.min(7,it.w)
        tile.style.gridRow = 'span ' + Math.min(8,it.h)
        tile.oncontextmenu = e => dropMenu(e,it,n)
        picture(tile,it)
        if (n > 1) el(tile,'b','×' + n)
        if (it.quest && (pendingKeep.has(id) || source.death?.enabled.has(id))) el(tile,'i','◆').title = 'Остаётся после смерти'
      }
      for (const path of includes.keys())
        btn(sets,setTitle(path),async()=>setDetails(path,(await bundles).get(path),true))
      sets.hidden = !includes.size
      summary.textContent = total ? 'Предметов · ' + total + '   /   ЛКМ — описание   /   ПКМ — выбросить' : 'Выдайте предмет или набор из файла'
    }
    refresh()
  }
  document.addEventListener('compassDialogSaved', ({detail}) => {
    if (!src || src.root !== detail.root) return
    src.readDialogs(detail.p,detail.text)
    for (const [id,text] of Object.entries(detail.edits)) src.cat.strings.set(id,text)
    if (person && page === 3) render()
  })
  function dialogs() {
    if (!src.ready) return void el(body, 'p', 'Чтение диалогов…')
    const start = 'start_dialog', topics = 'actor_dialog'
    const graphs = new Map()
    const speaker = name(v)
    const view = el(body, 'div', undefined, 'npTalk')
    const header = el(view, 'div', undefined, 'npTalkHead')
    if (v.icon) portrait(header, v)
    const identity = el(header, 'div')
    el(identity, 'strong', speaker)
    el(identity, 'small', 'Просмотр без проверки условий и запуска скриптов')
    const attached = () => [...new Set([...v[start], ...v[topics]].filter(Boolean))]
    let current = attached()[0]
    const selectDialog = btn(header, '', chooseDialog)
    const again = btn(header, 'Сначала', restart)
    btn(header, '＋ Добавить диалог', library).className = 'primary'
    const play = reader(view,chooseDialog)
    const clean = s => s.replace(/%c\[[^\]]*\]/gi, '').trim()
    const standard = new Map([
      ['dm_hello_dialog', {
        title: 'Приветствие НПС', mode: start,
        description: 'Персонаж начинает разговор. Текст приветствия подбирает игра.',
      }],
      ['dm_help_wounded_medkit_dialog', {
        title: 'Помощь раненому · аптечка', mode: topics,
        description: 'Игрок может предложить раненому персонажу аптечку. Доступность помощи зависит от игровых условий.',
      }],
      ['dm_cool_info_dialog', {
        title: 'Расспросить о новостях', mode: topics,
        description: 'Игрок расспрашивает персонажа. Содержание ответа определяет игра.',
      }],
    ])
    function scriptInfo(id,xml) {
      const fn = xml?.querySelector('init_func')?.textContent.trim()
      const known = standard.get(id) || (fn === 'dialog_manager.init_intro_dialog' && standard.get('dm_hello_dialog'))
      if (!fn && !known) return null
      return {
        title: known?.title || 'Скриптовый диалог · ' + fn.split('.').pop().replaceAll('_',' '),
        description: known?.description || 'Реплики создаёт игровой скрипт при запуске разговора.',
        mode: known?.mode,
        fn,
      }
    }
    function graph(id) {
      if (graphs.has(id)) return graphs.get(id)
      const xml = src.dialogs.get(id)
      const nodes = new Map()
      for (const node of xml?.querySelectorAll('phrase[id]') || []) {
        const key = node.querySelector('text')?.textContent.trim() || ''
        const text = src.cat.strings.get(key) ?? (/^[\w.:-]+$/.test(key) ? '' : key)
        nodes.set(node.getAttribute('id'), {
          line: clean(text) || (key ? 'Текст реплики не найден' : ''),
          next: Array.from(node.querySelectorAll('next'), n => n.textContent.trim()),
        })
      }
      const result = { ...dialogTurns(nodes), xml, script:scriptInfo(id,xml) }
      graphs.set(id,result)
      return result
    }
    function excerpt(id) {
      const g = graph(id)
      return g.script?.title || g.begin(false)[0]?.line || (g.xml ? 'Нет готовых реплик' : 'Диалог не найден в файлах')
    }
    function reader(parent, choose) {
      return dialogReader(parent,{speaker, graph, excerpt, choose, attached})
    }
    function restart() {
      const ids = attached()
      selectDialog.textContent = 'Диалоги НПС · ' + ids.length
      selectDialog.disabled = again.disabled = !ids.length
      play(current,v[start].includes(current))
    }
    function badges(parent,id) {
      if (graph(id).script) el(parent,'em','Скрипт','npScriptTag')
      if (v[start].includes(id)) el(parent,'em','Старт','npStartTag')
      if (v[topics].includes(id)) el(parent,'em','Актор','npActorTag')
    }
    function chooseDialog() {
      const d = popup('Диалоги НПС')
      d.classList.add('npShort')
      const list = el(d,'div',undefined,'npTopicList')
      help(d.querySelector('.npBar strong'),'Тип диалога')
      attached().forEach((id,index) => {
        const row = el(list,'div',undefined,'npAssigned')
        const button = btn(row,'',()=>{
          d.close()
          if (current === id) return
          current = id
          restart()
        })
        button.className = 'npOpenDialog'
        button.setAttribute('aria-pressed',String(current === id))
        el(button,'b',String(index+1).padStart(2,'0'))
        el(button,'span',excerpt(id))
        badges(el(button,'div',undefined,'npTags'),id)
      })
      list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
    }
    function library() {
      const d = popup('Добавить диалог')
      d.classList.add('npDialogLibrary')
      const split = el(d,'div',undefined,'npDialogSplit')
      const side = el(split,'div',undefined,'npDialogSide')
      const files = btn(side,'',chooseFileDialog)
      files.className = 'npFileChoice'
      files.setAttribute('aria-label','Файл диалогов')
      const upload = el(side,'input')
      upload.type = 'file'
      upload.accept = '.xml'
      upload.hidden = true
      btn(side,'Открыть XML…',()=>upload.click())
      const filter = el(side,'label',undefined,'npScriptFilter')
      const scripts = el(filter,'input')
      scripts.type = 'checkbox'
      el(filter,'span','Только скриптовые')
      const find = el(side,'input')
      find.type = 'search'
      find.placeholder = 'Реплика или назначение диалога'
      const list = el(side,'div',undefined,'npDialogIndex')
      const pane = el(split,'div',undefined,'npDialogSide')
      const preview = el(pane,'div',undefined,'npTalk npRead')
      const read = reader(preview)
      const footer = el(pane,'div',undefined,'npDialogMode')
      const actor = btn(footer,'Актор · начинает игрок',()=>setMode(topics))
      const npc = btn(footer,'Старт · начинает НПС',()=>setMode(start))
      help(footer,'Тип диалога')
      const notice = el(pane,'small', '', 'npDialogNotice')
      notice.setAttribute('role','status')
      const save = btn(pane,'Добавить в профиль',()=>{
        if (!selected || save.disabled) return
        change(mode,[...v[mode],selected])
        current = selected
        d.close()
        restart()
      })
      save.className = 'primary'
      let selected, mode = topics
      function setMode(key) {
        mode = key
        const greeting = mode === start
        actor.setAttribute('aria-pressed',String(!greeting))
        npc.setAttribute('aria-pressed',String(greeting))
        read(selected,greeting)
        const duplicate = v[key].includes(selected)
        save.disabled = !selected || duplicate || person.locked.has(key)
        const notes = []
        if (person.locked.has(key)) notes.push('Поле доступно только для чтения из-за разметки XML.')
        else if (duplicate) notes.push('Уже подключён с этим типом.')
        else if (selected && graph(selected).script?.mode && graph(selected).script.mode !== key)
          notes.push('Обычно этот диалог подключают как «' + (greeting ? 'Актор' : 'Старт') + '».')
        if (src.dialogFiles.get(selected)?.startsWith('Внешний файл'))
          notes.push('В профиль попадёт ссылка. Для игры подключите этот XML в gamedata.')
        notice.textContent = notes.join(' ')
      }
      const texts = new Map()
      function show() {
        const q = find.value.toLowerCase().trim()
        list.replaceChildren()
        list.scrollTop = 0
        let first
        for (const [id,xml] of src.dialogs) {
          const path = src.dialogFiles.get(id)
          if (files.value && files.value !== path) continue
          const info = scriptInfo(id,xml)
          if (scripts.checked && !info) continue
          if (q && !texts.has(id)) texts.set(id,[id,info?.title,info?.fn,info?.description,...[...xml.querySelectorAll('phrase text')].map(n=>{
            const s = n.textContent.trim()
            return src.cat.strings.get(s) || s
          })].join(' ').toLowerCase())
          if (q && !texts.get(id).includes(q)) continue
          const tile = btn(list,'',()=>{
            list.querySelector('.on')?.classList.remove('on')
            tile.classList.add('on')
            selected = id
            setMode(info?.mode || topics)
          })
          const line = excerpt(id)
          el(tile,'span',line)
          if (!files.value) el(tile,'small',path.split('/').pop())
          if (line === 'Нет готовых реплик' || line === 'Текст реплики не найден') el(tile,'small',id)
          badges(tile,id)
          first ??= tile
        }
        if (first) first.click()
        else {
          selected = undefined
          setMode(mode)
          el(list,'small','Нет подходящих диалогов')
        }
      }
      function fileLabel(path) {
        if (!path) return 'Все файлы'
        const key = path.split('/').pop().replace(/\.xml$/i,'').replace(/^dialogs[ _]?/i,'')
        const base = key.replace(/_\d+$/,'')
        const suffix = key.slice(base.length).replace('_',' · ')
        const title = {old:'Архив',test:'Тестовые',labx18:'Лаборатория X-18',
          repair:'Ремонт',alchemy:'Преобразование артефактов',faction_change:'Смена группировки'}[base]
        return (title || (base ? fileTitle(base).replaceAll('_',' ') : 'Общие диалоги')) + suffix
      }
      function chooseFileDialog() {
        const chooser = popup('Файлы диалогов')
        chooser.classList.add('npShort')
        const search = el(chooser,'input')
        search.type = 'search'
        search.placeholder = 'Локация или название файла'
        const grid = el(chooser,'div',undefined,'npGrid npDialogCards')
        const totals = new Map([['',src.dialogFiles.size]])
        for (const path of src.dialogFiles.values()) totals.set(path,(totals.get(path) || 0)+1)
        const paths = [...totals.keys()].sort((a,b)=> !a ? -1 : !b ? 1 :
          fileLabel(a).localeCompare(fileLabel(b),'ru',{numeric:true}))
        function draw() {
          grid.replaceChildren()
          const query = search.value.trim().toLowerCase()
          for (const path of paths) {
            const title = fileLabel(path)
            if (!(title + ' ' + path).toLowerCase().includes(query)) continue
            const card = btn(grid,'',()=>{
              chooser.close()
              if (files.value !== path) populate(path)
            })
            card.setAttribute('aria-pressed',String(path === files.value))
            el(card,'strong',title)
            el(card,'b',totals.get(path))
            el(card,'small',path ? path.split('/').pop() : 'Вся библиотека')
          }
          if (!grid.children.length) el(grid,'p','Нет совпадений')
        }
        search.oninput = draw
        draw()
        search.focus()
        grid.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
      }
      function populate(path = '') {
        files.value = path
        files.replaceChildren()
        el(files,'strong',fileLabel(path))
        el(files,'span','Сменить')
        find.value = ''
        show()
      }
      upload.onchange = async () => {
        const file = upload.files[0]
        if (!file) return
        upload.value = ''
        try {
          const text = decodeConfig(await file.arrayBuffer())
          if (!d.open) return
          const path = 'Внешний файл · ' + file.name
          src.readDialogs(path,text,true)
          graphs.clear()
          populate(path)
        } catch (e) {
          notice.textContent = e.message
        }
      }
      scripts.onchange = show
      find.oninput = show
      populate()
    }
    restart()
  }
  function contactStats() {
    const cfg = settingsFor(src.cat, 'game_relations')
    const labels = {
      novice:'Новичок', experienced:'Опытный', veteran:'Ветеран', master:'Мастер', legend:'Легенда',
      terrible:'Ужасно', very_bad:'Очень плохо', bad:'Плохо', neutral:'Нейтрально',
      good:'Хорошо', very_good:'Очень хорошо', excellent:'Отлично'
    }
    function grade(value, scale, fallback) {
      if (value == null || value === '') return '—'
      const levels = (scale || fallback).split(/\s*,\s*/)
      let i = 0
      while (i + 2 < levels.length && Number(value) >= Number(levels[i+1])) i += 2
      const key = Number.isFinite(Number(value)) ? levels[i] : value
      return src.cat.strings.get(key) || labels[key] || key
    }
    const actor = (person.id === 'actor' && !copyId ? v : all().find(p => p.id === 'actor')?.values)
    const target = (actor?.community || 'actor').toLowerCase()
    const column = (cfg.communities || 'actor,0').toLowerCase().split(/\s*,\s*/).filter((_,i) => i%2 === 0).indexOf(target)
    const community = v.community.toLowerCase()
    const row = settingsFor(src.cat, 'communities_relations')[community]
    const score = Number(row?.split(',')[column])
    const relation = Number.isFinite(score)
      ? score < Number(cfg.attitude_neutal_threshold ?? cfg.attitude_neutral_threshold ?? -400) ? 'Враг'
        : score >= Number(cfg.attitude_friend_threshold ?? 500) ? 'Друг' : 'Нейтрал'
      : target === 'actor' && ['monolith','military','killer','bandit','zombied','arena_enemy'].includes(community)
        ? 'Враг' : 'Нейтрал'
    return {
      reputation:grade(v.reputation, cfg.reputation_names || cfg.reputation,
        'terrible,-1000,very_bad,-150,bad,-50,neutral,50,good,150,very_good,1000,excellent'),
      rank:grade(v.rank, cfg.rating_names || cfg.rating, 'novice,300,experienced,600,veteran,900,master'),
      relation, approximate:!Number.isFinite(score)
    }
  }

  function contacts() {
    const screen = el(body,'div',undefined,'npcPda')
    function card(title, faction, reputation, relation, rank, key, approximate) {
      const tile = el(screen,'div',undefined,'npContactRow')
      const info = el(tile,'div')
      el(info,'h3',title)
      const list = el(info,'dl')
      for (const [label,value] of [['Группа',faction],['Репутация',reputation],['Отношение',relation],['Ранг',rank]]) {
        el(list,'dt',label)
        const field = el(list,'dd',value)
        if (label === 'Отношение') {
          field.dataset.relation = relation
          if (approximate) field.title = 'Оценка по умолчанию. В конфигурации нет данных для этой пары группировок.'
        }
      }
      if (key) {
        const img = el(el(tile,'div',undefined,'npcPortrait'),'img')
        img.alt = title
        img.src = 'assets/images/npc-avatars/' + key + '.jpg'
      } else portrait(tile,v)
    }
    card('Седьмое Марта','Монолит','Отлично','Друг','Легенда','march')
    card('Кирилл Левшин','Одиночка','Очень хорошо','Нейтрал','Мастер','kirill')
    const stats = contactStats()
    card(name(v),group(v),stats.reputation,stats.relation,stats.rank,null,stats.approximate)
  }
})()
