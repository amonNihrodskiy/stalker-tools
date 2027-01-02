const EditorFiles = (() => {
  const marker = 'COMPASS editor file'
  function spec(game, type, name) {
    const native = type === 'quest' && game !== 'soc'
    const [prefix, root, section, key = 'files'] = {
      npc: ['character_desc', 'xml', 'profiles', 'specific_characters_files'],
      dialog: ['dialogs', 'game_dialogs', 'dialogs'],
      quest: native ? ['tm'] : ['tasks', 'game_tasks', 'game_tasks'],
      item: ['items'],
    }[type]
    const ext = root ? 'xml' : 'ltx'
    const suffix = name
      .trim()
      .toLowerCase()
      .replace(new RegExp('\\.' + ext + '$'), '')
      .replace(new RegExp('^' + prefix + '_'), '')
    check(/^[a-z0-9_]+$/.test(suffix), 'Введите имя латиницей. Допустимы цифры и подчёркивание.')
    const id = prefix + '_' + suffix
    const path = 'config/' + (root ? 'gameplay' : 'misc') + '/' + id + '.' + ext
    const manifest = native ? 'config/misc/task_manager.ltx' : 'config/system.ltx'
    const list = native && game === 'cs' ? 'list_' + id : ''
    const text = root
      ? '<?xml version="1.0" encoding="windows-1251"?>\r\n<!-- ' +
        marker +
        ' -->\r\n<' +
        root +
        '>\r\n</' +
        root +
        '>\r\n'
      : '; ' + marker + '\r\n' + (list ? '[' + list + ']\r\n' : '')
    return { path, manifest, text, id, list, section, key, native }
  }
  function register(text, { path, id, list, section, key, native }) {
    const doc = logicDocument(text)
    const duplicate = 'Файл уже подключён.'
    function unique(name) {
      const found = doc.sections.filter((s) => s.name.toLowerCase() === name)
      check(found.length === 1, 'Нужна одна секция [' + name + '].')
      return found[0]
    }
    if (section) {
      const fields = unique(section).fields.filter((f) => f.key.toLowerCase() === key)
      check(fields.length === 1, 'Не найден однозначный параметр ' + key + ' в [' + section + '].')
      const f = fields[0]
      check(
        !f.value
          .toLowerCase()
          .split(',')
          .some(
            (v) =>
              v
                .trim()
                .replace(/^gameplay[\\/]/, '')
                .replace(/\.xml$/, '') === id,
          ),
        duplicate,
      )
      const previous = f.value.replace(/,\s*$/, '')
      f.value = previous ? previous + ', ' + id : id
      return doc.serialize()
    }
    const nl = text.match(/\r\n|\n|\r/)?.[0] || '\r\n'
    const rel = path.slice(native ? 'config/misc/'.length : 'config/'.length).replaceAll('/', '\\')
    for (const m of text.matchAll(/^[ \t]*#include\s*"([^"]+)"/gim))
      check(m[1].toLowerCase().replaceAll('/', '\\').replace(/^\.\\/, '') !== rel, duplicate)
    if (list) {
      const lines = text.split(/(\r\n|\n|\r)/),
        i = unique('list').start
      check(
        !doc.sections.some((s) => s.name.toLowerCase() === list) &&
          !lines[i]
            .toLowerCase()
            .split(/[,:\s;]+/)
            .includes(list),
        duplicate,
      )
      lines[i] = lines[i].replace(
        /^([^;]*?)(\s*(?:;.*)?)$/,
        (_, body, end) => body + (body.includes(':') ? (/:\s*$/.test(body) ? '' : ', ') : ':') + list + end,
      )
      text = lines.join('')
    }
    const inc = '#include "' + rel + '"' + nl
    return native ? inc + text : text + (/[\r\n]$/.test(text) ? '' : nl) + inc
  }
  async function create(src, type, name) {
    const s = spec(gameId, type, name)
    check(src.root?.kind === 'directory', 'Для создания файла откройте папку игры в настройках.')
    check(!src.paths.has(s.path), 'Такой файл уже существует.')
    check(!project?.logicFiles?.has(s.manifest), 'Сначала сохраните изменения в ' + s.manifest)
    await allow(src.root, 'readwrite')
    const raw = new Uint8Array(await src.read(s.manifest))
    const updated = register(decodeConfig(raw), s)
    const bytes = new TextEncoder().encode(s.text),
      next = LevelImport.encodeLike(raw, updated)
    await LevelImport.commit(
      src.root,
      {
        before: new Map([[s.manifest, raw]]),
        writes: new Map([
          [s.path, bytes],
          [s.manifest, next],
        ]),
      },
      () => {},
    )
    src.paths.set(s.path, s.path)
    return { ...s, bytes, updated, next }
  }
  function ask(src, type, done) {
    const d = logicPopup('Новый файл')
    d.classList.add('editorFile')
    const input = lv(d, 'input')
    input.placeholder = 'Имя файла, например my_mod'
    const preview = lv(d, 'strong'),
      hint = lv(d, 'small'),
      error = lv(d, 'p')
    const show = (p) => p.replace(/^config/, gameProfiles[gameId].config)
    input.setAttribute('aria-label', 'Имя файла')
    error.setAttribute('role', 'alert')
    const submit = lvButton(d, 'Создать и подключить', async () => {
      input.disabled = submit.disabled = d.querySelector('button').disabled = true
      d.oncancel = (e) => e.preventDefault()
      try {
        const result = await create(src, type, input.value)
        d.close()
        done(result)
      } catch (e) {
        error.textContent = e.message
        input.disabled = submit.disabled = d.querySelector('button').disabled = false
        d.oncancel = null
      }
    })
    input.oninput = () => {
      error.textContent = preview.textContent = hint.textContent = ''
      submit.disabled = true
      try {
        const s = spec(gameId, type, input.value || 'my_mod')
        preview.textContent = show(s.path)
        hint.textContent =
          'Подключение · ' +
          show(s.manifest) +
          (s.section ? ' [' + s.section + ']' : s.list ? ' и [list]' : '')
        submit.disabled = !input.value
      } catch (e) {
        error.textContent = e.message
      }
    }
    submit.classList.add('primary')
    input.onkeydown = (e) => {
      if (e.key === 'Enter') submit.click()
    }
    input.oninput()
    input.focus()
  }
  function tile(grid, action) {
    const button = lvButton(grid, '', action)
    lv(button, 'strong', '＋ Новый файл')
    return button
  }
  return { spec, register, create, ask, marker, tile }
})()
