import { layout, move, patch, translations } from './interface-xml.mjs'
const ui = (k) => $('iface' + k)
const stage = ui('Stage'),
  list = ui('Rows'),
  props = ui('Props')
const groups = [
  ['Игровой экран', /zone_map|minimap|mini_map|maingame|main_game|hud|crosshair|indicators/],
  ['Инвентарь', /inventory|actor_menu|actor_item|item_|equipment|outfit|upgrade|loot|car_body/],
  ['Главное меню', /ui_mm|main_menu|options|load_game|save_game|start_game|credits|menu_main/],
  ['Диалоги', /talk|dialog|message_box|conversation/],
  ['Торговля', /trade|buy_menu|shop/],
  ['КПК и карта', /pda|map|task|diary|encyclopedia|journal|ranking|contacts/],
  ['Прочее', /.*/],
]
const names = {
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
  wide = false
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
  for (const m of [docs, strings, sections, edits]) m.clear()
  undo.length = redo.length = 0
  for (const el of [stage, list, props]) el.replaceChildren()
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
    const extra = [],
      screens = []
    for (const path of source.paths.keys()) {
      if (!path.endsWith('.xml')) continue
      if (path.startsWith('config/text/rus/')) extra.push(path)
      if (!path.startsWith('config/ui/')) continue
      if (path.includes('/textures_descr/') || /^(ui_icon|ui_npc_unique|ui_textures)/.test(base(path)))
        extra.push(path)
      else screens.push(path)
    }
    check(screens.length, 'В папке ui не найдены экраны XML.')
    let failed = 0
    await source.pool(extra, async (path) => {
      try {
        if (path.startsWith('config/text/')) translations(await documentFor(path), strings)
        else readXml(source.cat, path, decodeConfig(await source.read(path)))
      } catch {
        failed++
      }
    })
    const priority = (p) =>
      ['zone_map', 'maingame', 'inventory_new', 'actor_menu', 'ui_mm_main', 'talk'].includes(base(p)) ? 0 : 1
    screens.sort((a, b) => priority(a) - priority(b) || a.localeCompare(b))
    for (const [name, re] of groups) {
      const paths = screens.filter((p) => groups.find(([, r]) => r.test(base(p)))[1] === re)
      if (paths.length) sections.set(name, paths)
    }
    const paths = sections.values().next().value
    await show(paths.find((p) => base(p) === 'zone_map') || paths[0])
    note(failed ? 'Не удалось прочитать вспомогательные файлы · ' + failed : '')
  })
}
ui('Kind').onclick = () =>
  questPicker.sections(
    'Разделы интерфейса',
    [...sections].map(([k, v]) => [k, k + ' · ' + v.length]),
    page?.kind,
    (k) => run(() => show(sections.get(k)[0])),
  )
