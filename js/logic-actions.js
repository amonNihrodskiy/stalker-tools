// Read only the user's local game. Script sources are inspected as data, never evaluated.
async function logicScript(name) {
  if (!local) return ''
  const path = 'scripts/' + name + '.script'
  const f = directory ? await LevelImport.existing(directory, path) : files.get(path)
  return f ? decodeConfig(await LevelImport.bytes(f)) : ''
}
const soundLabels = {
  ambient: 'Окружение',
  device: 'Устройства и механизмы',
  characters_voice: 'Реплики персонажей',
  weapons: 'Оружие',
  monsters: 'Мутанты',
  music: 'Музыка',
  interface: 'Интерфейс',
  anomaly: 'Аномалии',
  material: 'Материалы',
  vehicles: 'Транспорт',
  actor: 'Игрок',
  nature: 'Природа',
  physics: 'Физические объекты',
  affects: 'Эффекты',
  items: 'Предметы',
  doors: 'Двери',
  ui: 'Интерфейс',
}
const soundSources = new WeakMap()
function soundShelf() {
  if (soundSources.has(catalog)) return soundSources.get(catalog)
  const root = directory,
    uploaded = files
  const job = (async () => {
    const groups = new Map(),
      dirs = new Map()
    function push(name, handle) {
      if (!/\.ogg$/i.test(name)) return
      const path = name.replace(/\.ogg$/i, '').replaceAll('/', '\\'),
        category = path.includes('\\') ? path.split('\\')[0] : ''
      if (!groups.has(category)) groups.set(category, new Map())
      groups.get(category).set(path, handle)
    }
    async function walk(dir, base, deep) {
      for await (const [key, handle] of dir.entries()) {
        if (handle.kind === 'directory') {
          if (deep) await walk(handle, base + key + '/', true)
          else {
            groups.set(key, new Map())
            dirs.set(key, handle)
          }
        } else push(base + key, handle)
      }
    }
    if (root) await walk(await child(root, 'sounds', true), '', false)
    else for (const [path, file] of uploaded) if (path.startsWith('sounds/')) push(path.slice(7), file)
    const tasks = new Map()
    return {
      groups,
      async load(folder) {
        if (dirs.has(folder) && !tasks.has(folder))
          tasks.set(folder, walk(dirs.get(folder), folder + '/', true))
        await tasks.get(folder)
        return groups.get(folder)
      },
    }
  })()
  soundSources.set(catalog, job)
  return job
}
function soundThemes(text, npc = false) {
  text = text.replace(/--\[\[[\s\S]*?\]\]|--[^\n]*/g, '')
  if (npc) return new Map([...text.matchAll(/\b(\w+)\s*=\s*\{\s*min_snd\s*=/g)].map((m) => [m[1], '']))
  const themes = new Map()
  for (const m of text.matchAll(/\bph_snd_themes\s*\[\s*["']([^"']+)["']\s*\]\s*=\s*\{([^}]*)\}/g)) {
    const matches = m[2].replaceAll('\\\\', '\\').match(/[\w.-]+(?:\\[\w.-]+)+/g)
    themes.set(m[1], matches?.[0]?.replace(/\.ogg$/i, '') || '')
  }
  return themes
}
async function pickSound(current, done, themes = false) {
  const d = logicPopup(themes ? 'Звуковые темы' : 'Звуки игры')
  d.classList.add('infoBrowser', 'soundBrowser')
  const grid = lv(d, 'div', '', 'infoLayout'),
    left = lv(grid, 'section'),
    right = lv(grid, 'section')
  lv(left, 'strong', 'Категории')
  const global = lvButton(left, 'Искать во всех папках', () => choose(null))
  const folders = lv(left, 'div', '', 'infoSources')
  const title = lv(right, 'strong', 'Чтение папки sounds…'),
    search = lv(right, 'input'),
    rows = lv(right, 'div', '', 'lvInfo')
  search.type = 'search'
  search.placeholder = 'Поиск по имени или пути'
  const foot = lv(d, 'div', '', 'soundFoot'),
    status = lv(foot, 'div', 'Выберите звук для прослушивания'),
    player = lv(foot, 'audio')
  player.controls = true
  player.volume = 0.5
  const accept = lvButton(foot, 'Выбрать', () => {
    done(selected)
    d.close()
  })
  accept.disabled = true
  let shelf,
    selected = '',
    url = '',
    version = 0,
    playId = 0,
    visible = []
  function stop() {
    player.pause()
    player.removeAttribute('src')
    if (url) URL.revokeObjectURL(url)
    url = ''
  }
  d.addEventListener('close', () => {
    playId++
    version++
    stop()
  })
  async function select(id, handle, button, autoplay) {
    const token = ++playId
    stop()
    selected = id
    accept.disabled = false
    status.textContent = id
    rows.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false')
    button.setAttribute('aria-pressed', 'true')
    try {
      if (!handle) throw Error()
      const file = handle.getFile ? await handle.getFile() : handle
      if (token !== playId || !d.open) return
      url = URL.createObjectURL(file)
      player.src = url
      if (autoplay) await player.play()
    } catch {
      if (token === playId) status.textContent = id + ' · Файл недоступен для прослушивания'
    }
  }
  function render() {
    const q = search.value.toLowerCase().trim().replaceAll('/', '\\')
    const matches = visible.filter(([id]) => id.toLowerCase().includes(q))
    rows.replaceChildren()
    rows.scrollTop = 0
    if (!matches.length)
      lv(rows, 'p', 'Звуки не найдены. Проверьте папку sounds или выберите другую категорию.')
    let limit = 0
    function more() {
      for (const [id, file] of matches.slice(limit, limit + 80)) {
        const b = lvButton(rows, '', () => select(id, file, b, true))
        lv(b, 'span', (file ? '▶  ' : '♫  ') + id.split('\\').at(-1))
        if (id.includes('\\')) lv(b, 'small', id.slice(0, id.lastIndexOf('\\')))
        b.setAttribute('aria-pressed', id === selected)
        if (!selected && id.toLowerCase() === current.toLowerCase()) select(id, file, b, false)
      }
      limit += 80
      if (matches.length > limit) {
        const moreBtn = lvButton(rows, 'Показать ещё', () => {
          moreBtn.remove()
          more()
        })
      }
    }
    more()
  }
  search.oninput = render
  async function choose(folder) {
    if (!shelf) return
    const token = ++version
    title.textContent = 'Чтение названий файлов…'
    visible = []
    rows.replaceChildren()
    for (const b of folders.children) b.setAttribute('aria-pressed', folder === b.value)
    global.setAttribute('aria-pressed', folder === null)
    try {
      const data = []
      for (const key of folder === null ? shelf.groups.keys() : [folder]) {
        const files = await shelf.load(key)
        if (token !== version) return
        for (const entry of files) data.push(entry)
      }
      visible = data.sort(
        ([a], [b]) =>
          Number(b.toLowerCase() === current.toLowerCase()) -
            Number(a.toLowerCase() === current.toLowerCase()) || a.localeCompare(b),
      )
      title.textContent =
        (folder === null ? 'Все звуки' : soundLabels[folder] || folder || 'Корень папки') +
        ' · ' +
        visible.length
      render()
    } catch (e) {
      title.textContent = e.message
    }
  }
  try {
    shelf = await soundShelf().catch((e) => {
      if (!themes) throw e
      return { load: async () => null }
    })
    if (!d.open) return
    if (themes) {
      global.hidden = true
      const npc = themes === 'npc',
        source = soundThemes(await logicScript('sound_theme'), npc)
      if (!source.size) throw Error('Темы не найдены в sound_theme.script')
      const data = new Map()
      if (npc) lv(left, 'p', 'Реплику выбирает игра по голосу персонажа. Прослушать её здесь нельзя.')
      for (const [id, path] of source) {
        if (!d.open) return
        if (!path) {
          data.set(id, null)
          continue
        }
        const folder = path.split('\\')[0]
        const map = await shelf.load(folder)
        data.set(id, map?.get(path) || map?.get(path + '1'))
      }
      shelf = {
        groups: new Map([[npc ? 'Реплики персонажей' : 'Темы объектов', data]]),
        load: async () => data,
      }
    }
    const keys = [...shelf.groups.keys()].sort()
    if (!keys.length) throw Error('Нет доступных файлов OGG в sounds')
    for (const key of keys) {
      const b = lvButton(folders, soundLabels[key] || key || 'Корневая папка', () => choose(key))
      b.value = key
      if (soundLabels[key]) lv(b, 'small', key)
    }
    await choose(keys.find((k) => k.toLowerCase() === current.toLowerCase().split('\\')[0]) ?? keys[0])
  } catch {
    title.textContent = themes
      ? 'Нужны sounds и scripts/sound_theme.script'
      : 'Откройте папку игры с распакованными звуками sounds'
  }
}
function soundInput(input, themes = false) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'soundTile'
  function draw() {
    button.replaceChildren()
    lv(button, 'span', '♫')
    lv(button, 'strong', input.value || 'Выбрать звук')
    lv(button, 'small', input.value ? 'Заменить' : 'Открыть')
  }
  input.replaceWith(button)
  draw()
  button.onclick = () =>
    pickSound(
      input.value,
      (v) => {
        input.value = v
        draw()
        input.dispatchEvent(new Event('input', { bubbles: true }))
      },
      themes,
    )
}
const xrLabels = {
  play_snd: ['Проиграть звук', 'sound', 'Задержка в секундах (необязательно)'],
  play_snd_from_obj: ['Звук от объекта', 'story', 'sound'],
  play_snd_now: ['Запустить звуковую тему', 'Тема персонажа'],
  teleport_actor: ['Переместить игрока', 'way', 'look'],
  actor_in_zone: ['Игрок в зоне', 'zone'],
  actor_out_zone: ['Игрок вне зоны', 'zone'],
  obj_in_zone: ['Хотя бы один из объектов внутри этой зоны', 'story'],
  one_obj_in_zone: ['Указанный объект внутри этой зоны', 'story'],
  distance_to_obj_le: ['До объекта не больше', 'story', 'Расстояние в метрах'],
  distance_to_obj_ge: ['До объекта не меньше', 'story', 'Расстояние в метрах'],
  dist_to_enemy_le: ['До противника не больше', 'Расстояние в метрах'],
  dist_to_enemy_ge: ['До противника не меньше', 'Расстояние в метрах'],
  fighting_dist_ge: ['Противник в бою не ближе', 'Расстояние в метрах'],
  time_period: ['Период по игровым минутам', 'Интервал в минутах', 'До какой минуты интервала условие верно'],
  actor_on_level: ['Игрок на локации', 'Имя локации, например l01_escape'],
  actor_in_dolg: ['Игрок в группировке «Долг»'],
  actor_in_freedom: ['Игрок в группировке «Свобода»'],
  actor_has_decoder: ['У игрока есть декодер'],
  actor_wears_bandit_outfit: ['На игроке куртка бандита'],
  fighting_actor: ['Персонаж сражается с игроком'],
  dont_fighting_actor: ['Персонаж не сражается с игроком'],
  heavy_wounded: ['Персонаж тяжело ранен'],
  talking_or_tutor: ['Идёт разговор или обучение'],
  trade_exchanged: ['Произошёл обмен при торговле'],
  mob_has_enemy: ['У мутанта есть враг'],
  mob_actor_nearest: ['Игрок ближе всех к мутанту'],
  mob_was_hit: ['Мутант получил урон'],
  heli_see_actor: ['Вертолёт видит игрока'],
  heli_see_npc: ['Вертолёт видит персонажа', 'story'],
  heli_health_le: ['Прочность вертолёта не выше', 'Порог прочности'],
  heli_set_enemy_actor: ['Назначить игрока целью вертолёта'],
  heli_clear_enemy: ['Сбросить цель вертолёта'],
  heli_start_flame: ['Поджечь вертолёт'],
  heli_die: ['Уничтожить вертолёт'],
  is_alive_all: ['Все перечисленные персонажи живы', 'story'],
  is_alive_one: ['Хотя бы один персонаж жив', 'story'],
  is_dead_all: ['Все перечисленные персонажи погибли', 'story'],
  is_dead_one: ['Хотя бы один персонаж погиб', 'story'],
  gulag_inactive: ['Лагерь неактивен', 'camp'],
  gulag_population_active_le: ['Активных участников лагеря не больше', 'camp', 'Число участников'],
  gulag_casualities_ge: ['Потери лагеря не меньше', 'camp', 'Порог потерь'],
  turn_on_object: ['Включить лампу'],
  turn_off_object: ['Выключить лампу'],
  respawner_spawn: ['Создать объекты через спавнер', 'Имя спавнера'],
  play_particle_on_path: ['Показать эффект на пути', 'Имя эффекта', 'way', 'Вероятность для точки'],
  play_snd_from_radio: ['Проиграть реплику Волка по рации'],
  run_postprocess: ['Запустить экранный эффект', 'Имя эффекта'],
  stop_postprocess: ['Остановить экранный эффект', 'Номер эффекта'],
  stop_cam_effector: ['Остановить эффект камеры'],
  run_tutorial_if_newbie: ['Запустить обучение для новичка', 'ID обучения'],
  disable_ui_elements: ['Скрыть элементы интерфейса'],
  enable_ui_elements: ['Показать элементы интерфейса'],
  monster_berserk: ['Привести мутанта в ярость'],
  hit_npc: ['Нанести урон персонажу'],
  hit_obj: ['Нанести урон объекту', 'story'],
  force_actor_sleep: ['Усыпить игрока'],
  game_credits: ['Показать титры'],
  game_over: ['Завершить игру'],
  give_all_quests: ['Выдать все задания'],
  smart_terrain_force_update: ['Обновить лагерь'],
  set_gulag_enemy_actor: ['Сделать игрока врагом лагеря'],
  give_item: ['Дать предмет персонажу', 'item'],
  give_items: ['Дать несколько предметов персонажу', 'item'],
  actor_has_item: ['У игрока есть предмет', 'item'],
  drop_actor_inventory: ['Выбросить инвентарь игрока'],
  drop_npc_inventory: ['Выбросить инвентарь персонажа'],
  drop_npc_item: ['Выбросить предмет персонажа', 'item'],
  drop_npc_items: ['Выбросить несколько предметов персонажа', 'item'],
  dist_to_actor_le: ['Игрок не дальше', 'Расстояние в метрах'],
  dist_to_actor_ge: ['Игрок не ближе', 'Расстояние в метрах'],
  health_le: ['Здоровье персонажа ниже', 'Доля здоровья от 0 до 1'],
  is_alive: ['Персонаж жив', 'story'],
  is_dead: ['Персонаж погиб', 'story'],
  see_npc: ['Видит персонажа', 'story'],
  actor_alive: ['Игрок жив'],
  actor_dead: ['Игрок погиб'],
  actor_has_weapon: ['Игрок с оружием'],
  actor_enemy: ['Игрок — враг'],
  actor_friend: ['Сделать игрока другом'],
  actor_neutral: ['Сделать игрока нейтральным'],
  is_day: ['Сейчас день (с 6 до 21 часа)'],
  is_wounded: ['Персонаж ранен'],
  is_actor_sleeping: ['Игрок спит'],
  has_enemy: ['Есть противник'],
  see_enemy: ['Видит противника'],
  see_actor: ['Видит игрока'],
  talking: ['Идёт разговор'],
  trading: ['Идёт торговля'],
  hit_by_actor: ['Игрок попал в персонажа'],
  killed_by_actor: ['Персонаж убит игроком'],
  npc_profile: ['Профиль персонажа', 'Профиль'],
  npc_community: ['Группировка персонажа', 'Группировка'],
  npc_rank: ['Ранг персонажа', 'Ранг'],
  inc_counter: ['Увеличить счётчик', 'Имя счётчика'],
  dec_counter: ['Уменьшить счётчик', 'Имя счётчика'],
  counter_greater: ['Значение счётчика больше', 'Имя счётчика', 'Значение'],
  gulag_state: ['Состояние лагеря', 'camp', 'Номер состояния'],
  gulag_empty: ['Лагерь пуст', 'camp'],
  gulag_population_le: ['В лагере не больше', 'camp', 'Число участников'],
  gulag_population_ge: ['В лагере не меньше', 'camp', 'Число участников'],
  send_tip: ['Показать сообщение', 'ID сообщения', 'Отправитель', 'Задержка'],
  disable_ui: ['Скрыть интерфейс'],
  enable_ui: ['Показать интерфейс'],
  run_tutorial: ['Запустить обучение', 'ID обучения'],
  run_cam_effector: ['Запустить эффект камеры', 'Имя эффекта'],
  turn_on: ['Включить объект'],
  turn_off: ['Выключить объект'],
  killactor: ['Убить игрока'],
}
const xrDefaults = {
  effects:
    'play_snd play_snd_from_obj play_snd_now teleport_actor give_item give_items drop_actor_inventory drop_npc_inventory drop_npc_item drop_npc_items actor_enemy actor_friend actor_neutral inc_counter dec_counter send_tip disable_ui enable_ui run_tutorial run_cam_effector turn_on turn_off killactor',
  conditions:
    'actor_in_zone actor_out_zone obj_in_zone actor_has_item dist_to_actor_le dist_to_actor_ge health_le is_alive is_dead see_npc actor_alive actor_dead actor_has_weapon actor_enemy is_day is_wounded is_actor_sleeping has_enemy see_enemy see_actor talking trading hit_by_actor killed_by_actor npc_profile npc_community npc_rank counter_greater gulag_state gulag_empty gulag_population_le gulag_population_ge',
}
function xrFunctions(source, kind) {
  const clean = source.replace(/--\[\[[\s\S]*?\]\]/g, '')
  const headers = [
    ...clean.matchAll(/^[ \t]*(?:function\s+([\w.]+)|([\w.]+)\s*=\s*function)\s*\(([^)]*)\)/gm),
  ]
  const result = new Map()
  for (const [i, m] of headers.entries()) {
    const name = m[1] || m[2],
      param = m[3].split(',')[2]?.trim()
    const body = clean.slice(m.index, headers[i + 1]?.index).replace(/--[^\n]*/g, '')
    const count =
      param && /^\w+$/.test(param)
        ? Math.min(
            32,
            Math.max(
              0,
              ...[...body.matchAll(new RegExp('\\b' + param + '\\s*\\[\\s*(\\d+)\\s*\\]', 'g'))].map(
                (x) => +x[1],
              ),
            ),
          )
        : 0
    const comment =
      clean
        .slice(Math.max(0, m.index - 260), m.index)
        .trimEnd()
        .split('\n')
        .pop()
        .match(/^\s*--\s*([^\n]+)/)?.[1] || ''
    result.set(name, { count, comment: comment.trim() })
  }
  if (!result.size) for (const n of xrDefaults[kind].split(' ')) result.set(n, { count: 0, comment: '' })
  return result
}
function xrCall(token) {
  const m = token.match(/^([=!])([\w.]+)(?:\((.*)\))?$/)
  return m ? { sign: m[1], name: m[2], args: m[3]?.split(':') || [] } : null
}
function xrValue(sign, name, args) {
  check(/^[a-z_]\w*(?:\.\w+)*$/i.test(name), 'Выберите функцию')
  const parts = args.map((x) => x.trim())
  while (parts.length && !parts.at(-1)) parts.pop()
  check(
    parts.every((x) => x && !/[(){}%;:\r\n]/.test(x)),
    'Проверьте параметры и пустые поля между ними',
  )
  if (['play_snd', 'play_snd_from_obj'].includes(name))
    check(parts[name === 'play_snd' ? 0 : 1], 'Выберите звук')
  if (Object.hasOwn(xrItemHelp, name))
    check(parts.length && parts.length === args.length, 'Выберите предмет в каждой строке')
  return sign + name + (parts.length ? '(' + parts.join(':') + ')' : '')
}
const xrItemHelp = {
  drop_npc_item: 'Персонаж выбросит предмет на землю, если он есть в его инвентаре.',
  drop_npc_items: 'Персонаж выбросит все выбранные предметы, которые есть у него в инвентаре.',
  give_item: 'Игра создаст предмет в инвентаре персонажа.',
  give_items: 'Игра создаст каждый выбранный предмет в инвентаре персонажа.',
  actor_has_item: 'Проверяет, есть ли этот предмет в инвентаре игрока.',
}
function xrItemMeta(cls) {
  return metadata({ cls, fields: new Map() })
}
function xrTile(button, record) {
  button.classList.add('xrTile')
  button.replaceChildren()
  const icon = lv(button, 'span', '', 'xrIcon')
  icon.dataset.fallback = record.symbol || '◇'
  if (record.sprite) placeIcon(record.sprite, icon)
  const text = lv(button, 'span')
  lv(text, 'strong', record.title || record.id)
  if (record.subtitle) lv(text, 'small', record.subtitle)
  button.title = record.description || record.subtitle || record.title
}
function xrItemRecord(cls, meta = xrItemMeta(cls)) {
  return {
    id: cls,
    title: meta.title || cls,
    subtitle: meta.title && meta.title !== cls ? cls : meta.category,
    sprite: meta.sprite,
    description: meta.description,
    category: meta.category,
  }
}
function xrTargets(kind) {
  const rows = []
  for (const r of entries('alife')) {
    if (
      (kind === 'camp' && r.cls !== 'smart_terrain') ||
      (kind === 'zone' && !/^(space_restrictor|script_zone)$/.test(r.cls))
    )
      continue
    const v = values(r)
    if (kind === 'story' && (!/^\d+$/.test(v.story_id) || Number(v.story_id) >= 4294967295)) continue
    const meta = metadata(r, v),
      id = kind === 'story' ? v.story_id : v.name
    if (!id) continue
    const xyz = nums(v.position || '')
    rows.push({
      id,
      title: meta.title && meta.title !== v.name ? meta.title + ' · ' + v.name : v.name,
      subtitle:
        (kind === 'story' ? 'Сюжетный ID ' + id : '№ ' + r.id) +
        (xyz.length === 3 ? ' · X ' + Math.round(xyz[0]) + '  Z ' + Math.round(xyz[2]) : ''),
      sprite: meta.sprite,
      symbol: kind === 'camp' ? '⌂' : kind === 'zone' ? '◎' : '#',
      category: r.cls,
    })
  }
  return rows
}
function xrChoose(kind, current, done, picker = null) {
  const item = kind === 'item'
  const d = logicPopup(
    {
      item: picker ? 'Добавить предмет' : 'Выберите предмет',
      zone: 'Выберите зону',
      camp: 'Выберите лагерь',
      story: 'Выберите сюжетный объект',
    }[kind],
  )
  d.classList.add('xrCatalog')
  const rows = picker?.rows ?? (item ? inventoryOptions(true).map((o) => xrItemRecord(o.cls, o)) : xrTargets(kind))
  let amount
  if (picker?.withCount) {
    const label = lv(d.querySelector('.lvBar'), 'label', 'Количество ')
    amount = lv(label, 'input')
    amount.type = 'number'
    amount.min = 1
    amount.max = 999
    amount.value = 1
    amount.required = true
    amount.style.width = '80px'
    d.querySelector('.lvBar button').before(label)
  }
  const search = lv(d, 'input')
  search.type = 'search'
  search.placeholder = item
    ? 'Название или секция, например «Бинт» или bandage'
    : 'Название, класс или ID объекта'
  const tabs = lv(d, 'div', '', 'xrCategories')
  const count = lv(d, 'small')
  const list = lv(d, 'div', '', 'xrCards')
  const categories = [...new Set(rows.map((r) => r.category))]
  let category = picker ? categories[0] : ''
  if (item) {
    if (!picker) categories.unshift('')
    for (const name of categories) {
      const b = lvButton(tabs, name || 'Все', () => {
        category = name
        draw()
      })
      b.value = name
    }
  }
  function draw() {
    const q = search.value.trim().toLowerCase().replaceAll('ё', 'е')
    const found = rows.filter(r =>
      [r.title, r.id, r.subtitle, r.category].join(' ').toLowerCase().replaceAll('ё', 'е').includes(q),
    )
    const sizes = new Map()
    for (const r of found) sizes.set(r.category, (sizes.get(r.category) || 0) + 1)
    if (picker && !sizes.has(category)) category = found[0]?.category || categories[0]
    for (const b of tabs.children) {
      b.setAttribute('aria-pressed', String(b.value === category))
      if (picker) {
        b.disabled = !sizes.has(b.value)
        b.textContent = b.value + ' · ' + (sizes.get(b.value) || 0)
      }
    }
    list.replaceChildren()
    const matches = found.filter(r => !category || r.category === category)
    count.textContent = 'Найдено ' + matches.length + ' из ' + rows.length
    for (const record of matches) {
      const b = lvButton(list, '', () => {
        if (amount && !amount.reportValidity()) return
        if (picker) {
          d.close()
          done(record.id, amount ? +amount.value : 1)
        } else {
          done(record.id)
          d.close()
        }
      })
      b.dataset.id = record.id
      b.setAttribute('aria-pressed', String(record.id === current))
      xrTile(b, record)
    }
    if (!matches.length)
      lv(
        list,
        'p',
        rows.length
          ? 'Попробуйте другое название или категорию.'
          : item
            ? 'В конфигурации игры нет доступных предметов.'
            : 'На этой локации подходящих объектов нет.',
      )
    list.scrollTop = 0
    list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  }
  search.oninput = draw
  if (picker) search.onkeydown = e => {
    if (e.key === 'Enter') list.querySelector('button')?.click()
  }
  draw()
  search.focus()
}
function xrResourceField(parent, kind, value, set) {
  const button = lvButton(parent, '', () =>
    xrChoose(kind, value, (id) => {
      value = id
      set(id)
      paint()
    }),
  )
  function paint() {
    const record =
      value && (kind === 'item' ? xrItemRecord(value) : xrTargets(kind).find((r) => r.id === value))
    xrTile(
      button,
      record || {
        title:
          value ||
          { item: 'Выбрать предмет', story: 'Выбрать объект', camp: 'Выбрать лагерь', zone: 'Выбрать зону' }[
            kind
          ],
        subtitle: value ? 'Нет в списке этой локации' : 'Открыть каталог',
        symbol: '+',
      },
    )
  }
  paint()
}

