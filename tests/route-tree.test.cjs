const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const routeOwners = Function(
  fs.readFileSync(__dirname + '/../js/route-tree.js', 'utf8') + ';return routeOwners',
)()

test('route groups prefer explicit assignments, then the longest complete object name', () => {
  const camp = { name: 'esc_base', kind: 6, v: {} }
  const guard = {
    name: 'esc_base_guard',
    kind: 0,
    v: { custom_data: '[walker]\npath_walk = patrol_1 ; ignored' },
  }
  const beast = { name: 'esc_dog', kind: 13, v: { custom_data: '[mob_home]\npath_home = esc_base_home' } }
  const owner = routeOwners([camp, guard, beast], new Set(['patrol_1', 'ignored', 'esc_base_home']))
  assert.equal(owner('ESC_BASE_cp_1_day_walk'), camp)
  assert.equal(owner('esc_base_guard_look'), guard)
  assert.equal(owner('patrol_1'), guard)
  assert.equal(owner('esc_base_home'), beast)
  assert.equal(owner('ignored'), null)
  assert.equal(owner('esc_basement'), null)
})

test('shared routes are not attributed to an arbitrary NPC', () => {
  const npcs = ['first', 'second'].map((name) => ({
    name,
    kind: 0,
    v: { custom_data: 'path_main = shared' },
  }))
  assert.equal(routeOwners(npcs, new Set(['shared']))('shared'), null)
})

test('bulk visibility affects all points on the current level independently of search and object filters', () => {
  const hidden = new Set(['other:1'])
  const routes = [{ points: [{ viewKey: 'a' }, { viewKey: 'b' }] }, { points: [{ viewKey: 'c' }] }]
  const list = { scrollTop: 120 }
  const toggle = Function(
    'project',
    'routes',
    '$',
    'filterRoutes',
    'hidden',
    fs.readFileSync(__dirname + '/../js/route-tree.js', 'utf8') +
      ';routeView().hidden = hidden; return setAllRoutesVisible',
  )(
    {},
    routes,
    () => list,
    () => {
      list.scrollTop = 0
    },
    hidden,
  )
  toggle(false)
  assert.deepEqual([...hidden], ['other:1', 'a', 'b', 'c'])
  toggle(true)
  assert.deepEqual([...hidden], ['other:1'])
  assert.equal(list.scrollTop, 120)
})
