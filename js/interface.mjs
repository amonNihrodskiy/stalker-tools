import { tree } from './interface-tree.mjs?v=143'
import { atlas } from './interface-atlas.mjs?v=143'
const expanded = new Map()
import { screenRank, arrange, visible, textureParts, drawParts } from './interface-preview.mjs?v=143'
let extraMode = false
import { composeHud, hudPages } from './interface-hud.mjs?v=143'
import { layout, move, patch, translations } from './interface-xml.mjs?v=143'
const ui = (k) => $('iface' + k)
const stage = ui('Stage'),
  list = ui('Rows'),
  props = ui('Props')
const hud = 'Игровой экран'
let formats = new Map()
const groups = [
  [
    'Игровой экран',
    /zone_map|minimap|mini_map|maingame|main_game|hud|crosshair|indicators|motion_icon|ingame_msglog_sp|ui_custom_msgs|car_panel|quick_slots|quickslots/,
  ],
  ['Торговля', /^(?:actor_menu_trade|trade|shop)(?:_|$)/],
  ['Инвентарь', /inventory|actor_menu|actor_item|item_|equipment|outfit|upgrade|loot|car_body/],
  ['Главное меню', /ui_mm|main_menu|options|load_game|save_game|start_game|credits|menu_main/],
  ['Диалоги', /talk|dialog|message_box|conversation/],
  ['Сетевая торговля', /buy_menu|buy_mp/],
  ['КПК и карта', /pda|map|task|diary|encyclopedia|journal|contacts/],
  ['Статистика и рейтинги', /statistic|ranking|rating|achieve|leaderboard/],
  ['Сетевая игра', /(?:^|_)mp_|multiplayer|team_|server|deathmatch|frag/],
  ['Обучение и подсказки', /tutorial|hint|help|tooltip/],
  ['Загрузка и заставки', /loading|loadscreen|splash|intro/],
  ['Управление и настройки', /keyboard|controls|key_bind|settings|video|sound/],
  ['Прочее', /.*/],
]
const names = {
  actor_statistic: 'Статистика игрока',
  master_list: 'Показатели игрока',
  detail_list: 'Подробности',
  chicon_frame_window: 'Карточка игрока',
  info_frame_window: 'Панель сведений',
  outfit_info: 'Защита костюма',
  bag_static: 'Рюкзак',
  descr_static: 'Описание предмета',
  controller_fx: 'Воздействие контролёра',
  controller_fx2: 'Второй эффект контролёра',
  monster_claws: 'Удар когтями',
  hud_timer: 'Таймер',
  hud_timer_text: 'Подпись таймера',
  iconed_answer_item: 'Ответ со значком',
  iconed_trade_info: 'Сообщение о сделке',
  actor_answer_item: 'Ответ героя',
  other_answer_item: 'Ответ собеседника',
  question_item: 'Вариант ответа',
  name_caption: 'Имя говорящего',
  content_text: 'Текст реплики',
  state_normal: 'Обычная стойка',
  state_crouch: 'Приседание',
  state_creep: 'Скрытное движение',
  state_climb: 'Подъём',
  state_run: 'Бег',
  state_sprint: 'Спринт',
  power_progress: 'Выносливость',
  noise_progress: 'Шум',
  luminosity_progress: 'Заметность',
  static_pda_online: 'Контакты',
  static_wpn_icon: 'Значок оружия',
  icons_scroll_view: 'Область предупреждений',
  weapon_jammed_static: 'Заклинивание',
  radiation_static: 'Радиация',
  wound_static: 'Кровотечение',
  starvation_static: 'Голод',
  psy_health_static: 'Пси-здоровье',
  invincible_static: 'Неуязвимость',
  can_sleep_static: 'Сон',
  artefact_static: 'Артефакт',
  quick_info: 'Подсказка',
  flashing_icon: 'Уведомление',
  artefact_panel: 'Пояс артефактов',
  pick_up_item: 'Подбор предмета',
  car_panel: 'Транспорт',
  speech_menu: 'Речевое меню',
  main: 'Основная панель',
  back: 'Подложка',
  properties_box: 'Свойства предмета',
  belt_slots: 'Ячейки пояса',
  dragdrop_bag: 'Рюкзак',
  dragdrop_belt: 'Пояс',
  dragdrop_outfit: 'Костюм',
  dragdrop_pistol: 'Пистолет',
  dragdrop_automatic: 'Основное оружие',
  bottom_static: 'Нижняя панель',
  static_money: 'Деньги',
  menu_main: 'Пункты главного меню',
  menu_main_last_save: 'Меню с продолжением',
  menu_main_in_game: 'Меню паузы',
  menu_new_game: 'Новая игра',
  static_armor: 'Броня',
  static_weapon: 'Оружие',
  static_ammo: 'Боеприпасы',
  top_background: 'Верхний фон',
  bottom_background: 'Нижний фон',
  frame_line_window: 'Рамка окна',
  questions_list: 'Варианты ответа',
  answers_list: 'История диалога',
  zone_map: 'Миникарта',
  minimap: 'Миникарта целиком',
  maingame: 'Игровой экран',
  maingame_new: 'Индикаторы',
  inventory_new: 'Инвентарь',
  inventory: 'Инвентарь',
  actor_menu: 'Инвентарь персонажа',
  ui_mm_main: 'Главное меню',
  talk: 'Разговор',
  dialog: 'Диалог',
  trade: 'Торговля',
  pda_map: 'Карта КПК',
  pda: 'Корпус КПК',
  global_map: 'Глобальная карта',
  buy_menu_item: 'Карточка покупки',
  level_frame: 'Область карты',
  background: 'Фон',
  compass: 'Компас',
  dist_text: 'Расстояние',
  center: 'Центр',
  window: 'Окно',
  static_health: 'Здоровье',
  progress_bar_health: 'Полоса здоровья',
  progress_bar_armor: 'Полоса брони',
  buttons_region: 'Область кнопок',
  shniaga_wnd: 'Панель меню',
  back_movie: 'Фоновое видео',
  fire_movie: 'Огонь',
  left_character_icon: 'Левый портрет',
  right_character_icon: 'Правый портрет',
  text: 'Текст',
  auto_static: 'Изображение',
  title: 'Заголовок',
  list: 'Список',
  btn: 'Кнопка',
  btn_new_game: 'Новая игра',
  btn_load: 'Загрузить игру',
  btn_options: 'Настройки',
  btn_exit: 'Выход',
  btn_multiplayer: 'Сетевая игра',
  btn_credits: 'Авторы',
  btn_quit: 'Выход',
}
const axes = { x: 'По X', y: 'По Y', width: 'Ширина', height: 'Высота' }
let source,
  busy = false,
  page,
  rows = [],
  current,
  drag,
  ratio = 4 / 3
