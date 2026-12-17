import test from 'node:test'
import assert from 'node:assert/strict'
import { constrainModalBounds, resizeModalBounds } from '../src/components/modalResize.js'
import { uiHarness } from './helpers/uiHarness.js'

const origin = { left: 200, top: 150, width: 470, height: 400 }
const viewport = { innerWidth: 1200, innerHeight: 900 }

test('task windows move by their title, stay on screen, ignore controls and other pointers, and still resize', async () => {
  let closed = 0
  const ui = await uiHarness('modal-move-task', { module: '/src/components/TaskModal.jsx', props: { onSave() {}, onClose() { closed++ } } })
  try {
    await ui.mount()
    const dialog = document.querySelector('dialog')
    const heading = dialog.querySelector('.modal-heading')
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    dialog.getBoundingClientRect = () => Object.fromEntries(Object.entries(origin).map(([key, fallback]) => [key, parseFloat(dialog.style[key]) || fallback]))
    function pointer(target, type, x, y, pointerId = 1) {
      const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true })
      Object.defineProperty(event, 'pointerId', { value: pointerId })
      target.dispatchEvent(event)
    }
    await ui.act(async () => {
      pointer(heading.querySelector('h2'), 'pointerdown', 250, 180)
      pointer(heading, 'pointermove', 350, 230, 2)
      pointer(heading, 'pointerup', 350, 230, 2)
    })
    assert.equal(dialog.style.left, '')
    await ui.act(async () => {
      pointer(heading, 'pointermove', 350, 230)
      pointer(heading, 'pointerup', 350, 230)
    })
    assert.equal(dialog.style.left, '300px')
    assert.equal(dialog.style.top, '200px')
    assert.equal(dialog.style.width, '470px')
    assert.equal(dialog.style.height, '400px')
    assert.equal(dialog.classList.contains('is-moving'), false)
    await ui.act(async () => {
      pointer(heading, 'pointerdown', 350, 230)
      pointer(heading, 'pointermove', 5000, -5000)
      pointer(heading, 'pointercancel', 5000, -5000)
    })
    assert.equal(dialog.style.left, '718px')
    assert.equal(dialog.style.top, '12px')
    const geometry = dialog.style.cssText
    await ui.act(async () => {
      pointer(ui.byLabel('Close dialog'), 'pointerdown', 700, 30)
      pointer(heading, 'pointermove', 100, 100)
      pointer(heading, 'pointerup', 100, 100)
    })
    assert.equal(dialog.style.cssText, geometry)
    assert.equal(closed, 0)
    await ui.act(async () => ui.byLabel('Resize dialog from bottom edge').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })))
    assert.equal(dialog.style.height, '432px')
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    await ui.act(async () => window.dispatchEvent(new Event('resize')))
    assert.equal(dialog.style.left, '12px')
    assert.equal(dialog.style.width, '366px')
    await ui.click(ui.byLabel('Close dialog'))
    assert.equal(closed, 1)
  } finally { await ui.close() }
})

test('each modal edge keeps the opposite edge fixed and respects minimum size and viewport limits', () => {
  assert.deepEqual(resizeModalBounds(origin, 'right', 100, 70, viewport), { ...origin, width: 570 })
  assert.deepEqual(resizeModalBounds(origin, 'bottom', 100, 70, viewport), { ...origin, height: 470 })
  assert.deepEqual(resizeModalBounds(origin, 'left', -100, 70, viewport), { ...origin, left: 100, width: 570 })
  assert.deepEqual(resizeModalBounds(origin, 'top', 100, -70, viewport), { ...origin, top: 80, height: 470 })
  const left = resizeModalBounds(origin, 'left', 5000, 0, viewport)
  assert.equal(left.width, 280)
  assert.equal(left.left + left.width, origin.left + origin.width)
  const top = resizeModalBounds(origin, 'top', 0, 5000, viewport)
  assert.equal(top.height, 200)
  assert.equal(top.top + top.height, origin.top + origin.height)
  assert.equal(resizeModalBounds(origin, 'right', 5000, 0, viewport).width, 988)
  assert.equal(resizeModalBounds(origin, 'bottom', 0, 5000, viewport).height, 738)
  assert.deepEqual(constrainModalBounds(origin, { innerWidth: 320, innerHeight: 240 }), { width: 296, height: 216, left: 12, top: 12 })
})

test('ordinary modals resize by edge with pointer and keyboard, stay fixed by the title, reset, and retain close behavior', async () => {
  let closed = 0
  const ui = await uiHarness('modal-resize-project', { module: '/src/components/ProjectModal.jsx', props: { onSave() {}, onClose() { closed++ } } })
  try {
    await ui.mount()
    const dialog = document.querySelector('dialog')
    assert.equal(dialog.querySelectorAll('.modal-resize-edge').length, 4)
    assert.equal(dialog.querySelector('.document-resize-handle'), null)
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    dialog.getBoundingClientRect = () => Object.fromEntries(Object.entries(origin).map(([key, fallback]) => [key, parseFloat(dialog.style[key]) || fallback]))
    const left = ui.byLabel('Resize dialog from left edge', dialog)
    let captured = false
    left.setPointerCapture = () => { captured = true }
    left.hasPointerCapture = () => captured
    left.releasePointerCapture = () => { captured = false }
    function pointer(target, type, x, y, pointerId = 1) {
      const event = new ui.dom.window.MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true })
      Object.defineProperty(event, 'pointerId', { value: pointerId })
      target.dispatchEvent(event)
    }
    await ui.act(async () => pointer(left, 'pointerdown', 200, 200))
    assert.equal(captured, true)
    await ui.act(async () => pointer(left, 'pointermove', 100, 230))
    await ui.act(async () => pointer(left, 'pointerup', 100, 230))
    assert.equal(dialog.style.width, '570px')
    assert.equal(dialog.style.left, '100px')
    assert.equal(dialog.style.top, '150px')
    assert.equal(dialog.style.height, '400px')
    assert.equal(captured, false)
    assert.equal(closed, 0, 'Resizing never dismisses the modal')
    const title = dialog.querySelector('.modal-heading')
    const geometry = dialog.style.cssText
    await ui.act(async () => {
      pointer(title, 'pointerdown', 300, 180)
      pointer(title, 'pointermove', 500, 300)
      pointer(title, 'pointerup', 500, 300)
    })
    assert.equal(dialog.style.cssText, geometry, 'Title-bar dragging does not move the dialog')
    const right = ui.byLabel('Resize dialog from right edge', dialog)
    await ui.act(async () => right.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true })))
    assert.equal(dialog.style.width, '578px')
    await ui.act(async () => {
      pointer(left, 'pointerdown', 100, 200)
      pointer(left, 'pointermove', 80, 200, 2)
      pointer(left, 'pointercancel', 80, 200)
    })
    assert.equal(dialog.style.width, '578px', 'Other pointers cannot resize the active dialog')
    assert.equal(dialog.classList.contains('is-resizing'), false)
    await ui.act(async () => right.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })))
    assert.equal(dialog.style.width, '')
    assert.equal(dialog.classList.contains('is-resized'), false)
    await ui.act(async () => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    assert.equal(closed, 1)
  } finally { await ui.close() }
})
