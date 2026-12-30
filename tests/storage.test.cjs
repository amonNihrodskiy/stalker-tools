// Exercise the write order with in-memory FileSystemHandle substitutes.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const saveLocal = Function(
  'window',
  'check',
  fs.readFileSync(__dirname + '/../js/storage.js', 'utf8') + ';return saveLocal',
)({}, assert.ok)
function fixture(failBackup = false) {
  const writes = []
  const files = new Map()
  const dir = {
    getDirectoryHandle: async (name) => {
      assert.equal(name, 'spawns')
      return dir
    },
    getFileHandle: async (name) => ({
      name,
      async getFile() {
        return new Blob([files.get(name)])
      },
      async createWritable() {
        let temp
        return {
          async write(data) {
            temp = data.slice()
          },
          async close() {
            writes.push(name)
            files.set(name, failBackup && name.endsWith('.bak') ? new Uint8Array() : temp)
          },
          async abort() {},
        }
      },
    }),
  }
  const original = Uint8Array.of(1, 2, 3),
    changed = Uint8Array.of(4, 5, 6)
  files.set('all.spawn', original)
  return { dir, files, writes, original, changed }
}
const test = require('node:test')
test('backup before replacing spawn', async () => {
  const { dir, files, writes, original, changed } = fixture()
  await saveLocal(dir, original, changed)
  assert.deepEqual(writes, ['all.spawn.bak', 'all.spawn'])
  assert.deepEqual(files.get('all.spawn.bak'), original)
  assert.deepEqual(files.get('all.spawn'), changed)
  await assert.rejects(saveLocal(dir, original, changed), /изменён вне/)
  assert.equal(writes.length, 2)
})
test('invalid backup leaves original intact', async () => {
  const { dir, files, writes, original, changed } = fixture(true)
  await assert.rejects(saveLocal(dir, original, changed), /проверить запись/)
  assert.deepEqual(writes, ['all.spawn.bak'])
  assert.deepEqual(files.get('all.spawn'), original)
})
