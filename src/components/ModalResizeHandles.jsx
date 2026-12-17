import { useCallback, useEffect, useId, useRef } from 'react'
import { applyModalBounds, constrainModalBounds, resetModalSize, resizeModalBounds } from './modalResize.js'

export default function ModalResizeHandles({ dialogRef }) {
  const hintId = useId()
  const drag = useRef(null)
  const frame = useRef(null)
  const paint = useCallback(() => {
    frame.current = null
    const current = drag.current
    if (current) applyModalBounds(current.dialog, resizeModalBounds(current.origin, current.edge, current.dx, current.dy, current.dialog.ownerDocument.defaultView))
  }, [])
  const finish = useCallback(event => {
    const current = drag.current
    if (!current || (event?.pointerId !== undefined && event.pointerId !== current.pointerId)) return
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    paint()
    drag.current = null
    current.dialog.classList.remove('is-resizing')
    if (current.target.hasPointerCapture?.(current.pointerId)) current.target.releasePointerCapture(current.pointerId)
  }, [paint])

  useEffect(() => {
    function viewportChanged() {
      finish()
      const dialog = dialogRef.current
      if (dialog?.classList.contains('is-resized')) applyModalBounds(dialog, constrainModalBounds(dialog.getBoundingClientRect(), dialog.ownerDocument.defaultView))
    }
    window.addEventListener('resize', viewportChanged)
    return () => {
      window.removeEventListener('resize', viewportChanged)
      finish()
    }
  }, [dialogRef, finish])

  return <>
    <span id={hintId} className="visually-hidden">Drag an edge to resize. Use arrow keys on a focused edge; Home resets the size.</span>
    {['top', 'right', 'bottom', 'left'].map(edge => <button
      key={edge}
      type="button"
      className={`modal-resize-edge modal-resize-${edge}`}
      aria-label={`Resize dialog from ${edge} edge`}
      aria-describedby={hintId}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return
        const dialog = dialogRef.current
        if (!dialog || dialog.classList.contains('is-moving')) return
        event.preventDefault()
        event.currentTarget.focus({ preventScroll: true })
        drag.current = { dialog, edge, target: event.currentTarget, pointerId: event.pointerId, origin: dialog.getBoundingClientRect(), x: event.clientX, y: event.clientY, dx: 0, dy: 0 }
        dialog.classList.add('is-resizing')
        event.currentTarget.setPointerCapture?.(event.pointerId)
      }}
      onPointerMove={event => {
        const current = drag.current
        if (!current || event.pointerId !== current.pointerId) return
        current.dx = event.clientX - current.x
        current.dy = event.clientY - current.y
        if (frame.current === null) frame.current = requestAnimationFrame(paint)
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onKeyDown={event => {
        const dialog = dialogRef.current
        if (!dialog) return
        if (event.key === 'Home') {
          event.preventDefault()
          finish()
          resetModalSize(dialog)
          return
        }
        const horizontal = edge === 'left' || edge === 'right'
        const directions = horizontal ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 }
        const direction = directions[event.key]
        if (!direction) return
        event.preventDefault()
        const delta = direction * (event.shiftKey ? 8 : 32)
        applyModalBounds(dialog, resizeModalBounds(dialog.getBoundingClientRect(), edge, horizontal ? delta : 0, horizontal ? 0 : delta, dialog.ownerDocument.defaultView))
      }}
    />)}
  </>
}
