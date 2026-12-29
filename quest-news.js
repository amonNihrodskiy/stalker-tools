// Only insert ASCII Lua. Treat the rest as bytes so CP1251 and UTF-8 mods round-trip unchanged.
const QuestNews = (() => {
  const path = 'scripts/news_manager.script'
  const anchor =
    /^[ \t]*local[ \t]+news_text[ \t]*=[^\r\n]*game\.translate_string\(task:get_title\(\)\)[ \t]*\r?$/m
  const managed = /^[ \t]*-- COMPASS issuance ([\w.-]+) (\S+)\r?\n[^\r\n]*\r?\n/gm
  function parse(bytes) {
    let text = ''
    for (const b of new Uint8Array(bytes)) text += String.fromCharCode(b)
    const start = text.search(/^function\s+send_task\s*\(\s*actor,\s*type,\s*task,\s*objective\s*\)/m)
    if (start < 0) return null
    const body = text.slice(start).split(/^end\b/m)[0]
    const line = body.match(anchor)
    if (
      !line ||
      !/local\s+task_texture\s*,\s*task_rect\s*=\s*get_texture_info\(\s*"ui_iconsTotal_"\s*\.\.\s*task:get_id\(\)\s*,\s*"ui_iconsTotal_locations"/.test(
        body,
      )
    )
      return null
    const entries = new Map()
    for (const m of body.matchAll(managed)) {
      const data = JSON.parse(decodeURIComponent(m[2]))
      if (entries.has(m[1]) || m[0].split(/\r?\n/)[1] !== lua(m[1], data)) return null
      entries.set(m[1], data)
    }
    if ((body.match(/-- COMPASS issuance /g) || []).length !== entries.size) return null
    return {
      bytes: new Uint8Array(bytes),
      text,
      entries,
      offset: start + line.index + line[0].length + 1,
      end: start + body.length,
    }
  }
  function lua(id, { art, key }) {
    const safe = (s) => /^[\w.-]+$/.test(s)
    if (!safe(id) || (key && !safe(key))) throw Error('Проверьте ID сообщения.')
    const out = ['    if type == "new" and task:get_id() == "' + id + '" then']
    if (art) {
      if (art.rect) {
        if (
          art.icon.toLowerCase() !== 'ui\\ui_icons_task' ||
          art.rect.length !== 4 ||
          !art.rect.every(Number.isFinite)
        )
          throw Error('Неверная область значка.')
        out.push('task_texture, task_rect = "ui\\\\ui_icons_task", Frect():set(' + art.rect.join(',') + ')')
      } else {
        if (!safe(art.icon)) throw Error('Неверный ID значка.')
        out.push('task_texture, task_rect = get_texture_info("' + art.icon + '", "ui_iconsTotal_locations")')
      }
    }
    if (key)
      out.push(
        'news_text = "%c[255,160,160,160]"..game.translate_string(action_descr_by_type[type]).."\\\\n%c[default]"..game.translate_string("' +
          key +
          '")',
      )
    return out.join(' ') + ' end'
  }
  function patch(doc, id, data) {
    const nl = doc.text.includes('\r\n') ? '\r\n' : '\n'
    const line = data
      ? '    -- COMPASS issuance ' +
        id +
        ' ' +
        encodeURIComponent(JSON.stringify(data)) +
        nl +
        lua(id, data) +
        nl
      : ''
    const text =
      doc.text.slice(0, doc.offset) +
      line +
      doc.text.slice(doc.offset, doc.end).replace(managed, (s, k) => (k === id ? '' : s)) +
      doc.text.slice(doc.end)
    const result = parse(Uint8Array.from(text, (c) => c.charCodeAt(0)))
    if (!result) throw Error('Не удалось проверить скрипт выдачи квеста.')
    return result
  }
  return { path, parse, patch }
})()