function xrArgument(parent, kind, value, set) {
  const label = lv(parent, 'div', '', 'xrArg')
  const names = {
    sound: 'Звуковой файл',
    zone: 'Зона',
    way: 'Точка назначения',
    look: 'Направление взгляда',
    story: 'Сюжетный ID',
    camp: 'Лагерь',
    item: 'Предмет',
  }
  lv(label, 'small', names[kind] || kind)
  if (kind === 'way' || kind === 'look') {
    routePickerButton(label, '', kind === 'look' ? 'path_look' : 'path_walk', value || '', null, set)
    return
  }
  if (['item', 'story', 'camp', 'zone'].includes(kind)) {
    xrResourceField(label, kind, value, set)
    return
  }
  const input = lv(label, 'input')
  input.value = value || ''
  input.oninput = () => set(input.value)
  if (kind === 'sound' || kind === 'Тема персонажа')
    soundInput(input, kind === 'Тема персонажа' ? 'npc' : false)
}
async function pickLogicFunction(effect, done, initial = '') {
  const kind = effect ? 'effects' : 'conditions',
    current = xrCall(initial),
    d = logicPopup(effect ? 'Что выполнить' : 'Что проверить')
  d.classList.add('xrPicker')
  const grid = lv(d, 'div', '', 'xrGrid'),
    left = lv(grid, 'div'),
    right = lv(grid, 'div')
  const search = lv(left, 'input')
  search.type = 'search'
  search.placeholder = 'Поиск по действию или функции…'
  const list = lv(left, 'div', '', 'lvInfo')
  const source = await logicScript('xr_' + kind).catch(() => ''),
    functions = xrFunctions(source, kind)
  if (!d.open) return
  if (current && !functions.has(current.name)) functions.set(current.name, { count: 0, comment: '' })
  const names = [...functions.keys()].sort(
    (a, b) => Number(!xrLabels[a]) - Number(!xrLabels[b]) || a.localeCompare(b),
  )
  function draw() {
    list.replaceChildren()
    for (const name of names) {
      const caption = effect && name === 'actor_enemy' ? 'Сделать игрока врагом' : xrLabels[name]?.[0] || name
      if (
        !(name + ' ' + caption + ' ' + functions.get(name).comment)
          .toLowerCase()
          .includes(search.value.toLowerCase().trim())
      )
        continue
      const b = lvButton(list, caption, () => edit(name))
      b.value = name
      if (caption !== name) lv(b, 'small', name)
    }
  }
  function edit(name) {
    right.replaceChildren()
    for (const b of list.children) b.setAttribute('aria-pressed', b.value === name)
    const spec = xrLabels[name] || [name],
      meta = functions.get(name)
    lv(right, 'strong', effect && name === 'actor_enemy' ? 'Сделать игрока врагом' : spec[0])
    lv(right, 'small', 'xr_' + kind + '.script · ' + name)
    const isItem = spec[1] === 'item'
    const multi = name === 'give_items' || name === 'drop_npc_items'
    if (isItem) lv(right, 'p', xrItemHelp[name], 'xrHelp')
    if (!xrLabels[name] && meta.comment) lv(right, 'p', meta.comment)
    let sign = effect ? '=' : current?.sign || '='
    if (!effect)
      lvSelect(
        right,
        { '=': 'Если условие выполнено', '!': 'Если условие не выполнено' },
        sign,
        (v) => (sign = v),
      )
    const args = current?.name === name ? current.args.slice() : []
    const fields = lv(right, 'div')
    function add() {
      const i = fields.childElementCount
      xrArgument(
        fields,
        spec[i + 1] ||
          (/^(obj_in_zone|is_(alive|dead)_(all|one)|give_items|drop_npc_items)$/.test(name)
            ? spec[1]
            : 'Параметр ' + (i + 1)),
        args[i],
        (v) => (args[i] = v),
      )
    }

    if (multi) {
      const refresh = () => {
        fields.replaceChildren()
        for (let i = 0; i < args.length; i++) {
          add()
          const row = fields.lastChild
          row.classList.add('xrMultiple')
          lvButton(row, '×', () => {
            args.splice(i, 1)
            if (!args.length) args.push('')
            refresh()
          }).title = 'Убрать предмет'
        }
      }
      if (!args.length) args.push('')
      refresh()
      lvButton(right, '+ Добавить предмет', () => {
        args.push('')
        refresh()
      })
    } else {
      for (let i = 0; i < Math.max(args.length, meta.count, spec.length - 1); i++) add()
      if (!fields.children.length)
        lv(right, 'small', 'Если функция не требует параметров, просто примените её.')
      if (!isItem) lvButton(right, '+ Параметр', add)
    }
    const error = lv(right, 'p', '', 'lvWarn')
    lvButton(right, 'Применить', () => {
      try {
        const v = xrValue(
          sign,
          name,
          Array.from({ length: fields.childElementCount }, (_, i) => args[i] || ''),
        )
        done(v)
        d.close()
      } catch (e) {
        error.textContent = e.message
      }
    }).className = 'primary'
  }
  search.oninput = draw
  draw()
  edit(current?.name || (functions.has('play_snd') ? 'play_snd' : names[0]))
  list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  if (!source)
    lv(d, 'small', 'Показаны базовые функции. Для полного списка нужен scripts/xr_' + kind + '.script.')
}
function logicOperation(effect, done) {
  const d = logicPopup(effect ? 'Добавить действие' : 'Добавить условие')
  const choices = lv(d, 'div', '', 'xrChoices')
  for (const [sign, label] of [
    ['+', effect ? 'Выдать инфопорцию' : 'У игрока есть инфопорция'],
    ['-', effect ? 'Снять инфопорцию' : 'У игрока нет инфопорции'],
  ]) {
    lvButton(choices, label, () => {
      d.close()
      pickInfo('', (id) => done(sign + id))
    })
  }
  lvButton(choices, effect ? 'Выполнить функцию игры' : 'Проверить функцию игры', () => {
    d.close()
    pickLogicFunction(effect, done)
  })
  if (effect)
    lvButton(choices, '♫ Проиграть звук', () => {
      d.close()
      pickSound('', (path) => done(xrValue('=', 'play_snd', [path])))
    })
}