const docs = new Map(),
  strings = new Map(),
  sections = new Map(),
  edits = new Map(),
  undo = [],
  redo = []
const note = (s, v) => operation(s, v, 'iface')
const get = (f) => (f ? (edits.get(f.key)?.value ?? f.value) : '')
function reset() {
  source = page = current = drag = null
  rows = []
  formats.clear()
  for (const m of [docs, strings, sections, edits]) m.clear()
  undo.length = redo.length = 0
  for (const el of [stage, list, props]) el.replaceChildren()
  ui('Work').classList.remove('expanded')
  ui('Expand').textContent = 'На весь экран'
  ui('Work').hidden = true
  ui('Intro').hidden = false
  ui('Note').textContent = ''
  note('')
}
const editor = { name: 'Редактор интерфейса', dirty: () => !!edits.size, busy: () => busy, reset }
gamedata.register(editor)
const open = editorLanding(
  'iface',
  () => {
    if (ui('Work').hidden) start()
  },
  editor,
)
const others = ['talk', 'quest', 'npc', 'gear', 'fac', 'mut', 'mods', 'db']
ui('Tool').onclick = () => {
  for (const id of others) {
    $(id).hidden = true
    $(id + 'Tool').classList.remove('on')
  }
  open()
}
for (const id of ['work', 'settings', ...others.map((s) => s + 'Tool')])
  $(id).addEventListener(
    'click',
    () => {
      ui('').hidden = true
      ui('Tool').classList.remove('on')
    },
    true,
  )
