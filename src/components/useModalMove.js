import { useCallback, useEffect, useRef } from 'react'
import { applyModalBounds, constrainModalBounds } from './modalResize.js'

export default function useModalMove(dialogRef, enabled) {
  const drag = useRef(null)
  const frame = useRef(null)
  const paint = useCallback(() => {
    frame.current = null
    const current = drag.current
    if (!current) return
    applyModalBounds(current.dialog, constrainModalBounds({
      ...current.origin,
      left: current.origin.left + current.dx,
      top: current.origin.top + current.dy,
    }, current.dialog.ownerDocument.defaultView))
  }, [])
  const finish = useCallback(event => {
    const current = drag.current
    if (!current || (event?.pointerId !== undefined && event.pointerId !== current.pointerId)) return
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    if (current.dx || current.dy) paint()
    drag.current = null
    current.dialog.classList.remove('is-moving')
    if (current.target.hasPointerCapture?.(current.pointerId)) current.target.releasePointerCapture(current.pointerId)
  }, [paint])

  useEffect(() => {
    window.addEventListener('resize', finish)
    window.addEventListener('blur', finish)
    return () => {
      window.removeEventListener('resize', finish)
      window.removeEventListener('blur', finish)
      finish()
    }
  }, [finish])

  if (!enabled) return {}
  return {
    onPointerDown(event) {
      if (event.button !== 0 || drag.current || event.target.closest('button, input, textarea, select, a, [contenteditable="true"]')) return
      const dialog = dialogRef.current
      if (!dialog || dialog.classList.contains('is-resizing')) return
      event.preventDefault()
      // Copy explicit fields: DOMRect properties are not enumerable in every browser.
      const { left, top, width, height } = dialog.getBoundingClientRect()
      drag.current = { dialog, target: event.currentTarget, pointerId: event.pointerId, origin: { left, top, width, height }, x: event.clientX, y: event.clientY, dx: 0, dy: 0 }
      dialog.classList.add('is-moving')
      event.currentTarget.setPointerCapture?.(event.pointerId)
    },
    onPointerMove(event) {
      const current = drag.current
      if (!current || event.pointerId !== current.pointerId) return
      current.dx = event.clientX - current.x
      current.dy = event.clientY - current.y
      if (frame.current === null) frame.current = requestAnimationFrame(paint)
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onLostPointerCapture: finish,
  }
}
