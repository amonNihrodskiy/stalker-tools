// Shared by the editors of the active game. Keeping the keys separate prevents
// a project snapshot from replacing another game's folder or source URL.
const gameProfiles = {
  soc: { title: 'Тень Чернобыля', config: 'config', version: 8 },
  cs: { title: 'Чистое небо', config: 'configs', version: 10, level: 'marsh' },
  cop: { title: 'Зов Припяти', config: 'configs', version: 10, level: 'zaton' },
}
// Stock game mechanics. Shared LTX keys alone do not imply engine support.
const gameFeatures = {
  soc: { mutantLoot: true, gulag: true, startSquads: false },
  cs: { mutantLoot: false, gulag: false, startSquads: false },
  cop: { mutantLoot: false, gulag: false, startSquads: true },
}
const requestedGame =
  typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('game')
const gameId = Object.hasOwn(gameProfiles, requestedGame) ? requestedGame : 'soc'
const features = gameFeatures[gameId]
const gameKey = (key, id = gameId) => 'compass:' + id + ':' + key
function preference(key, value, id = gameId) {
  try {
    if (key === 'theme') {
      if (value !== undefined) localStorage.setItem('compass:theme', value)
      else
        return (
          localStorage.getItem('compass:theme') ??
          localStorage.getItem(gameKey('theme', 'soc')) ??
          localStorage.getItem('theme')
        )
      return
    }
    if (value !== undefined) localStorage.setItem(gameKey(key, id), value)
    else return localStorage.getItem(gameKey(key, id)) ?? (id === 'soc' ? localStorage.getItem(key) : null)
  } catch {}
}
const gamedata = {
  game: gameId,
  revision: preference('revision') || 'legacy',
  editors: new Set(),
  controller: new AbortController(),
  register(editor) {
    this.editors.add(editor)
  },
  get root() {
    return local ? directory || (files.size ? files : null) : sourceUrl
  },
  get folderKey() {
    return gameKey('directory')
  },
  async replace(isLocal, url, selection) {
    if ([...this.editors].some((e) => e.busy?.())) {
      $('status').textContent = 'Дождитесь окончания записи файла.'
      return false
    }
    const dirty = [...this.editors].filter((e) => e.dirty?.()).map((e) => e.name)
    if (
      dirty.length &&
      !(await compassPrompt(
        'Смена gamedata удалит несохранённые правки (' + dirty.join(', ') + '). Продолжить?',
      ))
    )
      return false
    this.controller.abort()
    this.controller = new AbortController()
    this.revision = crypto.getRandomValues(new Uint32Array(4)).join('-')
    if (selection) {
      directory = selection.directory || null
      files = selection.files || new Map()
      folder = files.get('spawns/all.spawn') || null
      // A new file-input selection must not resurrect the last directory handle.
      preference('folderType', directory ? 'handle' : 'files')
      preference('folderRevision', this.revision)
    }
    local = isLocal
    sourceUrl = url
    preference('mode', local ? 'local' : 'online')
    preference('sourceUrl', sourceUrl)
    preference('revision', this.revision)
    for (const editor of this.editors) editor.reset()
    $('status').textContent = 'Папка обновлена для всех редакторов.'
    return true
  },
}