function controls() {
  ui('Save').disabled = busy || !edits.size || !directory
  ui('Save').textContent = 'Сохранить' + (edits.size ? ' · ' + edits.size : '')
  ui('Undo').disabled = !undo.length
  ui('Redo').disabled = !redo.length
}
async function run(job) {
  if (busy) return
  busy = ui('Work').inert = true
  try {
    await job()
  } catch (e) {
    note(e.message)
    ui('Note').textContent = e.message
  } finally {
    busy = ui('Work').inert = false
    controls()
  }
}
const readDoc = (path, data) => ({
  path,
  ...(path.startsWith('config/text/') ? NpcXml.decodeFile(data) : NpcXml.open(data)),
})
async function documentFor(path) {
  if (!docs.has(path)) docs.set(path, readDoc(path, await source.read(path)))
  return docs.get(path)
}
const base = (p) => p.split('/').pop().slice(0, -4)
function title(p) {
  const id = base(p),
    key = id.replace(/_(16|21|16x9|16x10)$/, '')
  return (names[key] || key) + (id !== key ? ' · широкий' : '')
}
function start() {
  ui('Work').hidden = false
  run(async () => {
    check(directory, 'В настройках выберите папку игры с распакованной gamedata.')
    note('Чтение интерфейса…', null)
    source = new NpcSource(directory)
    const config = await child(directory, 'config', true)
    async function scan(dir, prefix) {
      for await (const h of dir.values()) {
        const path = prefix + '/' + h.name.toLowerCase()
        if (h.kind === 'directory') await scan(h, path)
        else if (path.endsWith('.xml')) source.paths.set(path, path)
      }
    }
    await scan(await child(config, 'ui', true), 'config/ui')
    try {
      await scan(await child(await child(config, 'text', true), 'rus', true), 'config/text/rus')
    } catch (e) {
      if (e.name !== 'NotFoundError') throw e
    }
    const ranks = new Map()
    const extra = [],
      screens = []
    for (const path of source.paths.keys()) {
      if (!path.endsWith('.xml')) continue
      if (path.startsWith('config/text/rus/')) extra.push(path)
      if (!path.startsWith('config/ui/')) continue
      extra.push(path)
    }
    let failed = 0
    // In SoC atlas declarations live alongside windows, including ui_hud.xml.
    await source.pool(extra, async (path) => {
      try {
        if (path.startsWith('config/text/')) {
          translations(await documentFor(path), strings)
          return
        }
        const data = await source.read(path),
          text = decodeConfig(data)
        if (
          path.includes('/textures_descr/') ||
          (/<texture\s+[^>]*\bid\s*=/i.test(text) && /<file_name>|<file\s+name\s*=/i.test(text))
        ) {
          readXml(source.cat, path, text)
          return
        }
        ranks.set(
          path,
          screenRank(
            base(path),
            (
              text
                .replace(/<!--[\s\S]*?-->/g, '')
                .match(/<(?:texture|button|dragdrop_list|frame_window)\b/gi) || []
            ).length,
          ),
        )
        screens.push(path)
        if (groups[0][1].test(base(path))) docs.set(path, readDoc(path, data))
      } catch {
        failed++
      }
    })
    check(screens.length, 'В папке ui не найдены экраны XML.')
    screens.sort((a, b) => ranks.get(a) - ranks.get(b) || a.localeCompare(b))
    for (const [name, re] of groups) {
      const paths = screens.filter((p) => groups.find(([, r]) => r.test(base(p)))[1] === re)
      if (name === hud && paths.length) {
        formats = hudPages(
          paths.filter((p) => !(/maingame_new/.test(p) && paths.some((v) => base(v) === 'maingame'))),
        )
        sections.set(hud, [...formats.keys()])
      } else if (paths.length) sections.set(name, paths)
    }
    const paths = sections.values().next().value
    await show(paths[0])
    note(failed ? 'Не удалось прочитать вспомогательные файлы · ' + failed : '')
  })
}
ui('Kind').onclick = () =>
  questPicker.sections(
    'Разделы интерфейса',
    [...sections].map(([k, v]) => [k, k === hud ? 'Игровой экран · HUD' : k + ' · ' + v.length]),
    page?.kind,
    (k) => run(() => show(sections.get(k)[0])),
  )
