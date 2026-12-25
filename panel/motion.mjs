// Smooth count-up numbers and gliding tab pill indicator.

export const COUNT_MS = 400

export function easeOutCubic(t) {
  const k = Math.max(0, Math.min(1, t))
  return 1 - (1 - k) ** 3
}

const rootStores = new WeakMap()
const activeFrames = new WeakMap()

function getStore(root) {
  let store = rootStores.get(root)
  if (!store) {
    store = new Map()
    rootStores.set(root, store)
  }
  return store
}

function formatAnimatedValue(value, decimals, prefix, suffix) {
  const num = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value))
  return `${prefix}${num}${suffix}`
}

export function animateNumbers(root, reducedMotion = false) {
  const prevFrame = activeFrames.get(root)
  if (prevFrame) {
    cancelAnimationFrame(prevFrame)
    activeFrames.delete(root)
  }

  const els = root.querySelectorAll('[data-count-to]')
  if (els.length === 0) return

  const store = getStore(root)
  const animations = []
  const now = performance.now()

  for (let i = 0; i < els.length; i++) {
    const el = els[i]
    const key = el.getAttribute('data-count-key') || `idx-${i}`
    const to = Number(el.getAttribute('data-count-to'))
    const decimals = Number(el.getAttribute('data-decimals') ?? '0')
    const prefix = el.getAttribute('data-prefix') ?? ''
    const suffix = el.getAttribute('data-suffix') ?? ''
    if (!Number.isFinite(to)) continue

    const from = store.get(key)
    store.set(key, to)

    if (
      reducedMotion ||
      typeof requestAnimationFrame !== 'function' ||
      !Number.isFinite(from) ||
      Math.abs(from - to) < 0.005
    ) {
      el.textContent = formatAnimatedValue(to, decimals, prefix, suffix)
      continue
    }

    el.textContent = formatAnimatedValue(from, decimals, prefix, suffix)
    animations.push({ el, from, to, decimals, prefix, suffix })
  }

  if (animations.length === 0) return

  function tick(ts) {
    const progress = Math.min(1, (ts - now) / COUNT_MS)
    const eased = easeOutCubic(progress)
    for (const item of animations) {
      if (!item.el.isConnected) continue
      const current = item.from + (item.to - item.from) * eased
      item.el.textContent = formatAnimatedValue(
        current,
        item.decimals,
        item.prefix,
        item.suffix
      )
    }
    if (progress < 1) {
      activeFrames.set(root, requestAnimationFrame(tick))
    } else {
      activeFrames.delete(root)
    }
  }

  activeFrames.set(root, requestAnimationFrame(tick))
}

export function updateTabIndicator(tabBarEl, activeBtnEl, instant = false) {
  if (!tabBarEl || !activeBtnEl) return
  const thumb = tabBarEl.querySelector('.cm-tab-thumb')
  if (!thumb) return
  const left = activeBtnEl.offsetLeft
  const width = activeBtnEl.offsetWidth
  if (instant) {
    thumb.style.transition = 'none'
  } else {
    thumb.style.transition = ''
  }
  thumb.style.width = `${width}px`
  thumb.style.transform = `translateX(${left}px)`
  if (instant) {
    void thumb.offsetWidth
    thumb.style.transition = ''
  }
}