ui('File').onclick = () => {
  if (!page) return
  questPicker.sections(
    'Экраны · ' + page.kind,
    sections.get(page.kind).map((p) => [p, title(p) + ' · ' + base(p) + '.xml']),
    page.path,
    (p) => run(() => show(p)),
  )
}
async function show(path) {
  const kind = [...sections].find(([, v]) => v.includes(path))[0]
  page = { path, kind }
  wide = /_(16|21|16x9|16x10)\.xml$/.test(path)
  ui('Kind').textContent = kind + ' ▾'
  ui('File').textContent = (title(path) === kind ? base(path) + '.xml' : title(path)) + ' ▾'
  ui('File').title = path
  ui('Find').value = ''
  current = null
  rows = []
  for (const el of [stage, list, props]) el.replaceChildren()
  ui('Note').textContent = ''
  const doc = await documentFor(path)
  rows = layout(doc, strings)
  ui('Note').textContent =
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
  const text = get(r.label)
  return text && /[а-яё]/i.test(text) ? text : names[r.name] || names[r.node.name] || text || r.name
}
function buttons() {
  const search = ui('Find').value.trim().toLowerCase()
  list.replaceChildren()
  for (const r of rows) {
    if (![caption(r), r.name, r.ref, get(r.texture)].join(' ').toLowerCase().includes(search)) continue
    const b = lvButton(list, caption(r), () => select(r))
    r.button = b
    b.classList.toggle('on', r === current)
    b.style.paddingLeft = 8 + Math.min(4, r.depth) * 9 + 'px'
    lv(b, 'small', r.name + (r.ref && r.localized ? ' · ' + r.ref : ''))
  }
  if (!list.children.length) lv(list, 'small', 'Ничего не найдено')
}
ui('Find').oninput = buttons
function dimensions(r) {
  const g = r.geom
  const parent = r.parent && dimensions(r.parent)
  const x = (parent?.x || 0) + Number(get(g.x)),
    y = (parent?.y || 0) + Number(get(g.y))
  const w = +get(g.width) || 100,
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
  return { x, y, w, h }
}
function fit() {
  const area = ui('Area'),
    ratio = wide ? 16 / 9 : 4 / 3,
    w = Math.min(area.clientWidth, area.clientHeight * ratio)
  stage.style.width = w + 'px'
  stage.style.height = w / ratio + 'px'
}
new ResizeObserver(fit).observe(ui('Area'))
ui('Guides').onchange = () => stage.classList.toggle('guides', ui('Guides').checked)
async function paint(r, box) {
  const sprite = source.cat.sprites.get(get(r.texture).toLowerCase())
  const image = await source.image(sprite?.name || get(r.texture))
  if (!image || !box.isConnected) return
  const [x, y, w, h] = sprite?.rect || [0, 0, image.width, image.height]
  if (!(w > 0 && h > 0 && w * h <= 16777216)) return
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d').drawImage(image, x, y, w, h, 0, 0, w, h)
  box.prepend(canvas)
}
function build() {
  stage.replaceChildren()
  ui('Guides').onchange()
  for (const r of rows) {
    const menu = r.node.name === 'btn' && r.label && !r.geom.x
    if (!menu && !Object.keys(r.geom).length) continue
    r.menu = menu
    const b = (r.box = lv(stage, 'div', '', 'ifBox'))
    if (menu) b.classList.add('ifMenu')
    if (r.group) b.classList.add('group')
    if (r.node.name === 'level_frame') b.classList.add('radar')
    if (r.texture) paint(r, b)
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
    r.box.hidden = !!r.group && current !== r
    r.box.classList.toggle('on', r === current)
    Object.assign(r.box.style, {
      left: x / 10.24 + '%',
      top: y / 7.68 + '%',
      width: w / 10.24 + '%',
      height: h / 7.68 + '%',
    })
    r.span.textContent =
      get(r.label) ||
      (!r.texture && w >= 85 && h >= 16 && !r.group && r.name !== 'level_frame' && r === current
        ? caption(r)
        : '')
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
    if (style?.align)
      r.span.style.justifySelf = { l: 'start', r: 'end', c: 'center' }[get(style.align)] || 'center'
    const fontSize = get(style?.font).match(/(\d{2})$/)
    if (fontSize) r.span.style.fontSize = Number(fontSize[1]) / 10.24 + 'cqw'
  }
}

function select(r) {
  current?.button?.classList.remove('on')
  current = r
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
  lv(props, 'small', r.name)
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
        questPicker.sections(
          'Текстуры интерфейса',
          [...source.cat.sprites].map(([key, s]) => [key, s.id]),
          get(r.texture).toLowerCase(),
          (k) => {
            change([[r.texture, source.cat.sprites.get(k).id]])
            build()
          },
        ),
      )
  }
}
function begin(e, r) {
  if (e.button !== 0 || drag) return
  e.preventDefault()
  document.activeElement?.blur()
  select(r)
  const resize = e.target.tagName === 'I'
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
