import type { Config } from 'tailwindcss';
export default {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Cores da CMM Sistemas: azul-marinho (principal), vermelho (destaque) e azul-claro
        brand: { 50: '#eef2fa', 100: '#dbe3f3', 200: '#bccbe8', 300: '#93a9d7', 400: '#6884c2', 500: '#4a66ad', 600: '#3b5393', 700: '#324679', 800: '#2b3b64', 900: '#253253', 950: '#161e33' },
        accent: { 50: '#effafd', 100: '#d6f1fa', 200: '#b1e4f5', 300: '#7fd2ee', 400: '#55c1e6', 500: '#36aed8', 600: '#258dba', 700: '#217297', 800: '#225e7c', 900: '#214f68' },
        sky2: { 100: '#e3f1fc', 200: '#d3eafa', 300: '#a9d4f5' },
      },
      fontFamily: { sans: ['var(--font-sans)', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
} satisfies Config;
