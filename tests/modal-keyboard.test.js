import test from 'node:test'
import assert from 'node:assert/strict'
import { uiHarness } from './helpers/uiHarness.js'
import { workflowFixture } from './helpers/workflowFixture.js'

async function setup(name) {
  const fixture = workflowFixture()
  const ui = await uiHarness(`modal-keyboard-${name}`, {
    module: '/src/App.jsx', props: { client: fixture.db, configError: '' },
  })
  await ui.mount()
  await ui.waitFor(() => document.querySelector('.dashboard-project-options li'))
  await ui.click(document.querySelector('.dashboard-project-picker > button'))
  await ui.click(ui.byText('Workflow', document.querySelector('#dashboard-project-options')))
  return { ...fixture, ui }
}

async function escape(ui, target = document.activeElement, options = {}) {
  const event = new ui.dom.window.KeyboardEvent('keydown', {
    key: 'Escape', bubbles: true, cancelable: true, ...options,
  })
  await ui.act(async () => target.dispatchEvent(event))
  return event
}

test('Escape closes dashboard task dialogs from inputs, textareas and buttons and restores focus without saving', async () => {
  const { db, ui, todo } = await setup('task')
  try {
    for (const selector of ['#task-title', '#task-description', '[aria-label="Close dialog"]']) {
      const opener = ui.byLabel(`Open task ${todo.title}`)
      opener.focus()
      await ui.click(opener)
      await ui.waitFor(() => document.querySelector('#task-title'))
      const target = document.querySelector(`dialog ${selector}`)
      target.focus()
      assert.equal((await escape(ui, target)).defaultPrevented, true)
      await ui.waitFor(() => !document.querySelector('dialog'))
      assert.equal(document.activeElement, opener)
    }
    assert.ok(db.calls.every(call => call.op === 'select'))
  } finally { await ui.close() }
})

test('Escape dismisses only the topmost nested dialog and leaves the parent task open', async () => {
  const { ui, todo } = await setup('nested')
  try {
    const opener = ui.byLabel(`Open task ${todo.title}`)
    opener.focus()
    await ui.click(opener)
    await ui.waitFor(() => document.querySelector('#task-title'))
    const parent = document.querySelector('dialog')
    const link = ui.byText('Link Note', parent)
    link.focus()
    await ui.click(link)
    await ui.waitFor(() => document.querySelectorAll('dialog[open]').length === 2)
    await escape(ui)
    await ui.waitFor(() => document.querySelectorAll('dialog[open]').length === 1)
    assert.equal(document.querySelector('dialog'), parent)
    assert.equal(document.activeElement, link)
    await escape(ui)
    await ui.waitFor(() => !document.querySelector('dialog'))
    assert.equal(document.activeElement, opener)
  } finally { await ui.close() }
})

test('Escape preserves a note dialog and draft on save failure and closes after a successful retry', async () => {
  const { db, ui, independent } = await setup('note-save')
  try {
    const opener = ui.byLabel(`Open note ${independent.title}`)
    opener.focus()
    await ui.click(opener)
    await ui.waitFor(() => ui.editor())
    db.failure = call => call.table === 'notes' && call.op === 'update' ? new TypeError('Failed to fetch') : null
    await ui.input(document.querySelector('.note-title'), 'Unsaved keyboard draft')
    await escape(ui, document.querySelector('.note-title'))
    await ui.waitFor(() => document.querySelector('.save-status')?.textContent === 'Save failed')
    assert.ok(document.querySelector('.dashboard-note-dialog[open]'))
    assert.equal(document.querySelector('.note-title').value, 'Unsaved keyboard draft')
    assert.equal(independent.title, 'Independent guide')
    db.failure = null
    await escape(ui, document.querySelector('.note-title'))
    await ui.waitFor(() => !document.querySelector('dialog'))
    assert.equal(independent.title, 'Unsaved keyboard draft')
  } finally { await ui.close() }
})

test('composing Escape is ignored and native dialog cancellation still closes normally', async () => {
  const { ui, todo } = await setup('native')
  try {
    await ui.click(ui.byLabel(`Open task ${todo.title}`))
    await ui.waitFor(() => document.querySelector('#task-title'))
    assert.equal((await escape(ui, document.activeElement, { isComposing: true })).defaultPrevented, false)
    assert.ok(document.querySelector('dialog[open]'))
    await ui.act(async () => document.querySelector('dialog').dispatchEvent(new Event('cancel', { cancelable: true })))
    await ui.waitFor(() => !document.querySelector('dialog'))
  } finally { await ui.close() }
})

test('Escape closes global search from the close button as well as its search input', async () => {
  const { ui } = await setup('search')
  try {
    for (const selector of ['input', '[aria-label="Close dialog"]']) {
      const opener = ui.byLabel('Open global search')
      opener.focus()
      await ui.click(opener)
      await ui.waitFor(() => document.querySelector('.global-search-modal input'))
      const target = document.querySelector(`.global-search-modal ${selector}`)
      target.focus()
      await escape(ui, target)
      await ui.waitFor(() => !document.querySelector('dialog'))
      assert.equal(document.activeElement, opener)
    }
  } finally { await ui.close() }
})
