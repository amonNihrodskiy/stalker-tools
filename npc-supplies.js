// Keep the original physical lines, literal \n separators and unrelated sections.
const NpcSupplies = (() => {
  const normalize = path => path.replaceAll('\\','/').replace(/^config\//i,'').toLowerCase()
  function parse(text, fragment = false) {
    const items = new Map(), includes = new Map()
    let active = fragment, start = fragment ? 0 : -1, end = text.length
    const lines = /((?:"[^"\r\n]*"|[^\r\n"\\]|\\(?!n))*)(\\n|\r\n|[\r\n]|$)/g
    for (const m of text.matchAll(lines)) {
      const code = m[1].split(/;|\/\//)[0].trim()
      if (!code) continue
      if (code.startsWith('[')) {
        if (active) { end = m.index; break }
        if (/^\[spawn\]$/i.test(code)) { start = m.index; active = true }
        continue
      }
      if (!active) continue
      const row = { from:m.index, to:m.index + m[0].length, raw:m[0], code }
      const inc = code.match(/^#include\s+"([^"]+)"$/i)
      if (inc) {
        const key = normalize(inc[1])
        if (!includes.has(key)) includes.set(key, [])
        includes.get(key).push(row)
        continue
      }
      const match = code.match(/^([\w.-]+)(?:\s*=\s*(\d*)\s*(,.*)?)?$/)
      if (!match) continue
      const id = match[1].toLowerCase()
      row.n = Number(match[2] || 1)
      if (!Number.isSafeInteger(row.n) || row.n < 1) continue
      row.options = match[3] || ''
      row.prob = Number(row.options.match(/\bprob\s*=\s*([\d.]+)/i)?.[1] ?? 1)
      if (!items.has(id)) items.set(id, [])
      items.get(id).push(row)
    }
    return {items, includes, start, end}
  }
  const count = rows => rows.reduce((n,r) => n + r.n, 0)
  function edit(text, id, amount, include = false) {
    if (include ? !/^gameplay\/[\w./ -]+\.xml$/i.test(id) || id.includes('..') : !/^[\w.-]+$/.test(id))
      throw Error('Недопустимое имя предмета или набора')
    if (!Number.isSafeInteger(amount) || amount > 9999) throw Error('Укажите количество от 1 до 9999')
    const {items, includes, start, end} = parse(text)
    const rows = (include ? includes : items).get(id) || []
    const replace = (row, value) => text.slice(0,row.from) + value + text.slice(row.to)
    function resize(row, n) {
      const code = row.code.split(/[\s=]/)[0] + ' = ' + n + row.options
      return replace(row, row.raw.replace(row.code, () => code))
    }
    if (amount > 0) {
      if (include && rows.length) return text
      const plain = rows.find(r => !r.options)
      if (!include && plain) return resize(plain, plain.n + amount)
      const line = include ? '#include "' + id.replaceAll('/','\\') + '"' : id + (amount > 1 ? ' = ' + amount : '')
      const prefix = start < 0 ? (text ? text + '\n' : '') + '[spawn] \\n' : text.slice(0,end)
      return prefix + (prefix.endsWith('\n') ? '' : '\n') + '\t\t\t' + line + ' \\n' +
        (end < text.length ? '\n' + text.slice(end) : '')
    }
    if (amount === -1 && !include && rows.length) {
      const row = rows.find(r => !r.options) || rows.at(-1)
      if (row.n > 1) return resize(row, row.n - 1)
      rows.splice(0,rows.length,row)
    }
    for (const row of rows.reverse()) {
      const comment = row.raw.match(/(?:;|\/\/).*/)?.[0]
      text = replace(row, comment ? comment + '\n' : '')
    }
    return text.trim()
  }

  // Single-player gauges from scripts/ui_wpn_params.script, single-shot accuracy.
  function stats(c, ammo) {
    const value = (key, fallback) => parseFloat(c[key] ?? fallback)
    const rpm = value('rpm'), hit = value('hit_power'), spread = value('fire_dispersion_base')
    const k = parseFloat(ammo.k_disp ?? 1)
    const inertia = value('control_inertion_factor',1), base = value('pdm_disp_base',1)
    const velocity = value('pdm_disp_vel_factor',1)
    const ratings = []
    function add(title, number, tip) {
      if (Number.isFinite(number)) ratings.push({title, value:Math.round(Math.min(100,Math.max(1,number))), tip})
    }
    add('Точность', 100 * (1 - Math.min(1.5, spread * (k > 3.5 ? 1 : k)) / 1.5) ** 2,
      'Разброс одиночного выстрела с первым типом патронов. Чем выше шкала, тем точнее выстрел.')
    if (Number.isFinite(rpm) || Number.isFinite(spread))
      add('Удобность', inertia < 2 && base < 1.5
        ? (1 - (velocity - .5) ** 2 + (2 - inertia) ** 2) * 50
        : 15 - (2 * base + inertia), 'Учитывает инерцию оружия и разброс при движении.')
    add('Урон', (hit * 100 - 25) * 100 / 85, 'Базовая сила попадания без учёта брони цели.')
    if (Number.isFinite(rpm)) add('Скорострельность', value('ammo_mag_size') < 5 ? 30 :
      rpm > 200 ? ((rpm - 200) / 720) ** 2 * 100 + 15 : rpm / 14, rpm + ' выстрелов в минуту. Шкала учитывает ёмкость магазина.')
    return ratings
  }

  // Only edit ASCII spans. Cyrillic comments and the file encoding stay byte-for-byte intact.
  function keep(bytes, add = []) {
    const text = Array.from(bytes, b => String.fromCharCode(b)).join('')
    const head = /^[ \t]*\[keep_it(?:em|me)s\][^\n]*(?:\n|$)/im.exec(text)
    if (!head) throw Error('Не найдена секция [keep_items]')
    const start = head.index + head[0].length
    const tail = text.slice(start).search(/^[ \t]*\[/m)
    const end = tail < 0 ? text.length : start + tail
    let block = text.slice(start, end)
    const enabled = new Set()
    const pending = new Set(add)
    for (const id of pending) if (!/^[\w.-]+$/.test(id)) throw Error('Неверный ID предмета')
    block = block.replace(/^([ \t]*([\w.-]+)[ \t]*=[ \t]*)([^;\s]+)/gm, (line,prefix,key,val) => {
      const id = key.toLowerCase()
      if (/^(true|1|yes|on)$/i.test(val)) enabled.add(id)
      if (!pending.has(id)) return line
      pending.delete(id)
      enabled.add(id)
      return prefix + 'true'
    })
    const nl = text.includes('\r\n') ? '\r\n' : '\n'
    for (const id of pending) {
      if (!(text.slice(0,start) + block).endsWith('\n')) block += nl
      block += id + ' = true' + nl
      enabled.add(id)
    }
    return {enabled, bytes:Uint8Array.from(text.slice(0,start) + block + text.slice(end), c => c.charCodeAt(0))}
  }
  return {parse,edit,count,normalize,stats,keep}
})()
