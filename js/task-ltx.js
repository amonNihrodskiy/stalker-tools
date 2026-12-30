// Retain source spans so comments, conditional values and inherited fields survive a save.
function taskSections(text) {
  const headers = [...text.matchAll(/^[ \t]*\[([\w.-]+)\][^\r\n]*/gm)]
  return headers.map((m, i) => {
    const start = m.index + m[0].indexOf('['),
      end = headers[i + 1]?.index ?? text.length
    const raw = text.slice(start, end)
    const fields = new Map()
    for (const line of raw.matchAll(/^[ \t]*([\w.]+)[ \t]*=[ \t]*([^;\r\n]*)/gm))
      fields.set(line[1], line[2].trim())
    return {
      id: m[1],
      start,
      end,
      raw,
      fields,
      title: fields.get('title') || fields.get('name'),
      icon: fields.get('icon'),
    }
  })
}
function patchTask(text, original, id, fields, cs, remove = false) {
  check(/^[\w.-]+$/.test(id), 'Укажите ID задания латиницей')
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const sections = taskSections(text)
  const list = sections.find((s) => /^list(?:_tm_|$)/.test(s.id))
  let raw = original?.raw || '[' + id + ']' + nl
  if (!original) check(!sections.some((s) => s.id === id), 'Такой ID уже есть')
  if (!remove)
    for (const [key, value] of fields) {
      if (original?.fields.get(key) === value) continue
      check(/^\w+$/.test(key) && !/[\r\n;]/.test(value), 'Проверьте поле ' + key)
      if (original?.fields.has(key)) {
        const re = new RegExp('^([ \\t]*' + key + '[ \\t]*=[ \\t]*)([^;\\r\\n]*)', 'gm')
        check([...raw.matchAll(re)].length === 1, 'Повторяется поле ' + key)
        raw = raw.replace(re, (_, prefix, old) => prefix + value + old.slice(old.trimEnd().length))
      } else if (value) raw = raw.trimEnd() + nl + key + ' = ' + value + nl + nl
    }
  if (!remove && [...fields].some(([k, v]) => /^condlist_\d+$/.test(k) && !v)) {
    let index = 0
    raw = raw.replace(
      /^([ \t]*)condlist_\d+([ \t]*=[ \t]*)([^;\r\n]*)(;[^\r\n]*)?(\r?\n|$)/gm,
      (_, pad, eq, value, comment = '', end) =>
        value.trim()
          ? pad + 'condlist_' + index++ + eq + value + comment + end
          : comment
            ? pad + comment + end
            : '',
    )
  }
  let next = original
    ? text.slice(0, original.start) + (remove ? '' : raw) + text.slice(original.end)
    : text + nl + raw
  if (cs && (!original || remove)) {
    check(list, 'Не найден список задач ЧН')
    const current = taskSections(next).find((s) => s.id === list.id)
    const rows = current.raw.split(nl)
    if (remove) {
      if (!rows.some((r) => r.split(';')[0].trim() === id)) return next
      next =
        next.slice(0, current.start) +
        rows.filter((r) => r.split(';')[0].trim() !== id).join(nl) +
        next.slice(current.end)
    } else {
      rows.splice(1, 0, id)
      next = next.slice(0, current.start) + rows.join(nl) + next.slice(current.end)
    }
  }
  return next
}

// CS ignores the stock "icon" key. Opt in per edited task without activating
// dormant icon values on all the other tasks in the original game.
function csTaskIconScript(text) {
  const line = 'self.icon = utils.cfg_get_string(task_ini, id, "compass_icon", nil, false, "", "ui_pda2_mtask_overlay")'
  if (text.includes(line)) return text
  const anchor = /^([ \t]*)self\.icon[ \t]*=[ \t]*"ui_pda2_mtask_overlay"[ \t]*$/gm
  check([...text.matchAll(anchor)].length === 1, 'Неизвестная версия task_objects.script')
  return text.replace(anchor, (_, indent) => indent + line)
}
