/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"IBM Plex Sans"',
          '"HarmonyOS Sans SC"',
          '"MiSans"',
          '"PingFang SC"',
          '"Noto Sans CJK SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei UI"',
          'system-ui',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Consolas',
          'monospace',
        ],
      },
      fontSize: {
        '2xs': ['11px', '15px'],
        '3xs': ['10.5px', '14px'],
      },
      boxShadow: {
        paper:
          '0 24px 56px -12px rgba(0, 0, 0, 0.42), 0 6px 16px -4px rgba(0, 0, 0, 0.2), 0 0 0 1px rgba(15, 18, 28, 0.08)',
        popover:
          '0 20px 44px -10px rgba(0, 0, 0, 0.42), 0 4px 10px rgba(0, 0, 0, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
        dock: '0 6px 20px -4px rgba(0, 0, 0, 0.28), 0 0 0 1px rgba(255, 255, 255, 0.06)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(3px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'popover-in': {
          from: { opacity: '0', transform: 'scale(0.96) translateY(-2px)' },
          to: { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
        'toast-in': {
          from: { opacity: '0', transform: 'translate(-50%, 6px) scale(0.97)' },
          to: { opacity: '1', transform: 'translate(-50%, 0) scale(1)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.14s cubic-bezier(0.23, 1, 0.32, 1)',
        'popover-in': 'popover-in 0.16s cubic-bezier(0.23, 1, 0.32, 1)',
        'toast-in': 'toast-in 0.18s cubic-bezier(0.23, 1, 0.32, 1)',
      },
    },
  },
  plugins: [],
}
