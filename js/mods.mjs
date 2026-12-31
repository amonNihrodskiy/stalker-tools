import { folder, catalog, icon, prepare } from './mod-transfer.mjs?v=138'
let src,
  dst,
  category,
  plan,
  busy = false,
  active = '',
  selected
const status = (text) => operation(text, undefined, 'mods')
const progress = (text, done, total) => operation(text, total ? (100 * done) / total : null, 'mods')
const details = $('modsDetails')
const reason = $('modsReason')
function clear() {
  plan = selected = null
  reason.textContent = ''
  details.replaceChildren()
  $('modsApply').disabled = true
}
function reset() {
  src = dst = null
  active = category = ''
  clear()
  $('modsPick').textContent = 'Выбрать мод'
  $('modsSearch').value = ''
  $('modsCategories').replaceChildren()
  $('modsList').replaceChildren()
  $('modsCount').textContent = 'Содержимое'
  $('modsWork').hidden = true
  $('modsIntro').hidden = false
  status('')
}
const editor = { name: 'Другие gamedata', busy: () => busy, dirty: () => false, reset }
gamedata.register(editor)
const open = editorLanding(
  'mods',
  () => {
    if (!$('modsWork').hidden) return
    $('modsWork').hidden = false
    pick()
  },
  editor,
)
const other = ['talk', 'quest', 'npc', 'gear', 'fac', 'mut', 'db']
$('modsTool').onclick = () => {
  for (const id of other) {
    $(id).hidden = true
    $(id + 'Tool').classList.remove('on')
  }
  open()
}
for (const id of ['work', 'settings', ...other.map((v) => v + 'Tool')])
  $(id).addEventListener(
    'click',
    () => {
      $('mods').hidden = true
      $('modsTool').classList.remove('on')
    },
    true,
  )
