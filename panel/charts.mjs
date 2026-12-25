// Pure SVG chart and expiry helpers (zero DOM dependencies).

let gradientSeq = 0

function smoothPath(points) {
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i]
    const p1 = points[i + 1]
    const cx = ((p0.x + p1.x) / 2).toFixed(2)
    d += ` C ${cx} ${p0.y.toFixed(2)}, ${cx} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`
  }
  return d
}

export function buildExpiryRatio(daysLeft) {
  const clamped = Math.max(0, Math.min(90, Number(daysLeft) || 0))
  const pct = Math.round((clamped / 90) * 100)
  let tone = 'ok'
  if (clamped <= 7) tone = 'critical'
  else if (clamped <= 14) tone = 'strained'
  else if (clamped <= 30) tone = 'busy'
  return { pct, tone }
}

function strokeStops(burning) {
  return burning
    ? ['#4ade80', '#facc15', '#fb923c', '#f87171']
    : ['#4ade80', '#2dd4bf', '#22d3ee', '#38bdf8']
}

/**
 * Generates a responsive SVG sparkline with horizontal multi-stop gradient stroke,
 * vertical area fill, optional threshold guide, glowing endpoint dot, and hover points.
 */
export function buildSparklineSvg(samples, options = {}) {
  const width = options.width ?? 320
  const height = options.height ?? 44
  const padX = 4
  const padY = 6
  const list = Array.isArray(samples) ? samples.slice(-36) : []

  if (list.length === 0) {
    const y = (height / 2).toFixed(1)
    return {
      svg: `<svg class="cm-spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><line class="cm-spark-rail" x1="0" y1="${y}" x2="${width}" y2="${y}" /></svg>`,
      points: []
    }
  }

  const values = list.map((s) => s.balance)
  let minVal = Math.min(...values)
  let maxVal = Math.max(...values)
  if (typeof options.threshold === 'number' && options.threshold > 0 && minVal < options.threshold * 1.35) {
    minVal = Math.min(minVal, options.threshold * 0.9)
  }
  if (maxVal - minVal < 1) {
    minVal = Math.max(0, minVal - 2)
    maxVal = maxVal + 2
  }
  const span = maxVal - minVal || 1
  const usableW = width - padX * 2
  const usableH = height - padY * 2

  const pts = list.map((s, idx) => {
    const ratioX = list.length === 1 ? 1 : idx / (list.length - 1)
    const x = list.length === 1 ? width - padX : padX + ratioX * usableW
    const y = padY + (1 - (s.balance - minVal) / span) * usableH
    return {
      x,
      y,
      at: s.at,
      balance: s.balance,
      usageRate: s.usageRate,
      activeAssignments: s.activeAssignments
    }
  })

  const linePoints = pts.length === 1 ? [{ ...pts[0], x: padX }, pts[0]] : pts
  const lineD = smoothPath(linePoints)
  const last = linePoints[linePoints.length - 1]
  const first = linePoints[0]
  const areaD = `${lineD} L ${last.x.toFixed(2)} ${height} L ${first.x.toFixed(2)} ${height} Z`
  const seq = ++gradientSeq
  const areaGid = `cm-sa-${seq}`
  const strokeGid = `cm-ss-${seq}`
  const burning = last.usageRate > 0 || last.balance < first.balance - 0.5
  const [c0, c1, c2, c3] = strokeStops(burning)

  let thresholdLine = ''
  if (
    typeof options.threshold === 'number' &&
    options.threshold >= minVal &&
    options.threshold <= maxVal
  ) {
    const ty = (padY + (1 - (options.threshold - minVal) / span) * usableH).toFixed(2)
    thresholdLine = `<line class="cm-spark-thresh" x1="0" y1="${ty}" x2="${width}" y2="${ty}" />`
  }

  const svg = [
    `<svg class="cm-spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">`,
    `<defs>`,
    `<linearGradient id="${strokeGid}" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `<stop offset="0%" stop-color="${c0}" />`,
    `<stop offset="40%" stop-color="${c1}" />`,
    `<stop offset="75%" stop-color="${c2}" />`,
    `<stop offset="100%" stop-color="${c3}" />`,
    `</linearGradient>`,
    `<linearGradient id="${areaGid}" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="${c2}" stop-opacity="0.28" />`,
    `<stop offset="100%" stop-color="${c0}" stop-opacity="0.01" />`,
    `</linearGradient>`,
    `</defs>`,
    `<line class="cm-spark-rail" x1="0" y1="${height - 1}" x2="${width}" y2="${height - 1}" />`,
    thresholdLine,
    `<path d="${areaD}" fill="url(#${areaGid})" />`,
    `<path d="${lineD}" fill="none" stroke="url(#${strokeGid})" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke" />`,
    `<circle cx="${last.x.toFixed(2)}" cy="${last.y.toFixed(2)}" r="4.5" fill="${c3}" opacity="0.26" />`,
    `<circle cx="${last.x.toFixed(2)}" cy="${last.y.toFixed(2)}" r="2.8" fill="${c3}" />`,
    `</svg>`
  ].join('')

  return { svg, points: pts }
}

