import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import ModalResizeHandles from './ModalResizeHandles'
import useModalMove from './useModalMove'

export default function Modal({ title, onClose, children, error, className = '', footer, movable = false }) {
  const dialog = useRef(null)
  const moveHandlers = useModalMove(dialog, movable)
  // Capture before children's autoFocus runs during the commit phase.
  const previousFocus = useRef(typeof document === 'undefined' ? null : document.activeElement)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    const restoreFocus = previousFocus.current
    element.showModal()
    const initialFocus =
      element.querySelector('[data-autofocus], [autofocus]') ||
      element.querySelector(
        'input:not([type="checkbox"]):not([type="radio"]):not([disabled]), textarea:not([disabled]), select:not([disabled])',
      )
    initialFocus?.focus()
    return () => {
      element.close()
      const target = restoreFocus?.isConnected && !restoreFocus.closest('[hidden], [inert]')
        ? restoreFocus
        : document.getElementById('navigation-toggle')
      target?.focus({ preventScroll: true })
    }
  }, [])

  return (
    <dialog
      className={`modal ${className}`}
      ref={dialog}
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        // Handle Escape explicitly as well as native dialog cancellation. Inner
        // controls (for example note search) can consume their own Escape first.
        if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.nativeEvent.isComposing) return
        const topmost = [...event.currentTarget.ownerDocument.querySelectorAll('dialog[open]')].at(-1)
        if (topmost !== event.currentTarget) return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal-body">
        <div className={`modal-heading${movable ? ' modal-heading-movable' : ''}`} {...moveHandlers}>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        {error && (
          <p className="storage-error" role="alert">
            {error}
          </p>
        )}
        {children}
      </div>
      {footer}
      <ModalResizeHandles dialogRef={dialog} />
    </dialog>
  )
}