for (const [id, profile] of Object.entries(gameProfiles)) {
  const key = gameKey('mods', id),
    card = lv($('modFolders'), 'div', '', 'gameFolder'),
    info = lv(card, 'div')
  lv(info, 'strong', profile.title)
  const note = lv(info, 'small', 'Папка не выбрана')
  const button = lvButton(card, 'Выбрать папку', async () => {
    try {
      if (busy) throw Error('Дождитесь завершения переноса.')
      const dir = await window.showDirectoryPicker({ id: 'mods-' + id, mode: 'read' })
      await remember(dir, key)
      note.textContent = dir.name
      if (id === gameId) reset()
    } catch (e) {
      if (e.name !== 'AbortError') note.textContent = e.message
    }
  })
  button.id = 'modsFolder-' + id
  button.disabled = !supported
  button.setAttribute('aria-label', 'Папка модов · ' + profile.title)
  remember(null, key)
    .then((h) => {
      if (h) note.textContent = h.name
    })
    .catch(() => {})
}
async function run(job) {
  if (busy) return
  busy = true
  $('modsWork').inert = true
  $('modsApply').disabled = true
  try {
    await job()
  } catch (e) {
    plan = dst = null
    if (selected) {
      reason.textContent = e.message
    }
    status(e.message)
  } finally {
    busy = false
    $('modsWork').inert = false
    $('modsApply').disabled = !plan?.writes?.size
  }
}
function pick(refresh = false) {
  return run(async () => {
    const root = await remember(null, gameKey('mods'))
    if (!root) {
      status('Укажите общую папку модов для игры «' + gameProfiles[gameId].title + '».')
      details.replaceChildren()
      lvButton(details, 'Открыть настройки', () => $('settings').click())
      return
    }
    check(directory, 'Выберите в настройках папку игры с распакованной gamedata.')
    await allow(root, 'read')
    await allow(directory, 'read')
    const mods = new Map()
    for await (const h of root.values()) {
      if (h.kind !== 'directory') continue
      const dir = (await folder(h, 'gamedata')) || h
      if ((await directory.resolve(dir)) !== null || (await dir.resolve(directory)) !== null) continue
      if ((await folder(dir, gameProfiles[gameId].config)) || (await folder(dir, 'levels')))
        mods.set(h.name, dir)
    }
    check(
      mods.size,
      'В папке «' + root.name + '» нет модов с ' + gameProfiles[gameId].config + ' или levels.',
    )
    const load = async (name) => {
      clear()
      src = dst = null
      active = name
      $('modsPick').textContent = 'Мод · ' + name + ' ▾'
      $('modsSearch').value = ''
      $('modsCategories').replaceChildren()
      $('modsList').replaceChildren()
      src = await catalog(mods.get(name), progress)
      check(src.rows.length, 'В этом моде нет доступных объектов.')
      const groups = new Map()
      for (const { category: k } of src.rows) groups.set(k, (groups.get(k) || 0) + 1)
      src.rows.sort((a, b) => a.name.localeCompare(b.name, 'ru'))
      for (const [key, n] of [...groups].sort(([a], [b]) => a.localeCompare(b, 'ru'))) {
        const b = lvButton($('modsCategories'), key, () => {
          category = key
          for (const node of b.parentNode.children) node.classList.toggle('on', node === b)
          $('modsSearch').value = ''
          draw()
        })
        lv(b, 'span', n)
      }
      $('modsCategories').firstChild.click()
    }
    if (refresh && mods.has(active)) return load(active)
    status('Выберите мод из папки «' + root.name + '».')
    questPicker.sections(
      'Выберите мод',
      [...mods.keys()].sort().map((s) => [s, s]),
      active,
      (n) => run(() => load(n)),
    )
  })
}
function draw() {
  clear()
  status('Выберите объект для проверки зависимостей.')
  const q = $('modsSearch').value.trim().toLowerCase(),
    list = $('modsList')
  list.replaceChildren()
  if (!src) return
  const rows = src.rows.filter(
    (r) => r.category === category && (r.name + ' ' + r.id).toLowerCase().includes(q),
  )
  $('modsCount').textContent = category + ' · ' + rows.length
  if (!rows.length) lv(list, 'p', 'Совпадений нет')
  for (const row of rows) {
    const b = lvButton(list, '', () =>
      run(async () => {
        clear()
        selected = row
        reason.textContent = 'Проверка возможности переноса…'
        list.querySelector('.on')?.classList.remove('on')
        b.classList.add('on')
        lv(details, 'strong', row.name)
        lv(details, 'small', row.p + ' · ' + row.id)
        const desc = src.strings.get(row.cfg?.description)
        if (desc) lv(details, 'p', desc.replaceAll('\\n', ' '))
        if (!row.level) dst ??= await catalog(directory, progress)
        plan = await prepare(src, row, dst, progress)
        check(plan?.writes?.size, 'Нет файлов для переноса.')
        reason.textContent = ''
        if (plan.functions?.length) {
          lv(details, 'p', 'Скрипты · ' + plan.functions.length, 'modWarnings')
          for (const name of plan.functions) lv(details, 'small', name)
        }
        if (plan.warnings?.length)
          lv(
            details,
            'p',
            'Перед переносом проверьте предупреждения · ' + plan.warnings.length,
            'modWarnings',
          )
        if (plan.sections) lv(details, 'p', 'Секции · ' + plan.sections.join(', '))
        for (const s of plan.warnings || []) lv(details, 'p', '⚠ ' + s)
        for (const s of plan.kept || []) lv(details, 'small', 'Оставить местный · ' + s)
        lv(details, 'strong', 'Файлы · ' + plan.writes.size)
        for (const p of plan.writes.keys())
          lv(
            details,
            'small',
            (plan.before.has(p) ? 'Обновить · ' : 'Добавить · ') +
              p.replace(/^config\//, gameProfiles[gameId].config + '/'),
          )
        details.scrollTop = 0
        status(
          'Назначение · ' +
            gameProfiles[gameId].title +
            ' / gamedata. Для обновляемых файлов будут созданы копии .bak.',
        )
      }),
    )
    const label = lv(b, 'span', row.name)
    lv(label, 'small', row.id)
    if (row.cfg?.inv_grid_x != null)
      icon(src, row.cfg)
        .then((pic) => {
          if (pic && b.isConnected) b.append(pic)
        })
        .catch(() => {})
  }
}
$('modsSearch').oninput = draw
$('modsPick').onclick = () => pick()
$('modsRefresh').onclick = () => pick(true)
$('modsApply').onclick = () =>
  run(async () => {
    if (!plan?.writes?.size) return
    const target = directory
    if (
      !(await compassPrompt(
        'Перенести «' +
          selected.name +
          '» из «' +
          active +
          '» в gamedata игры «' +
          gameProfiles[gameId].title +
          '»? Файлов · ' +
          plan.writes.size +
          '. Обновлений · ' +
          plan.before.size +
          (plan.functions?.length
            ? '. В игру будет добавлен код Lua. Переносите скрипты только из доверенного мода'
            : '') +
          (plan.warnings?.length
            ? '. Предупреждений · ' + plan.warnings.length + '. Проверьте их перед записью.'
            : '.'),
        'Перенести',
      ))
    )
      return
    await allow(target, 'readwrite')
    check(
      target === directory &&
        !compiling &&
        ![...gamedata.editors].some((e) => e !== editor && (e.dirty?.() || e.busy?.())),
      'Сохраните изменения и завершите работу в других редакторах.',
    )
    const count = plan.writes.size
    dst = null
    const shell = document.querySelector('.shell')
    shell.inert = true
    try {
      await LevelImport.commit(target, plan, progress)
    } finally {
      shell.inert = false
    }
    for (const e of gamedata.editors) if (e !== editor) e.reset()
    plan = null
    reason.textContent = 'Объект уже перенесён.'
    status('Перенесено · ' + selected.name + ' · файлов записано ' + count + '. Исходный мод сохранён.')
  })
