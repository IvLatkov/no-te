import test from 'node:test'
import assert from 'node:assert/strict'
import { uiHarness } from './helpers/uiHarness.js'
import { workflowFixture, DAY } from './helpers/workflowFixture.js'

// jsdom has no native DragEvent/DataTransfer. Exercise React's actual handlers
// through bubbling DOM events; persistence goes through App and the cloud store.
// These tests do not claim native drag rendering, touch or browser hit testing.
function transfer() {
  const data = new Map()
  return {
    effectAllowed: 'uninitialized', dropEffect: 'none', images: [],
    setData: (type, value) => data.set(type, value),
    getData: type => data.get(type) || '',
    setDragImage(node, x, y) { this.images.push({ node, x, y }) },
  }
}

async function dragEvent(ui, target, type, dataTransfer) {
  assert.ok(target, `${type} target exists`)
  const event = new ui.dom.window.Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  await ui.act(async () => target.dispatchEvent(event))
  return event
}

const panel = status => document.querySelector(`[aria-labelledby="dashboard-${status}"]`)
const card = title => document.querySelector(`[aria-label="Open task ${title}"]`)
const writes = db => db.calls.filter(call => call.op !== 'select')

async function choose(ui, name = 'Workflow') {
  await ui.click(document.querySelector('.dashboard-project-picker > button'))
  await ui.click(ui.byText(name, document.querySelector('#dashboard-project-options')))
  await ui.waitFor(() => document.querySelector('#dashboard-project-heading')?.textContent === name)
}

async function mount(ui) {
  await ui.mount()
  await ui.waitFor(() => document.querySelector('.dashboard-project-options li'))
  if (!document.querySelector('.dashboard-project-panels')) await choose(ui)
}

async function start(ui, title, data = transfer()) {
  const source = card(title)
  assert.equal(source.draggable, true)
  assert.equal((await dragEvent(ui, source, 'dragstart', data)).defaultPrevented, false)
  assert.equal(data.effectAllowed, 'move')
  assert.equal(data.images.length, 1)
  await ui.waitFor(() => !data.images[0].node.isConnected)
  return data
}

async function drop(ui, status, data, accepted = true) {
  const over = await dragEvent(ui, panel(status), 'dragover', data)
  assert.equal(over.defaultPrevented, accepted, 'only a valid target accepts dragover')
  if (accepted) assert.equal(data.dropEffect, 'move')
  const event = await dragEvent(ui, panel(status), 'drop', data)
  assert.equal(event.defaultPrevented, accepted, 'only a valid drop is consumed')
}

function harness(name, db) {
  return uiHarness(`dashboard-drag-${name}`, { module: '/src/App.jsx', props: { client: db, configError: '' } })
}

test('dashboard drag persists To Do ↔ Done across remounts with scoped status-only writes and intact links', async () => {
  const { db, project, todo, linked } = workflowFixture()
  db.task_notes.push({ task_id: todo.id, note_id: linked.id })
  db.task_tags.push({ task_id: todo.id, tag_id: db.tags[0].id })
  const preserved = structuredClone([db.notes, db.task_notes, db.task_tags])
  const original = structuredClone(todo)
  const ui = await harness('roundtrip', db)
  try {
    await mount(ui)
    for (const status of ['done', 'todo']) {
      const data = await start(ui, todo.title)
      assert.equal(data.getData('application/x-no-te-task'), todo.id)
      await drop(ui, status, data)
      await ui.waitFor(() => panel(status)?.contains(card(todo.title)) && card(todo.title)?.draggable)
      assert.equal(todo.status, status)
      assert.equal(document.querySelector('dialog'), null, 'dragging does not open task details')
      if (status === 'done') {
        assert.equal(todo.completed_at, new Date(db.serverTime).toISOString())
        assert.equal(Date.parse(todo.archives_at) - Date.parse(todo.completed_at), 7 * DAY)
      } else {
        assert.equal(todo.completed_at, null)
        assert.equal(todo.archives_at, null)
      }
      await mount(ui)
      await ui.waitFor(() => panel(status)?.contains(card(todo.title)))
      assert.equal(document.querySelector('#dashboard-project-heading').textContent, project.name)
    }
    assert.equal(writes(db).length, 2)
    for (const [index, call] of writes(db).entries()) {
      assert.equal(call.table, 'tasks')
      assert.equal(call.op, 'update')
      assert.deepEqual(call.values, { status: index === 0 ? 'done' : 'todo' })
      assert.ok(call.filters.some(([field, value]) => field === 'id' && value === todo.id))
      assert.ok(call.filters.some(([field, value]) => field === 'project_id' && value === project.id))
    }
    for (const field of ['title', 'description', 'implementation_notes', 'created_at']) assert.equal(todo[field], original[field])
    assert.deepEqual([db.notes, db.task_notes, db.task_tags], preserved)
  } finally { await ui.close() }
})

