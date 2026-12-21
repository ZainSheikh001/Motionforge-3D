/**
 * Recharts styling for the redesign (Recharts needs plain values, not Tailwind classes).
 * Lime main series, white / grey secondary, faint grid, glass tooltip.
 */
export const CHART = {
  main: '#C8FF1A',
  secondary: '#FFFFFF',
  tertiary: '#9A9A9A',
  danger: '#FF4D4D',
  athlete: '#FF9F1C',
  grid: 'rgba(255,255,255,0.06)',
  axis: '#9A9A9A',
}

export const AXIS = {
  stroke: 'rgba(255,255,255,0.08)',
  tick: { fontSize: 12, fill: CHART.axis },
  tickLine: false,
}

export const GRID = { stroke: CHART.grid, strokeDasharray: '0', vertical: false }

/** className for a custom tooltip container (glass). */
export const TOOLTIP_CLASS = 'glass rounded-2xl px-4 py-3 text-sm text-white shadow-lg'
