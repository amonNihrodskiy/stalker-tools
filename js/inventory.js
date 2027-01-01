// Read a preview only. Keep comments, conditions and community in the original editor.
function inventoryItems(key, text) {
  const stacks = new Map()
  function add(id, count = 1) {
    if (!/^[\w.-]+$/.test(id) || /^\d+$/.test(id) || !Number.isSafeInteger(count) || count < 1) return
    stacks.set(id, (stacks.get(id) || 0) + count)
  }
  for (const raw of text.split('\n')) {
    const line = raw
      .split(/;|\/\//)[0]
      .trim()
      .toLowerCase()
    if (key === 'drop_box') {
      const items = line.match(/^items\s*=\s*(.*)$/)
      if (!items) continue
      const parts = items[1].split(',').map((s) => s.trim())
      for (let i = 0; i < parts.length; i++) {
        const id = parts[i]
        add(id, /^\d+$/.test(parts[i + 1]) ? Number(parts[++i]) : 1)
      }
    } else {
      const match = line.match(/^([\w.-]+)(?:\s*=\s*(\d+)?(?:\s*,.*)?)?$/)
      if (match) add(match[1], Number(match[2] ?? 1))
    }
  }
  return stacks
}
function inventoryPanel(input, key, label, initial) {
  const editor = input.parentElement
  const panel = document.createElement('section')
  panel.className = 'inventory'
  editor.replaceWith(panel)
  editor.firstChild.textContent = 'Секция LTX'
  const heading = document.createElement('div')
  heading.className = 'row spread'
  const title = document.createElement('strong')
  title.textContent = label
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.textContent = 'Изменить LTX'
  heading.append(title, toggle)
  const grid = document.createElement('div')
  grid.className = 'inventoryGrid'
  const info = document.createElement('div')
  info.className = 'inventoryInfo'
  const picker = inventoryPicker(change)
  panel.append(heading, grid, info, picker, editor)
  input.value = initial
  if (key === 'drop_box') mountBoxLoot(panel, input, grid, info, picker)
  function change(cls, amount) {
    clearTimeout(timer)
    input.value = changeStack(key, input.value, cls, amount)
    input.dispatchEvent(new Event('change', { bubbles: true }))
    render()
  }
  const resize = new ResizeObserver(() => compactGrid(grid))
  resize.observe(grid)
  const dialog = $('properties')
  function disconnect() {
    resize.disconnect()
    dialog.removeEventListener('close', disconnect)
    dialog.removeEventListener('refreshProperties', disconnect)
  }
  dialog.addEventListener('close', disconnect)
  dialog.addEventListener('refreshProperties', disconnect)
  function edit(open) {
    editor.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
    toggle.textContent = open ? 'Скрыть LTX' : 'Изменить LTX'
  }
  edit(!initial)
  toggle.onclick = () => {
    edit(editor.hidden)
    if (!editor.hidden) input.focus()
  }
  function render() {
    const stacks = inventoryItems(key, input.value)
    grid.replaceChildren()
    const total = [...stacks.values()].reduce((a, b) => a + b, 0)
    const summary = total ? 'Предметов · ' + total + '   /   Видов · ' + stacks.size : 'Предметы не указаны'
    info.textContent = summary
    for (const [cls, count] of stacks) {
      const cell = document.createElement('div')
      cell.className = 'inventoryItem'
      cell.tabIndex = 0
      cell.dataset.item = cls
      const fallback = document.createElement('span')
      fallback.textContent = cls
      cell.append(fallback)
      if (count > 1) {
        const badge = document.createElement('b')
        badge.textContent = 'x' + count
        cell.append(badge)
      }
      const trash = document.createElement('button')
      trash.type = 'button'
      trash.className = 'itemTrash'
      trash.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>'
      trash.onclick = () => change(cls, 0)
      cell.append(trash)
      grid.append(cell)
      function populate() {
        const { title, sprite } = metadata({ cls, fields: new Map() })
        const name = title || cls
        fallback.textContent = name
        const description = name + (title ? ' · ' + cls : '') + ' × ' + count
        cell.setAttribute('aria-label', description)
        cell.title = name
        trash.title = 'Удалить ' + name + ' × ' + count
        trash.setAttribute('aria-label', trash.title)
        cell.onmouseenter = cell.onfocus = () => {
          info.textContent = description
        }
        cell.onmouseleave = cell.onblur = () => {
          info.textContent = summary
        }
        if (!sprite) return
        const [, , w, h] = sprite.rect
        cell.dataset.w = Math.min(5, Math.ceil(w / 50))
        cell.dataset.h = Math.min(5, Math.ceil(h / 50))
        placeIcon(sprite, cell)
      }
      populate()
      if (!catalog.local && /^wpn_[\w-]+$/.test(cls) && !catalog.sections.has(cls)) {
        const cat = catalog
        cachedResource('config/weapons/w_' + cls.slice(4) + '.ltx')
          .then((data) => {
            if (cat !== catalog || !cell.isConnected) return
            readLtx(cat, decodeConfig(data))
            populate()
            compactGrid(grid)
          })
          .catch(() => {})
      }
    }
    const add = document.createElement('button')
    add.type = 'button'
    add.className = 'inventoryAdd'
    add.title = 'Добавить предмет'
    add.setAttribute('aria-label', add.title)
    add.textContent = '+'
    add.onclick = picker.openList
    grid.append(add)
    compactGrid(grid)
  }
  let timer
  input.addEventListener('input', () => {
    clearTimeout(timer)
    timer = setTimeout(render, 200)
  })
  render()
  return panel
}
// Edit only item tokens. Leave unrelated lines, comments and spawn options intact.
function changeStack(key, text, id, amount) {
  let pending = amount
  const lines = []
  let insertion = -1
  for (const raw of text.split('\n')) {
    const comment = raw.match(/(?:;|\/\/).*$/)?.[0] || ''
    const line = raw.slice(0, raw.length - comment.length)
    if (key === 'drop_box') {
      const match = line.match(/^(\s*items\s*=\s*)(.*)$/i)
      if (match) {
        const parts = match[2].split(',').map((t) => t.trim()),
          out = []
        let touched = false
        for (let i = 0; i < parts.length; i++) {
          const name = parts[i],
            n = /^\d+$/.test(parts[i + 1]) ? parts[++i] : null
          if (name.toLowerCase() === id) {
            touched = true
            if (pending) {
              out.push(name, String(Number(n ?? 1) + pending))
              pending = 0
            } else if (amount) out.push(name, ...(n ? [n] : []))
          } else if (name) out.push(name, ...(n ? [n] : []))
        }
        insertion = lines.length
        if (touched) {
          if (out.length) lines.push(match[1] + out.join(', ') + (comment ? ' ' + comment : ''))
          else if (comment) lines.push(comment)
          continue
        }
      }
    } else {
      const m = line.match(/^(\s*[\w.-]+)(?:\s*=\s*(\d+)?(\s*,.*)?)?\s*$/)
      if (m && m[1].trim().toLowerCase() === id) {
        if (!amount) {
          if (comment) lines.push(comment)
          continue
        }
        if (pending) {
          lines.push(
            m[1] + ' = ' + (Number(m[2] ?? 1) + pending) + (m[3] || '') + (comment ? ' ' + comment : ''),
          )
          pending = 0
          continue
        }
      }
    }
    lines.push(raw)
  }
  if (pending) {
    const pair = id + (pending === 1 ? '' : (key === 'drop_box' ? ', ' : ' = ') + pending)
    if (insertion >= 0) {
      lines[insertion] = lines[insertion].replace(
        /^([^;]*?)(\s*(?:;|\/\/|$))/,
        (_, body, end) => body + (/[=,]$/.test(body) ? ' ' : ', ') + pair + end,
      )
    } else lines.push((key === 'drop_box' ? 'items = ' : '') + pair)
  }
  return lines.join('\n').trim()
}

function compactGrid(grid) {
  if (!grid.clientWidth) return
  const cells = [...grid.children].map((el) => ({ el, w: +el.dataset.w || 1, h: +el.dataset.h || 1 }))
  const cols = Math.max(1, Math.floor(grid.clientWidth / 48))
  const used = []
  // Tall items first, then wide ones. Fill short gaps before extending to the right.
  cells.sort((a, b) => b.h - a.h || b.w - a.w)
  const height = Math.max(2, cells[0]?.h || 1, Math.ceil(cells.reduce((n, c) => n + c.w * c.h, 0) / cols))
  for (const { el, w, h } of cells) {
    const width = Math.min(cols, w)
    function fits(x, y) {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + width; i++) if (used[j]?.[i]) return false
      return true
    }
    let x = 0,
      y = 0
    search: for (let limit = height; ; limit++) {
      for (x = 0; x + width <= cols; x++)
        for (y = limit === height ? 0 : limit - h; y + h <= limit; y++) if (fits(x, y)) break search
    }
    for (let j = y; j < y + h; j++) {
      used[j] ??= []
      for (let i = x; i < x + width; i++) used[j][i] = true
    }
    el.style.gridArea = y + 1 + ' / ' + (x + 1) + ' / span ' + h + ' / span ' + width
  }
}