ui('File').onclick = () => {
  if (!page) return
  questPicker.sections(
    page.kind === hud ? 'Формат экрана' : 'Экраны · ' + page.kind,
    sections.get(page.kind).map((p) => [p, page.kind === hud ? p : title(p) + ' · ' + base(p) + '.xml']),
    page.path,
    (p) => run(() => show(p)),
  )
}
async function show(path) {
  expanded.clear()
  const kind = [...sections].find(([, v]) => v.includes(path))[0]
  page = { path, kind }
  const combined = kind === hud
  const [w, h] = (combined ? path : /_(16|21|16x9|16x10)\.xml$/.test(path) ? '16:9' : '4:3')
    .split(':')
    .map(Number)
  ratio = w / h
  stage.classList.toggle('hudScene', combined)
  ui('Kind').textContent = (combined ? 'Игровой экран · HUD' : kind) + ' ▾'
  ui('File').hidden = combined && formats.size < 2
  ui('File').textContent = (combined ? path : title(path) === kind ? base(path) + '.xml' : title(path)) + ' ▾'
  ui('File').title = combined ? 'Формат экрана' : path
  ui('Scene').hidden = !combined
  ui('Demo').hidden = false
  ui('Demo').textContent = 'Игровой вид'
  stage.classList.remove('demo')
  ui('Guides').checked = false
  extraMode = false
  ui('Find').value = ''
  current = null
  rows = []
  for (const el of [stage, list, props]) el.replaceChildren()
  ui('Note').textContent = ''
  if (combined) {
    const files = [],
      errors = []
    const pending = new Set(formats.get(path))
    for (const p of pending) {
      try {
        const doc = await documentFor(p)
        files.push(doc)
        for (const m of doc.text
          .replace(/<!--[\s\S]*?-->/g, '')
          .matchAll(/^\s*#include\s*["<]([^">]+\.xml)[">]/gim)) {
          const name = m[1].replaceAll('\\', '/').toLowerCase()
          const paths = [p.slice(0, p.lastIndexOf('/') + 1) + name, 'config/ui/' + name, 'config/' + name]
          const found = paths.find((f) => source.paths.has(f))
          if (!found) {
            errors.push(name)
            continue
          }
          const variant = found.replace(
            /\.xml$/,
            '_' + { '16:9': '16', '16:10': '16x10', '21:9': '21' }[path] + '.xml',
          )
          pending.add(path !== '4:3' && source.paths.has(variant) ? variant : found)
        }
      } catch {
        errors.push(base(p))
      }
    }
    rows = composeHud(files, strings)
    arrange(rows)
    current = rows.find((r) => r.group) || rows.find((r) => r.texture) || rows[0]
    ui('Note').textContent =
      'HUD · ' +
      path +
      ' · ' +
      files.length +
      ' XML · Фон и игровые значения для примера.' +
      (errors.length ? ' Не прочитаны · ' + errors.join(', ') : '')
    build()
    return
  }
  const doc = await documentFor(path)
  rows = layout(doc, strings)
  const screen = base(path).replace(/_(16|21|16x9|16x10)$/, '')
  let shell = ''
  if (screen === 'pda_map') {
    const folder = path.slice(0, path.lastIndexOf('/') + 1)
    const related = [path.replace(/pda_map(?=(_|\.))/i, 'pda'), folder + 'pda.xml'].find(
      (p) => p !== path && source.paths.has(p),
    )
    if (related && !rows.some((r) => r.name === 'background_static')) {
      const frame = layout(await documentFor(related), strings)
      for (const r of frame) r.shell = base(related)
      rows.unshift(...frame)
      shell = base(related) + '.xml + '
    }
  }
  if (['pda_map', 'map', 'global_map', 'pda', 'pda_new'].includes(screen)) {
    const area =
      rows.find((r) => r.name === 'level_frame') ||
      rows.find((r) => r.name === 'map_view') ||
      (screen === 'map' && rows.find((r) => r.name === 'frame_window'))
    if (area) area.worldMap = true
    if (screen === 'global_map') {
      const bg = rows.find((r) => r.name === 'background' && r.texture && !r.geom.width)
      if (bg?.parent && !bg.parent.texture) bg.parent.texture = bg.texture
    }
  }
  arrange(rows)
  ui('Note').textContent =
    shell +
    base(path) +
    '.xml · ' +
    (rows.length
      ? 'Макет 1024 × 768. Игровые эффекты и содержимое из скриптов не отображаются.'
      : 'В файле нет редактируемых элементов.')
  current =
    rows.find((r) => r.group) || rows.find((r) => r.label) || rows.find((r) => r.depth && r.geom.x) || rows[0]
  build()
}
function caption(r) {
  if (r.title) return r.title
  const text = get(r.label)
  return text && /[а-яё]/i.test(text) ? text : names[r.name] || names[r.node.name] || text || r.name
}
function layer(extra) {
  extraMode = extra
  ui('Find').value = ''
  const options = rows.filter((r) => !!r.extra === extra)
  const row = options.find((r) => r.group) || options.find((r) => r.label || r.texture) || options[0]
  if (!row) return
  buttons()
  select(row)
}
ui('Base').onclick = () => layer(false)
ui('Extra').onclick = () => layer(true)
function buttons() {
  for (const [id, extra, label] of [
    ['Base', false, 'Основное'],
    ['Extra', true, 'Дополнительное'],
  ]) {
    const b = ui(id),
      count = rows.filter((r) => !!r.extra === extra).length
    b.textContent = label + ' · ' + count
    b.disabled = !count
    b.setAttribute('aria-pressed', extraMode === extra)
  }
  const search = ui('Find').value.trim().toLowerCase()
  tree(
    list,
    rows.filter((r) => !!r.extra === extraMode),
    current,
    search,
    caption,
    get,
    select,
    expanded,
  )
}
ui('Find').oninput = buttons
function dimensions(r) {
  const g = r.geom
  const parent = r.parent && dimensions(r.parent)
  const x = (parent?.x || 0) + Number(get(g.x)),
    y = (parent?.y || 0) + Number(get(g.y)) + (r.offsetY || 0)
  const w = +get(g.width) || (r.label && parent ? Math.max(1, parent.w - Number(get(g.x))) : 100),
    h = +get(g.height) || 24
  if (r.group) {
    const parts = r.group.map(dimensions)
    const left = Math.min(...parts.map((p) => p.x)),
      top = Math.min(...parts.map((p) => p.y))
    return {
      x: left,
      y: top,
      w: Math.max(...parts.map((p) => p.x + p.w)) - left,
      h: Math.max(...parts.map((p) => p.y + p.h)) - top,
    }
  }
  if (r.center && parent) return { x: parent.x + (parent.w - w) / 2, y: parent.y + (parent.h - h) / 2, w, h }
  if (r.stack != null && parent) {
    const count = r.parent.iconCount || 1
    const size = Math.min(h, parent.h / count - 2)
    const scale = Math.max(0.1, size / h)
    return {
      x: x + (parent.w - w * scale) / 2,
      y: y + parent.h - (r.stack + 1) * (size + 2),
      w: w * scale,
      h: h * scale,
    }
  }
  return { x, y, w, h }
}
function fit() {
  const area = ui('Area'),
    w = Math.min(area.clientWidth, area.clientHeight * ratio)
  stage.style.width = w + 'px'
  stage.style.height = w / ratio + 'px'
}
new ResizeObserver(fit).observe(ui('Area'))
ui('Guides').onchange = () => stage.classList.toggle('guides', ui('Guides').checked)
async function paint(r, box) {
  const src = source,
    id = get(r.texture).trim()
  const parts = textureParts(src.cat.sprites, id, /\svertical\s*=\s*["'](?:1|true)/i.test(r.node.tag))
  const sprite = parts?.cells[0]
  const canvas = document.createElement('canvas')
  const mirror = r.node.children.find((n) => n.name === 'texture')?.tag.match(/mirror\s*=\s*["']([hv])/i)?.[1]
  if (mirror) canvas.style.transform = mirror === 'h' ? 'scaleX(-1)' : 'scaleY(-1)'
  if (parts?.cells.length > 1) {
    const images = await Promise.all(parts.cells.map((s) => src.image(s.name)))
    if (!box.isConnected) return
    if (images.some((i) => !i)) throw Error(id)
    r.retile = () => {
      const { w, h } = dimensions(r)
      if (canvas.width !== Math.round(w) || canvas.height !== Math.round(h))
        drawParts(canvas, parts, images, w, h)
    }
    canvas.width = 0
    r.retile()
    box.prepend(canvas)
    return
  }
  const image = await src.image((sprite?.name || id).replace(/^textures[\\/]/i, ''))
  if (!box.isConnected) return
  if (!image) throw Error(id)
  const tex = r.node.children.find((n) => n.name === 'texture')
  const crop = ['x', 'y', 'width', 'height'].map((k) =>
    Number(tex?.tag.match(new RegExp('\\s' + k + '\\s*=\\s*["\x27]([0-9.]+)'))?.[1] || 0),
  )
  const [x, y, w, h] = sprite?.rect || (crop[2] && crop[3] ? crop : [0, 0, image.width, image.height])
  if (!(w > 0 && h > 0 && w * h <= 16777216)) return
  canvas.width = w
  canvas.height = h
  if (sprite && !r.path && !r.bar) {
    r.retile = () => {
      const d = dimensions(r)
      const natural =
        get(r.style?.stretch) === '0' || (!get(r.style?.stretch) && w * 2 < d.w && h <= d.h * 1.6)
      canvas.style.width = natural ? (Math.min(w, d.w) * 100) / d.w + '%' : '100%'
      canvas.style.height = natural ? (Math.min(h, d.h) * 100) / d.h + '%' : '100%'
      canvas.style.justifySelf = natural ? 'start' : 'center'
      canvas.style.objectFit = natural ? 'contain' : 'fill'
    }
    r.retile()
  }
  canvas.getContext('2d').drawImage(image, x, y, w, h, 0, 0, w, h)
  box.prepend(canvas)
}
ui('Demo').onclick = () => {
  const demo = stage.classList.toggle('demo')
  ui('Demo').textContent = demo ? 'Редактировать' : 'Игровой вид'
}
ui('Scene').onclick = () => {
  stage.classList.toggle('blueprint')
  ui('Scene').textContent = stage.classList.contains('blueprint') ? 'Показать фон' : 'Скрыть фон'
}
ui('Expand').onclick = () => {
  const large = ui('Work').classList.toggle('expanded')
  ui('Expand').textContent = large ? 'Вернуть панели' : 'На весь экран'
}
async function paintWorld(src, box) {
  let texture
  try {
    const cat = { sections: new Map() }
    readLtx(cat, decodeConfig(await src.read('config/game_maps_single.ltx')))
    texture = settingsFor(cat, 'global_map').texture
  } catch {}
  for (const name of new Set([texture, 'ui/ui_global_map', 'ui/ui_global_map_small'].filter(Boolean))) {
    const image = await src.image(name.replace(/^textures[\\/]/i, ''))
    if (!box.isConnected) return
    if (!image) continue
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    canvas.getContext('2d').drawImage(image, 0, 0)
    canvas.style.objectFit = 'cover'
    box.prepend(canvas)
    return
  }
  if (box.isConnected) lv(box, 'small', 'Карта недоступна · ' + (texture || 'ui/ui_global_map') + '.dds')
}
async function paintMap(src, box) {
  try {
    const dir = await child(await child(src.root, 'textures', true), 'map', true)
    const keys = []
    for await (const key of dir.keys()) if (/^map_.*\.dds$/i.test(key)) keys.push(key)
    const name = keys.find((k) => /l01_escape|zaton|marsh/i.test(k)) || keys[0]
    if (!name) return
    const map = await src.image('map/' + name)
    if (!map || !box.isConnected) return
    const c = lv(box, 'canvas')
    c.width = c.height = 384
    const size = Math.min(map.width, map.height) / 3
    c.getContext('2d').drawImage(
      map,
      (map.width - size) / 2,
      (map.height - size) / 2,
      size,
      size,
      0,
      0,
      384,
      384,
    )
  } catch {
    /* Some game installations keep maps in DB archives. */
  }
}
async function paintWeapon(src, box) {
  try {
    const cat = { sections: new Map() }
    readLtx(cat, decodeConfig(await src.read('config/weapons/w_ak74.ltx')))
    const cfg = settingsFor(cat, 'wpn_ak74')
    const img = await src.image(cfg.icons_texture || 'ui/ui_icon_equipment')
    if (!img || !box.isConnected || !cfg.inv_grid_width) return
    const c = lv(box, 'canvas')
    c.width = 50 * cfg.inv_grid_width
    c.height = 50 * (cfg.inv_grid_height || 1)
    c.getContext('2d').drawImage(img, -50 * cfg.inv_grid_x, -50 * cfg.inv_grid_y)
  } catch {
    /* No reference weapon in this mod. */
  }
}
function build() {
  stage.replaceChildren()
  if (!current || !!current.extra !== extraMode) {
    current =
      rows.find((r) => !!r.extra === extraMode && (r.group || r.label)) ||
      rows.find((r) => !!r.extra === extraMode) ||
      rows[0]
    extraMode = !!current?.extra
  }
  ui('Guides').onchange()
  for (const r of rows) {
    const menu = r.node.name === 'btn' && r.label && !r.geom.x
    if (!menu && !Object.keys(r.geom).length) continue
    r.menu = menu
    const b = (r.box = lv(stage, 'div', '', 'ifBox'))
    if (menu) b.classList.add('ifMenu')
    if (r.group) b.classList.add('group')
    if (r.path && r.node.name === 'level_frame') b.classList.add('radar')
    if (r.worldMap) paintWorld(source, b)
    if (r.name === 'main_map_frame') b.style.zIndex = '0'
    if (
      r.name === 'map_header_frame_line' ||
      r.parent?.name === 'map_header_frame_line' ||
      r.parent?.name === 'tool_bar'
    )
      b.style.zIndex = '2'
    r.missing = false
    r.retile = null
    if (r.texture)
      paint(r, b).catch(() => {
        if (!b.isConnected) return
        r.missing = true
        b.classList.add('unresolved')
        r.button?.classList.add('unresolved')
      })
    if (r.bar) b.classList.add('hudBar')
    if (r.path && r.name === 'static_ammo') b.classList.add('hudAmmo')
    if (r.path && r.name === 'level_frame') paintMap(source, b)
    if (r.path && r.name === 'static_wpn_icon') paintWeapon(source, b)
    if (
      r.path &&
      !r.texture &&
      !r.label &&
      !r.group &&
      !['level_frame', 'static_wpn_icon', 'static_ammo', 'dist_text'].includes(r.name)
    )
      b.classList.add('hudEmpty')
    r.span = lv(b, 'span')
    if (!r.group && r.geom.width && r.geom.height) lv(b, 'i')
    b.onpointerdown = (e) => begin(e, r)
  }
  buttons()
  properties()
  render()
  fit()
}
function render() {
  const region = rows.find((r) => r.name === 'buttons_region')
  const menu = current?.style?.btn_height
    ? current.node
    : (current?.menu ? current : rows.find((r) => r.menu))?.owner
  const buttonHeight = +get(rows.find((r) => r.node === menu)?.style?.btn_height) || 30
  let index = 0
  for (const r of rows) {
    if (!r.box) continue
    let { x, y, w, h } = dimensions(r)
    if (r.menu) {
      const group = r.owner
      r.box.hidden = group !== menu
      if (r.box.hidden) continue
      const rect = region ? dimensions(region) : { x: 80, y: 240, w: 260 }
      x = rect.x
      y = rect.y + index++ * buttonHeight
      w = rect.w
      h = buttonHeight
    }
    r.box.hidden =
      !visible(r, current) ||
      (!!r.group && current !== r) ||
      (r.pose &&
        r !==
          (current?.pose
            ? current
            : rows.find((q) => q.pose && q.name === 'state_normal') || rows.find((q) => q.pose)))
    if (r.box.hidden) continue
    r.retile?.()
    r.box.classList.toggle('on', r === current)
    r.box.classList.toggle('ifExtra', !!r.extra)
    Object.assign(r.box.style, {
      left: x / 10.24 + '%',
      top: y / 7.68 + '%',
      width: w / 10.24 + '%',
      height: h / 7.68 + '%',
    })
    r.span.textContent =
      (r.path && { static_ammo: '30 / 90', static_pda_online: '3', dist_text: '125 м' }[r.name]) ||
      get(r.label)
    r.box.title = caption(r)
    const style = r.style
    if (style?.cell_width && style.cell_height) {
      r.box.classList.add('ifCells')
      r.box.style.backgroundSize =
        (+get(style.cell_width) * 100) / w + '% ' + (+get(style.cell_height) * 100) / h + '%'
    }
    if (style?.r && style.g && style.b)
      r.span.style.color = 'rgb(' + ['r', 'g', 'b'].map((k) => get(style[k])).join(',') + ')'
    if (style?.a) r.span.style.opacity = String(+get(style.a) / 255)
    r.span.style.justifySelf = r.label && !r.menu && !/btn|button/.test(r.node.name) ? 'start' : 'center'
    if (r.label && !r.path && !r.menu)
      r.span.style.alignSelf = /btn|button/.test(r.node.name) ? 'center' : 'start'
    if (style?.align)
      r.span.style.justifySelf = { l: 'start', r: 'end', c: 'center' }[get(style.align)] || 'center'
    const fontSize = get(style?.font).match(/(\d{2})$/)
    if (fontSize) r.span.style.fontSize = (Number(fontSize[1]) * (r.path ? 1 : 0.84)) / 10.24 + 'cqw'
  }
}

function select(r) {
  current?.button?.classList.remove('on')
  current = r
  if (extraMode !== !!r.extra) {
    extraMode = !!r.extra
    ui('Find').value = ''
    buttons()
  }
  stage.classList.remove('demo')
  ui('Demo').textContent = 'Игровой вид'
  if (!r.button?.isConnected) {
    ui('Find').value = ''
    buttons()
  }
  if (r.button?.parentElement) r.button.parentElement.open = true
  r.button?.classList.add('on')
  if (r.button?.isConnected) r.button.scrollIntoView({ block: 'nearest' })
  properties()
  render()
}
function change(pairs, record = true) {
  const batch = []
  for (const [f, value] of pairs) {
    const old = get(f)
    if (old === value) continue
    batch.push({ f, old, value })
    if (value === f.value) edits.delete(f.key)
    else edits.set(f.key, { field: f, value })
  }
  if (record && batch.length) {
    undo.push({ batch, path: page.path })
    redo.length = 0
  }
  controls()
  render()
}
function history(from, to) {
  const entry = from.pop()
  if (!entry) return
  to.push(entry)
  change(
    entry.batch.map((e) => [e.f, from === undo ? e.old : e.value]),
    false,
  )
  if (page.path !== entry.path) run(() => show(entry.path))
  else build()
}
ui('Undo').onclick = () => history(undo, redo)
ui('Redo').onclick = () => history(redo, undo)
props.oninput = () => {
  ui('Save').disabled = false
}
function properties() {
  props.replaceChildren()
  const r = current
  if (!r) return
  lv(props, 'strong', caption(r))
  if (r.extra) lv(props, 'small', 'Показан только выбранный дополнительный элемент и его составные части.')
  lv(
    props,
    'small',
    r.name + (r.shell ? ' · ' + r.shell + '.xml' : r.path ? ' · ' + base(r.path) + '.xml' : ''),
  )
  const fields = lv(props, 'div', '', 'ifNumbers')
  for (const [key, f] of Object.entries(r.geom)) {
    if (r.group && key !== 'x' && key !== 'y') continue
    const input = lv(lv(fields, 'label', axes[key]), 'input')
    input.type = 'number'
    input.step = 'any'
    input.value = get(f)
    input.dataset.axis = key
    input.onchange = () => {
      if (
        !Number.isFinite(input.valueAsNumber) ||
        Math.abs(input.valueAsNumber) > 65535 ||
        (['width', 'height'].includes(key) && input.valueAsNumber <= 0)
      ) {
        input.value = get(f)
        return
      }
      change(move(r, key, input.valueAsNumber, get))
    }
  }
  if (r.group) lv(props, 'small', 'Перетащите рамку, чтобы переместить карту и компас вместе.')
  if (r.label) {
    const input = lv(lv(props, 'label', 'Подпись'), 'textarea')
    input.rows = 4
    input.value = get(r.label)
    input.onchange = () => {
      if (!input.value.trim()) {
        input.value = get(r.label)
        controls()
        return
      }
      change([[r.label, input.value]])
      buttons()
      props.firstChild.textContent = caption(r)
    }
    if (r.localized)
      lv(props, 'small', 'Общая строка «' + r.ref + '». Изменится везде, где используется этот ключ.')
    else if (/^[\w.-]+$/.test(r.ref))
      lv(props, 'small', 'Перевод не найден. Поле содержит исходное значение из XML.')
  }
  if (r.localized && !r.label)
    lv(props, 'small', 'Ключ встречается в нескольких таблицах. Правка текста заблокирована.')
  const style = r.style || {}
  const grid = lv(props, 'div', '', 'ifNumbers')
  for (const [key, title] of Object.entries({
    btn_height: 'Высота пункта',
    cell_width: 'Ширина ячейки',
    cell_height: 'Высота ячейки',
    cols_num: 'Столбцы',
    rows_num: 'Строки',
  })) {
    if (!style[key]) continue
    const input = lv(lv(grid, 'label', title), 'input')
    input.type = 'number'
    input.min = 1
    input.max = key.endsWith('_num') ? 256 : 2048
    input.value = get(style[key])
    input.onchange = () => {
      if (input.value && input.checkValidity()) change([[style[key], input.value]])
      else input.value = get(style[key])
    }
  }
  if (style.stretch && ['0', '1'].includes(get(style.stretch))) {
    const label = lv(props, 'label', 'Растянуть текстуру')
    const toggle = lv(label, 'input')
    toggle.type = 'checkbox'
    toggle.checked = get(style.stretch) === '1'
    toggle.onchange = () => change([[style.stretch, toggle.checked ? '1' : '0']])
  }
  if (style.r && style.g && style.b) {
    const color = lv(lv(props, 'label', 'Цвет текста'), 'input')
    color.type = 'color'
    const rgb = ['r', 'g', 'b'].map((k) => style[k])
    color.value = '#' + rgb.map((f) => Number(get(f)).toString(16).padStart(2, '0')).join('')
    color.onchange = () =>
      change(rgb.map((f, i) => [f, String(parseInt(color.value.slice(1 + i * 2, 3 + i * 2), 16))]))
  }
  if (style.a) {
    const opacity = lv(lv(props, 'label', 'Непрозрачность'), 'input')
    opacity.type = 'range'
    opacity.max = 255
    opacity.value = get(style.a)
    opacity.onchange = () => change([[style.a, opacity.value]])
  }
  if (style.align && ['l', 'c', 'r'].includes(get(style.align))) {
    const bar = lv(props, 'div', '', 'ifAlign')
    for (const [k, title] of [
      ['l', 'Слева'],
      ['c', 'Центр'],
      ['r', 'Справа'],
    ]) {
      const b = lvButton(bar, title, () => {
        change([[style.align, k]])
        properties()
      })
      b.classList.toggle('on', get(style.align) === k)
    }
  }
  if (r.texture) {
    lv(props, 'small', 'Текстура · ' + get(r.texture))
    if (source.cat.sprites.size)
      lvButton(props, 'Сменить текстуру', () =>
        atlas(
          source,
          get(r.texture),
          (id) => {
            change([[r.texture, id]])
            build()
          },
          page.kind === hud,
        ),
      )
  }
}
function begin(e, r) {
  if (e.button !== 0 || drag) return
  e.preventDefault()
  document.activeElement?.blur()
  if (
    r.path &&
    current !== r &&
    ['level_frame', 'background', 'compass', 'center'].includes(r.name) &&
    /zone_map|mini_?map/.test(r.path)
  ) {
    r = rows.find((item) => item.group && item.path === r.path) || r
  }
  select(r)
  const resize = !r.group && e.target.tagName === 'I'
  const keys = (resize ? ['width', 'height'] : ['x', 'y']).filter((k) => r.geom[k])
  if (!keys.length) return
  const rect = stage.getBoundingClientRect()
  const old = new Map()
  for (const part of r.group || [r]) for (const key of keys) old.set(part.geom[key], get(part.geom[key]))
  drag = { r, keys, old, rect, resize, x: e.clientX, y: e.clientY }
  stage.setPointerCapture(e.pointerId)
}
stage.onpointermove = (e) => {
  if (!drag) return
  const { r, keys, old, rect, resize, x, y } = drag
  const step = ui('Snap').checked ? 8 : 1
  const pairs = []
  for (const key of keys) {
    const dx = key === 'x' || key === 'width'
    const delta = dx ? ((e.clientX - x) * 1024) / rect.width : ((e.clientY - y) * 768) / rect.height
    for (const part of r.group || [r]) {
      const f = part.geom[key],
        v = +old.get(f) + Math.round(delta / step) * step
      pairs.push([f, String(resize ? Math.max(1, v) : v)])
    }
  }
  change(pairs, false)
  for (const input of props.querySelectorAll('[data-axis]')) input.value = get(r.geom[input.dataset.axis])
}
function end(cancel) {
  if (!drag) return
  const before = [...drag.old],
    after = before.map(([f]) => [f, get(f)])
  drag = null
  change(before, false)
  if (!cancel) change(after)
  else properties()
}
stage.onpointerup = () => end(false)
stage.onlostpointercapture = () => end(true)
ui('Save').onclick = () =>
  run(async () => {
    check(
      !compiling && ![...gamedata.editors].some((e) => e !== editor && e.busy?.()),
      'Дождитесь завершения операции в другом редакторе.',
    )
    check(directory && source.root === directory, 'Папка игры изменилась. Откройте редактор заново.')
    const plan = { writes: new Map(), before: new Map() }
    for (const file of new Set([...edits.values()].map((e) => e.field.file))) {
      const data = NpcXml.encode(patch(file, edits), file.encoding)
      readDoc(file.path, data)
      plan.writes.set(file.path, data)
      plan.before.set(file.path, file.bytes)
    }
    if (
      !plan.writes.size ||
      !(await compassPrompt(
        'Сохранить изменения интерфейса? Файлов · ' + plan.writes.size + '. Рядом будут созданы копии .bak.',
        'Сохранить',
      ))
    )
      return
    await allow(directory, 'readwrite')
    await LevelImport.commit(directory, plan, (s, n, total) => note(s, (100 * n) / total))
    const path = page.path
    for (const [p, data] of plan.writes) docs.set(p, readDoc(p, data))
    strings.clear()
    for (const [p, doc] of docs) if (p.startsWith('config/text/')) translations(doc, strings)
    edits.clear()
    undo.length = redo.length = 0
    await show(path)
    note('Интерфейс сохранён. Изменено файлов · ' + plan.writes.size)
  })