/**
 * Generates a larger area trend chart with gridlines, Y-axis ticks, multi-stop gradient, and peak marker.
 */
export function buildTrendChartSvg(samples, options = {}) {
  const width = options.width ?? 360
  const height = options.height ?? 132
  const padL = 6
  const padR = 34
  const padT = 16
  const padB = 18
  const list = Array.isArray(samples) ? samples.slice(-80) : []

  if (list.length < 2) {
    return { svg: '', points: [] }
  }

  const values = list.map((s) => s.balance)
  let minVal = Math.min(...values)
  let maxVal = Math.max(...values)
  if (maxVal - minVal < 0.5) {
    minVal = Math.max(0, minVal - 1)
    maxVal = maxVal + 1
  }
  const midVal = (minVal + maxVal) / 2
  const span = maxVal - minVal || 1
  const usableW = width - padL - padR
  const usableH = height - padT - padB

  const pts = list.map((s, idx) => {
    const x = padL + (idx / (list.length - 1)) * usableW
    const y = padT + (1 - (s.balance - minVal) / span) * usableH
    return {
      x,
      y,
      at: s.at,
      balance: s.balance,
      usageRate: s.usageRate,
      activeAssignments: s.activeAssignments
    }
  })

  let peak = pts[0]
  for (const p of pts) {
    if (p.balance > peak.balance) peak = p
  }

  const lineD = smoothPath(pts)
  const first = pts[0]
  const last = pts[pts.length - 1]
  const bottomY = height - padB
  const areaD = `${lineD} L ${last.x.toFixed(2)} ${bottomY} L ${first.x.toFixed(2)} ${bottomY} Z`
  const midY = (padT + usableH / 2).toFixed(2)
  const seq = ++gradientSeq
  const areaGid = `cm-ta-${seq}`
  const strokeGid = `cm-ts-${seq}`
  const burning = last.usageRate > 0 || last.balance < first.balance - 0.5
  const [c0, c1, c2, c3] = strokeStops(burning)

  const tickX = (width - padR + 4).toFixed(1)
  const svg = [
    `<svg class="cm-trend-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">`,
    `<defs>`,
    `<linearGradient id="${strokeGid}" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `<stop offset="0%" stop-color="${c0}" />`,
    `<stop offset="40%" stop-color="${c1}" />`,
    `<stop offset="75%" stop-color="${c2}" />`,
    `<stop offset="100%" stop-color="${c3}" />`,
    `</linearGradient>`,
    `<linearGradient id="${areaGid}" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="${c2}" stop-opacity="0.30" />`,
    `<stop offset="100%" stop-color="${c0}" stop-opacity="0.02" />`,
    `</linearGradient>`,
    `</defs>`,
    `<line class="cm-gridline" x1="${padL}" y1="${padT}" x2="${width - padR}" y2="${padT}" />`,
    `<line class="cm-gridline cm-gridline--soft" x1="${padL}" y1="${midY}" x2="${width - padR}" y2="${midY}" />`,
    `<line class="cm-gridline" x1="${padL}" y1="${bottomY}" x2="${width - padR}" y2="${bottomY}" />`,
    `<text class="cm-grid-tick" x="${tickX}" y="${padT + 3}">${maxVal.toFixed(0)}</text>`,
    `<text class="cm-grid-tick" x="${tickX}" y="${Number(midY) + 3}">${midVal.toFixed(0)}</text>`,
    `<text class="cm-grid-tick" x="${tickX}" y="${bottomY + 3}">${minVal.toFixed(0)}</text>`,
    `<path d="${areaD}" fill="url(#${areaGid})" />`,
    `<path d="${lineD}" fill="none" stroke="url(#${strokeGid})" stroke-width="2.2" stroke-linecap="round" vector-effect="non-scaling-stroke" />`,
    `<circle cx="${peak.x.toFixed(2)}" cy="${peak.y.toFixed(2)}" r="3.5" fill="var(--cm-card)" stroke="${c0}" stroke-width="1.8" />`,
    `<circle cx="${last.x.toFixed(2)}" cy="${last.y.toFixed(2)}" r="5" fill="${c3}" opacity="0.25" />`,
    `<circle cx="${last.x.toFixed(2)}" cy="${last.y.toFixed(2)}" r="3.2" fill="${c3}" />`,
    `</svg>`
  ].join('')

  return {
    svg,
    points: pts,
    minVal,
    maxVal,
    peakBalance: peak.balance
  }
}
