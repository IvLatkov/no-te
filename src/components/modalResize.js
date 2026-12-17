const gutter = 12
const clamp = (value, min, max) => Math.max(min, Math.min(value, max))

export function constrainModalBounds(bounds, viewport) {
  const maxWidth = Math.max(1, viewport.innerWidth - gutter * 2)
  const maxHeight = Math.max(1, viewport.innerHeight - gutter * 2)
  const width = clamp(bounds.width, Math.min(280, maxWidth), maxWidth)
  const height = clamp(bounds.height, Math.min(200, maxHeight), maxHeight)
  return {
    width, height,
    left: clamp(bounds.left, gutter, Math.max(gutter, viewport.innerWidth - width - gutter)),
    top: clamp(bounds.top, gutter, Math.max(gutter, viewport.innerHeight - height - gutter)),
  }
}

export function resizeModalBounds(origin, edge, dx, dy, viewport) {
  const bounds = constrainModalBounds(origin, viewport)
  const right = bounds.left + bounds.width
  const bottom = bounds.top + bounds.height
  const minWidth = Math.min(280, bounds.width)
  const minHeight = Math.min(200, bounds.height)
  if (edge === 'left') {
    bounds.left = clamp(bounds.left + dx, gutter, right - minWidth)
    bounds.width = right - bounds.left
  } else if (edge === 'right') {
    bounds.width = clamp(bounds.width + dx, minWidth, Math.max(minWidth, viewport.innerWidth - gutter - bounds.left))
  } else if (edge === 'top') {
    bounds.top = clamp(bounds.top + dy, gutter, bottom - minHeight)
    bounds.height = bottom - bounds.top
  } else if (edge === 'bottom') {
    bounds.height = clamp(bounds.height + dy, minHeight, Math.max(minHeight, viewport.innerHeight - gutter - bounds.top))
  }
  return bounds
}

export function applyModalBounds(dialog, bounds) {
  Object.assign(dialog.style, {
    position: 'fixed', margin: '0px', right: 'auto', bottom: 'auto',
    ...Object.fromEntries(Object.entries(bounds).map(([key, value]) => [key, `${value}px`])),
  })
  dialog.classList.add('is-resized')
}

export function resetModalSize(dialog) {
  if (!dialog) return
  for (const property of ['width', 'height', 'position', 'left', 'top', 'right', 'bottom', 'margin']) dialog.style.removeProperty(property)
  dialog.classList.remove('is-resized')
}
