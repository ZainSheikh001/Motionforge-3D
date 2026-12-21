/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`

export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        // the redesign palette (src/theme/theme.css)
        mf: {
          bg:           v('mf-bg'),
          surface:      v('mf-surface'),
          raised:       v('mf-raised'),
          lime:         v('mf-lime'),
          'lime-hover': v('mf-lime-hover'),
          text:         v('mf-text'),
          muted:        v('mf-muted'),
          danger:       v('mf-danger'),
          athlete:      v('mf-athlete'),
          amber:        v('mf-amber'),
          line:         'var(--mf-line)',
        },
      },
      fontFamily: {
        display: ['"Bebas Neue"', 'Anton', 'Impact', 'sans-serif'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 8px 30px rgba(200, 255, 26, 0.25)',
        'glow-sm': '0 0 24px rgba(200, 255, 26, 0.35)',
      },
      transitionTimingFunction: {
        mf: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
}
