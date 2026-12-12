/**
 * Design tokens.
 *
 * Exported as JS so components (notably Recharts, which takes colours as
 * props) can reference tokens directly, and mirrored as CSS custom properties
 * in tokens.css. Changing a value here means changing it in tokens.css too -
 * they are deliberately kept as a matched pair rather than generated, to avoid
 * a build step.
 *
 * Contrast (WCAG AA): ratios are noted where a colour is used for text or
 * meaningful graphics. The gold accent is 2.3:1 on white, so on light
 * surfaces it is only ever a fill behind charcoal text; chart marks use the
 * deeper chartGold (3.4:1 - non-text contrast needs 3:1).
 */

export const colors = {
  bg: '#F7F5F0',
  surface: '#FFFFFF',
  surfaceMuted: '#FAF8F4',
  surfaceDark: '#16171B',
  surfaceDark2: '#1F2025',
  text: '#16171B',
  textMuted: '#64626B', // 6.0:1 on white
  textOnDark: '#F5F1E8',
  textMutedOnDark: '#A9A499', // 7.2:1 on surfaceDark
  border: '#E8E4DC',
  borderStrong: '#D3CDC1',
  borderDark: '#2E2F35',

  accent: '#C9A54C', // fill only on light; 7.7:1 as text on surfaceDark
  accentStrong: '#8A6B1F', // accent text on light, 5.0:1 on white
  accentSoft: 'rgba(201, 165, 76, 0.12)',
  chartGold: '#A8862F', // gold chart marks on white, 3.4:1
  // Second categorical slot. Validated with dataviz validate_palette.js against
  // chartGold on white: CVD ΔE 24.5, normal ΔE 26.8, both >= 3:1. (Slate failed:
  // too dark and too grey to read as its own series.)
  chartSteel: '#2F6FBF',
  slate: '#3A3A40',

  success: '#16A34A',
  successText: '#15803D',
  successSoft: '#E8F6ED',
  warning: '#F59E0B',
  warningText: '#B45309',
  warningSoft: '#FEF4E2',
  danger: '#EF4444',
  dangerText: '#B91C1C', // 5.7:1 on dangerSoft
  dangerSoft: '#FDECEC',
  info: '#3B82F6', // 3.7:1 on white - fine for chart marks
  infoText: '#1D4ED8',
  infoSoft: '#EAF1FE',

  // Legacy keys still read by older code.
  white: '#FFFFFF',
  neutral500: '#64626B',
  neutral700: '#3A3A40',
  neutral900: '#16171B',
}

export const typography = {
  fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
  fontMono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',

  hero: { fontSize: '2.5rem', lineHeight: 1.1, fontWeight: 700 },
  title: { fontSize: '1.5rem', lineHeight: 1.2, fontWeight: 600 },
  body: { fontSize: '1rem', lineHeight: 1.55, fontWeight: 400 },
  secondary: { fontSize: '0.875rem', lineHeight: 1.5, fontWeight: 400 },
  label: { fontSize: '0.75rem', lineHeight: 1.4, fontWeight: 500, letterSpacing: '0.04em' },
  // Legacy keys.
  h1: { fontSize: '2.5rem', lineHeight: 1.1, fontWeight: 700 },
  h2: { fontSize: '1.5rem', lineHeight: 1.2, fontWeight: 600 },
  h3: { fontSize: '1.125rem', lineHeight: 1.3, fontWeight: 600 },
  h4: { fontSize: '1rem', lineHeight: 1.4, fontWeight: 600 },
  bodySmall: { fontSize: '0.875rem', lineHeight: 1.5, fontWeight: 400 },
  caption: { fontSize: '0.8125rem', lineHeight: 1.45, fontWeight: 400 },
}

// 4px scale.
export const spacing = { 1: '4px', 2: '8px', 3: '12px', 4: '16px', 6: '24px', 8: '32px', 12: '48px', 16: '64px',
  // Legacy keys.
  xs: '4px', sm: '8px', md: '16px', lg: '24px', xl: '32px', xxl: '48px' }

export const radius = { input: '8px', button: '8px', card: '12px', hero: '16px', full: '999px' }

export const controlSizes = { sm: 32, md: 40, lg: 48 }

// 16 inline/nav, 18 card headers, 20 KPI tiles.
export const iconSizes = { sm: 16, md: 18, lg: 20 }

export const shadows = {
  sm: '0 1px 2px rgba(22, 23, 27, 0.05)',
  md: '0 6px 20px rgba(22, 23, 27, 0.07)',
  lg: '0 18px 40px rgba(22, 23, 27, 0.14)',
}

export const motion = { ease: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fast: 150, base: 200, slow: 250 }

export const breakpoints = { mobile: '375px', tablet: '768px', laptop: '1024px', desktop: '1280px', wide: '1440px' }

// Chart palette, categorical order - assign in this order, never cycled.
// Gold leads, steel blue second (received vs consumed). Amber (warning) is
// left out because it is too close to gold to tell apart. Single-series
// charts use slot 0 only and need no legend.
// ▼ EDIT: chart colours (bars/lines in Analytics). Re-run the dataviz validator if you change them
export const chartColors = [colors.chartGold, colors.chartSteel, colors.info, colors.textMuted, colors.danger]

export const chartTheme = {
  grid: colors.border,
  axis: colors.textMuted,
  text: colors.textMuted,
  markStroke: colors.accentStrong,
  tooltipBg: colors.surface,
  tooltipText: colors.text,
  tooltipBorder: colors.border,
  cursor: 'rgba(201, 165, 76, 0.08)',
}

export default { colors, typography, spacing, radius, controlSizes, iconSizes, shadows, motion, breakpoints, chartColors, chartTheme }