const inventoryCategories = [
  ['Артефакты', /^af_/],
  ['Боеприпасы', /^ammo_/],
  ['Гранаты', /^grenade_/],
  ['Оружие', /^wpn_/],
  ['Броня', /outfit/],
  ['Медицина', /^(medkit|bandage|antirad)/],
  ['Еда и напитки', /^(bread|kolbasa|conserva|vodka|energy_drink|drink_)/],
  ['Прочее', /.*/],
]
function inventoryCategory(cls, cfg) {
  // Keep the spawn picker's groups, including legacy sections without a class.
  const ids = new Set([cls])
  for (const id of ids) {
    const legacy = inventoryCategories.find(([, re]) => re.test(id))[0]
    if (legacy !== 'Прочее') return legacy
    const type = GearLtx.itemType(id, cfg)
    if (inventoryCategories.some(([name]) => name === type)) return type
    for (const parent of catalog.sections.get(id)?.parents || []) ids.add(parent)
  }
  return 'Прочее'
}
function inventoryOptions(itemsOnly = false) {
  const known = projectOptions().sections
  const keys = new Set([...catalog.sections.keys(), ...known.keys()])
  const options = []
  for (const cls of keys) {
    if (
      !/^[\w.-]+$/.test(cls) ||
      /_(base|hud|immunities|bones|protection|animation|animations|sounds|params|particles)(_|$)/.test(cls)
    )
      continue
    const kind = known.get(cls)?.kind
    if (
      itemsOnly &&
      ((!['weapon', 'shotgun', 'ammo', 'item', 'outfit'].includes(kind) &&
        !/^(grenade_|wpn_addon)/.test(cls)) ||
        /^(attachable_item|new_attachable_item|custom_script_object)$/.test(cls))
    )
      continue
    const { title, sprite, description } = metadata({ cls, fields: new Map() })
    const cfg = settingsFor(catalog, cls)
    if (!sprite && !cfg.inv_name && !known.has(cls)) continue
    if (!sprite && !title && !cfg.inv_name && !/^(af_|ammo_|grenade_|wpn_|outfit_)|_outfit$/.test(cls)) continue
    options.push({
      cls,
      title,
      sprite,
      description,
      kind,
      category: inventoryCategory(cls, cfg),
    })
  }
  options.sort((a, b) => (a.title || a.cls).localeCompare(b.title || b.cls, 'ru'))
  return options
}
function inventoryPicker(insert) {
  const picker = document.createElement('div')
  picker.className = 'itemPicker'
  picker.hidden = true
  picker.innerHTML =
    '<div class="row"><input type="search" placeholder="Название или секция" aria-label="Поиск предмета"><select aria-label="Категория предмета"></select><label>Количество<input type="number" min="1" max="999" value="1"></label><button type="button">Закрыть</button></div><div class="itemChoices"></div>'
  const [search, count] = picker.querySelectorAll('input'),
    select = picker.querySelector('select'),
    list = picker.lastChild
  select.add(new Option('Все категории', ''))
  for (const [name] of inventoryCategories) select.add(new Option(name, name))
  picker.querySelector('button').onclick = () => {
    picker.hidden = true
  }
  let options = []
  function draw() {
    list.replaceChildren()
    const query = search.value.trim().toLowerCase()
    for (const { cls, title, sprite, category } of options) {
      if (select.value && select.value !== category) continue
      if (!(cls + ' ' + title).toLowerCase().includes(query)) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.cls = cls
      button.textContent = title || cls
      if (title) {
        const small = document.createElement('small')
        small.textContent = cls
        button.append(small)
      }
      button.onclick = () => {
        if (!count.value || !count.reportValidity()) return
        insert(cls, +count.value)
        picker.hidden = true
      }
      list.append(button)
      if (sprite) placeIcon(sprite, button)
    }
    if (!list.childElementCount) list.textContent = 'Нет подходящих предметов'
  }
  count.setAttribute('form', 'inventory-picker-only')
  count.required = true
  search.oninput = select.onchange = draw
  picker.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      picker.hidden = true
    }
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
      e.preventDefault()
      list.querySelector('button')?.click()
    }
  }
  picker.openList = () => {
    options = inventoryOptions()
    search.value = select.value = ''
    count.value = '1'
    picker.hidden = false
    draw()
    search.focus()
    picker.scrollIntoView({ block: 'nearest' })
  }
  return picker
}
