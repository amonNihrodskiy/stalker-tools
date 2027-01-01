import { textureParts } from './interface-preview.mjs?v=142'
export function atlas(source, id, apply) {
  const sheets = new Map(),
    sprites = source.cat.sprites
  const norm = (name) =>
    name
      .replace(/^textures[\\/]/i, '')
      .replace(/\\/g, '/')
      .replace(/\.dds$/i, '')
      .toLowerCase()
  for (const sprite of sprites.values()) {
    const key = norm(sprite.name)
    if (!sheets.has(key)) sheets.set(key, [])
    sheets.get(key).push(sprite)
  }
  const active = textureParts(sprites, id)?.cells[0]
  let file = norm(active?.name || id),
    selected = active,
    zoom = 1,
    token = 0
  if (!sheets.has(file)) sheets.set(file, [])
  const modal = lv(document.body, 'dialog', '', 'ifAtlas')
  modal.onclose = () => modal.remove()
  const top = lv(modal, 'header')
  const title = lv(top, 'strong')
  const scale = lv(top, 'div')
  lvButton(top, 'Закрыть ×', () => modal.close())
  const search = lv(modal, 'input')
  search.placeholder = 'Поиск по DDS или названию текстуры'
  const body = lv(modal, 'section'),
    side = lv(body, 'aside'),
    view = lv(body, 'div'),
    sheet = lv(view, 'div')
  const foot = lv(modal, 'footer'),
    info = lv(foot, 'span')
  const confirm = lvButton(foot, 'Применить', () => {
    if (selected) {
      modal.close()
      apply(selected.id)
    }
  })
  confirm.className = 'primary'
  function mark(sprite, center) {
    selected = sprite
    confirm.disabled = !sprite || sprite === active || !sheet.querySelector('canvas')
    info.textContent = sprite ? sprite.id + ' · ' + sprite.rect.join(' / ') : 'Выберите область на DDS'
    for (const b of modal.querySelectorAll('[data-sprite]')) {
      const on = b.dataset.sprite === sprite?.id
      b.classList.toggle('on', on)
      if (on && center) b.scrollIntoView({ block: 'center', inline: 'center' })
    }
  }
  function catalog() {
    side.replaceChildren()
    const q = search.value.trim().toLowerCase()
    for (const [key, items] of sheets) {
      const found = items.filter((s) => !q || key.includes(q) || s.id.toLowerCase().includes(q))
      if (!found.length && (!key.includes(q) || items.length)) continue
      const d = lv(side, 'details')
      const head = lv(d, 'summary', key + '.dds · ' + found.length)
      d.open = key === file || !!q
      head.onclick = (e) => {
        if (key !== file) {
          e.preventDefault()
          open(key)
        }
      }
      if (!d.open) continue
      for (const s of found)
        lvButton(d, s.id, () => (key === file ? mark(s, true) : open(key, s))).dataset.sprite = s.id
    }
  }
  async function open(key, sprite) {
    const seq = ++token
    file = key
    title.textContent = key + '.dds'
    sheet.replaceChildren()
    sheet.removeAttribute('style')
    catalog()
    mark(sprite, false)
    const image = await source.image(key)
    if (seq !== token || !modal.open) return
    if (!image) {
      sheet.textContent = 'Не удалось открыть DDS в gamedata'
      confirm.disabled = true
      return
    }
    const c = lv(sheet, 'canvas')
    c.width = image.width
    c.height = image.height
    c.getContext('2d').drawImage(image, 0, 0)
    sheet.style.width = c.width * zoom + 'px'
    sheet.style.height = c.height * zoom + 'px'
    for (const s of [...sheets.get(key)].sort((a, b) => b.rect[2] * b.rect[3] - a.rect[2] * a.rect[3])) {
      const [x, y, w, h] = s.rect
      const b = lvButton(sheet, '', () => mark(s, false))
      b.title = b.dataset.sprite = s.id
      b.setAttribute('aria-label', s.id)
      Object.assign(b.style, {
        left: (x * 100) / c.width + '%',
        top: (y * 100) / c.height + '%',
        width: (w * 100) / c.width + '%',
        height: (h * 100) / c.height + '%',
      })
    }
    mark(sprite, true)
  }
  for (const z of [0.5, 0.75, 1, 1.5, 2])
    lvButton(scale, z * 100 + '%', () => {
      zoom = z
      open(file, selected)
    })
  search.oninput = () => {
    catalog()
    mark(selected, false)
  }
  modal.showModal()
  open(file, selected)
}
