const test = require('node:test')
const assert = require('node:assert/strict')
const db = import('../js/db-format.mjs')
async function build(game, changes, source) {
  let position = 0,
    data = Buffer.alloc(0)
  const stream = {
    seek(at) {
      position = at
    },
    async write(blob) {
      const buf = blob instanceof Blob ? Buffer.from(await blob.arrayBuffer()) : Buffer.from(blob)
      const end = position + buf.length
      if (end > data.length) data = Buffer.concat([data, Buffer.alloc(end - data.length)])
      buf.copy(data, position)
      position = end
    },
  }
  const { pack, parse } = await db
  await pack(stream, source, new Map(Object.entries(changes).map(([k, v]) => [k, new Blob([v])])), game)
  return parse(new Blob([data]))
}
for (const game of ['soc', 'cs', 'cop'])
  test(game + ' · rebuild preserves untouched data and paths', async () => {
    const { extract } = await db
    const text = 'Русский текст\r\n'.repeat(500)
    const before = await build(game, { 'scripts/dialogs.script': text, 'тест/данные.ltx': 'old', empty: '' })
    const after = await build(game, { 'тест/данные.ltx': 'new' }, before)
    assert.equal(Boolean(after.header), game !== 'soc')
    assert.equal(await (await extract(after.entries.get('тест/данные.ltx'))).text(), 'new')
    assert.equal(await (await extract(after.entries.get('scripts/dialogs.script'))).text(), text)
    assert.equal((await extract(after.entries.get('empty'))).size, 0)
    assert.ok(after.entries.get('scripts/dialogs.script').blob.size < text.length)
  })
test('X-Ray adaptive Huffman index from the OpenXRay encoder', async () => {
  const { indexBytes } = await db
  const compressed = Buffer.from('NgAAAPf+/18vr8//6MD2/n4/z8XoLfAFq/+9fdAl5c5akDQ=', 'base64')
  assert.equal(Buffer.from(indexBytes(compressed)).toString(), 'configs\\gameplay\\tasks.xml\n'.repeat(2))
  assert.throws(() => indexBytes(compressed.subarray(0, 20)))
})
test('invalid paths, malformed records and CRC mismatches fail closed', async () => {
  const { safe, parse, extract, crc } = await db
  for (const file of ['../outside', 'a/../test', '/a', 'x:y', 'a/NUL.txt', 'x\\y', 'a//b'])
    assert.throws(() => safe(file))
  assert.equal(await crc(new Blob(['123456789'])), 0xcbf43926)
  await assert.rejects(parse(new Blob([new Uint8Array(3)])))
  await assert.rejects(extract({ path: 'a', sum: 0, blob: new Blob(['x']), size: 1 }), /CRC/)
})

test('archive discovery respects game folders, excludes backups and orders patches last', async () => {
  const source = require('node:fs').readFileSync(__dirname + '/../js/game-sources.js', 'utf8')
  const discover = Function(
    source.slice(source.indexOf('async function gameArchives')) + ';return gameArchives',
  )()
  const dir = (files) => ({ kind: 'directory', entries: () => Object.entries(files) })
  const file = { kind: 'file' }
  const root = dir({
    'gamedata.db0': file,
    'gamedata.dbbackup': file,
    patches: dir({ 'xpatch_10.db': file, 'xpatch_2.db': file }),
    'compass-backups': dir({ 'gamedata.db1': file }),
    resources: dir({ 'configs.db': file, 'configs.db.bak': file }),
  })
  assert.deepEqual(
    (await discover(root, { version: 8 })).map((e) => e.path),
    ['gamedata.db0'],
  )
  assert.deepEqual(
    (await discover(root, { version: 10 })).map((e) => e.path),
    ['resources/configs.db', 'gamedata.db0', 'patches/xpatch_2.db', 'patches/xpatch_10.db'],
  )
})

test('LZO verifies long runs without mistaking them for truncated input', async () => {
  const { extract } = await db
  const input = Buffer.alloc(1024 * 1024, 0x7f)
  const path = 'misc/test.bin'
  const archive = await build('soc', { [path]: input })
  const entry = archive.entries.get(path)
  assert.ok(entry.blob.size < 8192)
  assert.deepEqual(Buffer.from(await (await extract(entry)).arrayBuffer()), input)
  await assert.rejects(extract({ ...entry, blob: entry.blob.slice(0, -2) }), /LZO · misc\/test.bin/)
  await assert.rejects(extract({ ...entry, size: 100000 }), /LZO/)
})

test('OGSR stream reader receives raw OGM data even when rebuilding a compressed volume', async () => {
  const { extract } = await db
  const path = 'textures/ui/ui_mm_main_back_crop.ogm'
  const input = Buffer.alloc(65000, 0x77)
  const old = await build('soc', { 'misc/old.bin': input })
  const entry = old.entries.get('misc/old.bin')
  assert.ok(entry.blob.size < input.length)
  old.entries.delete('misc/old.bin')
  old.entries.set(path, { ...entry, path })
  for (const game of ['soc', 'cs', 'cop']) {
    const result = await build(
      game,
      { [path]: input, 'sounds/sound.OGG': input, 'levels/l01_escape/level.geom': input },
      game === 'soc' ? old : null,
    )
    for (const file of result.entries.values()) {
      if (file.dir) continue
      assert.equal(file.blob.size, file.size)
      assert.deepEqual(Buffer.from(await (await extract(file)).arrayBuffer()), input)
    }
  }
})
