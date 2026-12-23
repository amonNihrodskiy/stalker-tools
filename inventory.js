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
  panel.append(heading, grid, info, editor)
  function edit(open) {
    editor.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
    toggle.textContent = open ? 'Скрыть LTX' : 'Изменить LTX'
  }
  input.value = initial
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
      grid.append(cell)
      function populate() {
        const { title, sprite } = metadata({ cls, fields: new Map() })
        const name = title || cls
        fallback.textContent = name
        const description = name + (title ? ' · ' + cls : '') + ' × ' + count
        cell.setAttribute('aria-label', description)
        cell.title = name
        cell.onmouseenter = cell.onfocus = () => {
          info.textContent = description
        }
        cell.onmouseleave = cell.onblur = () => {
          info.textContent = summary
        }
        if (!sprite) return
        const [, , w, h] = sprite.rect
        cell.style.gridColumn = 'span ' + Math.min(5, Math.ceil(w / 50))
        cell.style.gridRow = 'span ' + Math.min(5, Math.ceil(h / 50))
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
          })
          .catch(() => {})
      }
    }
  }
  let timer
  input.addEventListener('input', () => {
    clearTimeout(timer)
    timer = setTimeout(render, 200)
  })
  render()
  return panel
}
