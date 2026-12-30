const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const T = require('../vendor/three.min.js')
const source = fs.readFileSync(__dirname + '/../js/flight.js', 'utf8')
const setSpawnRotation = Function(
  source.slice(source.indexOf('function setSpawnRotation('), source.indexOf('function syncModels(')) +
    '\nreturn setSpawnRotation',
)()

// Basis vectors of Fmatrix::setXYZ, converted to the renderer's world axes.
function verifyRotation(angles) {
  const [p, h, b] = angles
  const [sp, sh, sb] = angles.map(Math.sin)
  const [cp, ch, cb] = [p, h, b].map(Math.cos)
  const expected = [
    [ch * cb - sp * sh * sb, -cp * sb, -sp * ch * sb - sh * cb],
    [sp * sh * cb + ch * sb, cp * cb, sp * ch * cb - sh * sb],
    [-cp * sh, sp, -cp * ch],
  ]
  const object = new T.Group()
  object.position.set(3, 4, -5)
  object.scale.z = -1
  setSpawnRotation(object, angles)
  object.updateMatrixWorld()
  for (let axis = 0; axis < 3; axis++) {
    const actual = new T.Vector3().setFromMatrixColumn(object.matrixWorld, axis)
    assert.ok(actual.distanceTo(new T.Vector3(...expected[axis])) < 1e-10, String(angles))
  }
  assert.deepEqual(object.position.toArray(), [3, 4, -5])
}

test('lab_primary_switcher bases follow the X-Ray tilt on angled panels', () => {
  verifyRotation([0.4050612151622772, 0.16380757093429565, 0.000006758726158295758])
  verifyRotation([0.3805980682373047, 1.5707963705062866, 0])
})
test('spawn rotations preserve the X-Ray basis with pitch, yaw and bank', () => {
  for (const angles of [
    [0, 0, 0],
    [0, Math.PI / 2, 0],
    [0, 0, Math.PI / 2],
    [0.8, -2.1, 1.4],
  ])
    verifyRotation(angles)
})

test('selection corners follow a tilted, offset model through rotation and movement', () => {
  const alignOutline = Function(
    source.slice(source.indexOf('function alignOutline('), source.indexOf('function syncModels(')) +
      '\nreturn alignOutline',
  )()
  const template = new T.Group()
  template.add(new T.Mesh(new T.BoxGeometry(4, 2, 0.2).translate(1, 0, 2)))
  const obj = template.clone()
  obj.scale.z = -1
  const frame = new T.Group()
  const helper = new T.Box3Helper(new T.Box3())
  frame.add(helper)
  for (const angles of [[0.405, 0.164, 0], [0, 1.2, -0.1]]) {
    obj.position.x += 5
    setSpawnRotation(obj, angles)
    alignOutline(frame, helper, template, obj)
    frame.updateMatrixWorld(true)
    obj.updateMatrixWorld(true)
    const positions = helper.geometry.attributes.position
    for (let i = 0; i < positions.count; i++) {
      const corner = new T.Vector3().fromBufferAttribute(positions, i)
      const local = obj.worldToLocal(helper.localToWorld(corner))
      assert.ok(Math.abs(Math.abs(local.x - 1) - 2) < 1e-6)
      assert.ok(Math.abs(Math.abs(local.y) - 1) < 1e-6)
      assert.ok(Math.abs(Math.abs(local.z - 2) - 0.1) < 1e-6)
    }
  }
})