test('failed dashboard drag leaves the saved column intact; reload and a fresh retry persist once', async () => {
  const { db, todo } = workflowFixture()
  const ui = await harness('retry', db)
  try {
    await mount(ui)
    db.failure = call => call.table === 'tasks' && call.op === 'update' ? new TypeError('Failed to fetch') : null
    await drop(ui, 'done', await start(ui, todo.title))
    await ui.waitFor(() => document.querySelector('.storage-error') && card(todo.title)?.draggable)
    assert.equal(todo.status, 'todo')
    assert.ok(panel('todo').contains(card(todo.title)))
    assert.match(document.querySelector('.storage-error').textContent, /reload before retrying/i)
    db.failure = null
    await ui.click(ui.byText('Reload cloud data'))
    await ui.waitFor(() => !document.querySelector('.storage-error') && card(todo.title)?.draggable)
    await drop(ui, 'done', await start(ui, todo.title))
    await ui.waitFor(() => panel('done')?.contains(card(todo.title)) && card(todo.title)?.draggable)
    await mount(ui)
    assert.ok(panel('done').contains(card(todo.title)))
    assert.equal(todo.status, 'done')
    assert.equal(writes(db).length, 2, 'one failed attempt and one explicit retry')
    assert.equal(db.tasks.filter(task => task.id === todo.id).length, 1)
  } finally { await ui.close() }
})

test('cancelled, same-column and external dashboard drops never write or reuse a cancelled drag', async () => {
  const { db, todo } = workflowFixture()
  const before = structuredClone(db.tasks)
  const ui = await harness('cancel', db)
  try {
    await mount(ui)
    const data = await start(ui, todo.title)
    await drop(ui, 'todo', data, false)
    await dragEvent(ui, card(todo.title), 'dragend', data)
    await drop(ui, 'done', data, false)
    const external = transfer()
    external.setData('application/x-no-te-task', todo.id)
    await drop(ui, 'done', external, false)
    assert.deepEqual(db.tasks, before)
    assert.equal(writes(db).length, 0)
    assert.equal(document.querySelector('dialog'), null)
    // A completed drop consumes its drag state as well.
    await drop(ui, 'done', await start(ui, todo.title))
    await ui.waitFor(() => card(todo.title)?.draggable && panel('done')?.contains(card(todo.title)))
    await drop(ui, 'todo', data, false)
    assert.equal(writes(db).length, 1)
  } finally { await ui.close() }
})

test('switching dashboard projects during a drag rejects the stale payload in both projects', async () => {
  const { db, project, todo } = workflowFixture()
  const other = { ...project, id: crypto.randomUUID(), name: 'Other project' }
  const otherTask = { ...todo, id: crypto.randomUUID(), project_id: other.id, title: 'Other task' }
  db.projects.push(other)
  db.tasks.push(otherTask)
  const ui = await harness('project-switch', db)
  try {
    await mount(ui)
    const data = await start(ui, todo.title)
    await choose(ui, other.name)
    await drop(ui, 'done', data, false)
    await choose(ui, project.name)
    await drop(ui, 'done', data, false)
    assert.equal(writes(db).length, 0)
    await choose(ui, other.name)
    await drop(ui, 'done', await start(ui, otherTask.title))
    await ui.waitFor(() => card(otherTask.title)?.draggable && panel('done')?.contains(card(otherTask.title)))
    assert.equal(todo.status, 'todo')
    assert.equal(otherTask.status, 'done')
    assert.equal(writes(db).length, 1)
    assert.ok(writes(db)[0].filters.some(([field, value]) => field === 'project_id' && value === other.id))
  } finally { await ui.close() }
})

