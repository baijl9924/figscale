/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'PingFang SC',
          'Segoe UI',
          'Microsoft YaHei',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      fontSize: {
        '2xs': ['11px', '15px'],
        '3xs': ['10px', '13px'],
      },
      boxShadow: {
        paper: '0 10px 28px -8px rgba(15, 18, 24, 0.24), 0 1px 4px rgba(15, 18, 24, 0.12)',
        popover: '0 8px 24px -6px rgba(15, 18, 24, 0.18), 0 1px 3px rgba(15, 18, 24, 0.08)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
      },
      animation: {
        'fade-in': 'fade-in 0.12s ease-out',
      },
    },
  },
  plugins: [],
}
