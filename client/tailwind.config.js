/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe',500: '#6366f1', 600: '#4f46e5', 700: '#4338ca' },
        ink: { DEFAULT: '#0f172a', soft: '#475569', mute: '#94a3b8' },
        surface: { DEFAULT: '#ffffff', alt: '#f8fafc', line: '#e2e8f0' },
        ok: '#16a34a', warn: '#d97706', bad: '#dc2626',
      },
      keyframes: { indeterminate: { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(350%)' } } },
      animation: { indeterminate: 'indeterminate 1.4s ease-in-out infinite' },
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