test('dashboard read-only refresh failure blocks new and already-started drags until reload', async () => {
  const { db, todo } = workflowFixture()
  const ui = await harness('read-only', db)
  try {
    await mount(ui)
    const data = await start(ui, todo.title)
    db.failure = call => call.table === 'tasks' && call.op === 'select' ? new TypeError('Failed to fetch') : null
    await ui.act(async () => window.dispatchEvent(new Event('focus')))
    await ui.waitFor(() => document.querySelector('.storage-error') && card(todo.title)?.draggable === false)
    assert.equal((await dragEvent(ui, card(todo.title), 'dragstart', transfer())).defaultPrevented, true)
    await drop(ui, 'done', data, false)
    assert.equal(writes(db).length, 0)
    assert.equal(todo.status, 'todo')
    db.failure = null
    await ui.click(ui.byText('Reload cloud data'))
    await ui.waitFor(() => card(todo.title)?.draggable)
    await drop(ui, 'done', data, false)
    await drop(ui, 'done', await start(ui, todo.title))
    await ui.waitFor(() => card(todo.title)?.draggable && panel('done')?.contains(card(todo.title)))
    assert.equal(writes(db).length, 1)
  } finally { await ui.close() }
})

test('an in-flight dashboard move disables dragging and rejects duplicate writes', async () => {
  const { db, todo } = workflowFixture()
  const ui = await harness('pending', db)
  let release
  const pending = new Promise(resolve => { release = resolve })
  try {
    await mount(ui)
    db.pause = call => call.table === 'tasks' && call.op === 'update' ? pending : undefined
    const data = await start(ui, todo.title)
    await drop(ui, 'done', data)
    await ui.waitFor(() => writes(db).length === 1 && card(todo.title)?.draggable === false)
    assert.equal(todo.status, 'todo', 'pending write is not displayed as saved')
    assert.ok(panel('todo').contains(card(todo.title)))
    assert.equal((await dragEvent(ui, card(todo.title), 'dragstart', transfer())).defaultPrevented, true)
    await drop(ui, 'done', data, false)
    await ui.act(async () => release())
    await ui.waitFor(() => card(todo.title)?.draggable && panel('done')?.contains(card(todo.title)))
    assert.equal(writes(db).length, 1)
    assert.equal(todo.status, 'done')
  } finally { release(); await ui.close() }
})

test('server archive boundary during a dashboard drag rejects reopening and preserves documentation', async () => {
  const { db, done, archived } = workflowFixture()
  done.completed_at = new Date(db.serverTime - 7 * DAY + 1000).toISOString()
  done.archives_at = new Date(db.serverTime + 1000).toISOString()
  const preserved = structuredClone([db.notes, db.task_notes, db.task_tags])
  const ui = await harness('archive-boundary', db)
  try {
    await mount(ui)
    assert.equal(card(archived.title), null, 'already archived tasks cannot be dragged')
    const data = await start(ui, done.title)
    db.serverTime += 999
    await ui.act(async () => window.dispatchEvent(new Event('focus')))
    await ui.waitFor(() => db.calls.filter(call => call.table === 'tasks' && call.op === 'select').length >= 2)
    assert.ok(panel('done').contains(card(done.title)), 'task remains active just before the deadline')
    db.serverTime += 1
    await ui.act(async () => window.dispatchEvent(new Event('focus')))
    await ui.waitFor(() => !card(done.title))
    await drop(ui, 'todo', data, false)
    assert.equal(writes(db).length, 0)
    assert.equal(done.status, 'done')
    await ui.click(ui.byText('Archived', panel('done')))
    assert.ok(ui.byLabel(`Open archived task ${done.title}`))
    assert.ok(ui.byLabel(`Open archived task ${archived.title}`))
    assert.deepEqual([db.notes, db.task_notes, db.task_tags], preserved)
  } finally { await ui.close() }
})

test('an external status refresh during a dashboard drag makes a now-same-column drop a no-op', async () => {
  const { db, todo } = workflowFixture()
  const ui = await harness('external-status', db)
  try {
    await mount(ui)
    const data = await start(ui, todo.title)
    todo.status = 'done'
    todo.completed_at = new Date(db.serverTime).toISOString()
    todo.archives_at = new Date(db.serverTime + 7 * DAY).toISOString()
    await ui.act(async () => window.dispatchEvent(new Event('focus')))
    await ui.waitFor(() => panel('done')?.contains(card(todo.title)))
    await drop(ui, 'done', data, false)
    assert.equal(writes(db).length, 0)
    assert.equal(todo.status, 'done')
  } finally { await ui.close() }
})
