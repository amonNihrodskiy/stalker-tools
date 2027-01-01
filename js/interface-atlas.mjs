import { textureParts } from './interface-preview.mjs?v=143'
export function linkedSheet(sprites, id, hud = false) {
  const norm = (name) =>
    name
      .replace(/^textures[\\/]/i, '')
      .replace(/\\/g, '/')
      .replace(/\.dds$/i, '')
      .toLowerCase()
  const active = textureParts(sprites, id)?.cells[0]
  const all = [...sprites.values()]
  const file = hud && all.some((s) => norm(s.name) === 'ui/ui_hud') ? 'ui/ui_hud' : norm(active?.name || id)
  return { file, active, items: all.filter((s) => norm(s.name) === file) }
}
export function atlas(source, id, apply, hud) {
  const { file, active, items } = linkedSheet(source.cat.sprites, id, hud)
  let selected = items.includes(active) ? active : null,
    zoom = 1,
    token = 0
  const modal = lv(document.body, 'dialog', '', 'ifAtlas')
  modal.onclose = () => modal.remove()
  const top = lv(modal, 'header')
  const title = lv(top, 'strong')
  const scale = lv(top, 'div')
  lvButton(top, 'Закрыть ×', () => modal.close())
  const search = lv(modal, 'input')
  search.placeholder = 'Поиск по названию текстуры'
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
    const found = items.filter((s) => s.id.toLowerCase().includes(q))
    if (!found.length)
      lv(side, 'small', items.length ? 'Ничего не найдено' : 'Для этого DDS нет размеченных областей')
    for (const s of found) lvButton(side, s.id, () => mark(s, true)).dataset.sprite = s.id
  }
  async function open(sprite) {
    const seq = ++token
    const key = file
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
    for (const s of [...items].sort((a, b) => b.rect[2] * b.rect[3] - a.rect[2] * a.rect[3])) {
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
      open(selected)
    })
  search.oninput = () => {
    catalog()
    mark(selected, false)
  }
  modal.showModal()
  open(selected)
}
