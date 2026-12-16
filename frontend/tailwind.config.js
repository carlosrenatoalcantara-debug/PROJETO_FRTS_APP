/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          // 2026-12-16: verde da logo Forte Solar (#48887b).
          50:  '#f1f7f5',
          100: '#dcebe7',
          200: '#bad7cf',
          300: '#8fbdb1',
          400: '#65a091',
          500: '#48887b',
          600: '#3a6f64',
          700: '#315a52',
          800: '#2a4944',
          900: '#243d39',
        },
        // Amarelo da logo — destaque pontual (selos, contadores).
        destaque: { 400: '#fec53d', 500: '#fdb206', 600: '#d99500' },
        sidebar: {
          bg:     '#1f3d39',
          hover:  'rgba(255,255,255,0.10)',
          active: '#1d4ed8',
          text:   '#94a3b8',
          textActive: '#f8fafc',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
