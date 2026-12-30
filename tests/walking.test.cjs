const test = require('node:test')
const assert = require('node:assert/strict')
const T = require('../vendor/three.min.js')
const walker = require('../js/walking.js')
test('walk follows steps, stops at walls and stays on the floor', () => {
  const meshes = []
  function block(x, y, width, height) {
    const g = new T.BoxGeometry(width, height, 5)
    g.translate(x, y, 0)
    g.computeBoundingBox()
    meshes.push(new T.Mesh(g, new T.MeshBasicMaterial({ side: T.DoubleSide })))
  }
  block(0, -0.5, 10, 1)
  block(2.5, 0.15, 5, 0.3)
  block(2, 2, 0.2, 4)
  const positions = [],
    indices = []
  for (const { geometry: g } of meshes) {
    const offset = positions.length / 3
    for (const i of g.index.array) indices.push(i + offset)
    positions.push(...g.attributes.position.array)
  }
  const level = new T.BufferGeometry()
  level.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  level.setIndex(indices)
  level.computeBoundingBox()
  const w = walker(T, [new T.Mesh(level)]),
    p = new T.Vector3(-2, 7, 0)
  assert.ok(w.snap(p))
  assert.equal(p.y, 1.7)
  w.move(p, 0, 1, 0, 3)
  assert.ok(Math.abs(p.y - 2) < 0.01)
  w.move(p, 0, 1, 0, 3)
  assert.ok(p.x < 1.9 && p.x > 1.4)
  w.move(p, 0, -1, 0, 3)
  assert.equal(p.y, 1.7)
})
