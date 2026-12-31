// X-Ray OGF v4. Read resource chunks independently from vertex and index formats.
export function modelResources(data) {
  const view = new DataView(data),
    decoder = new TextDecoder('windows-1251')
  const textures = new Set(),
    motions = new Set()
  function requireRange(ok) {
    if (!ok) throw Error('Некорректная модель OGF')
  }
  function chunks(start, end, visit) {
    while (start < end) {
      requireRange(start + 8 <= end)
      const id = view.getUint32(start, true),
        next = start + 8 + view.getUint32(start + 4, true)
      requireRange(next <= end)
      visit(id, start + 8, next)
      start = next
    }
  }
  function mesh(start, end, depth) {
    requireRange(depth < 12)
    let version
    chunks(start, end, (id, a, b) => {
      const strings = () => decoder.decode(new Uint8Array(data, a, b - a)).split('\0')
      if (id === 1) {
        requireRange(a < b)
        version = view.getUint8(a)
      }
      if (id === 2) textures.add(strings()[0])
      if (id === 9) chunks(a, b, (_, from, to) => mesh(from, to, depth + 1))
      if (id === 19) for (const name of strings()[0].split(',')) motions.add(name.trim())
      if (id === 24) {
        requireRange(b >= a + 4)
        const count = view.getUint32(a, true)
        a += 4
        const names = strings()
        requireRange(count < names.length)
        for (const name of names.slice(0, count)) motions.add(name.trim())
      }
    })
    requireRange(version === 4)
  }
  mesh(0, data.byteLength, 0)
  return { textures, motions }
}
