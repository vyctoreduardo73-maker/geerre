import type { Config } from 'tailwindcss';
export default {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Cores da CMM Sistemas: azul-marinho (principal), vermelho (destaque) e azul-claro
        brand: { 50: '#eef3fb', 100: '#dae4f5', 200: '#b8cbeb', 300: '#8aa8db', 400: '#5a80c4', 500: '#3a62ad', 600: '#244b93', 700: '#1c3c78', 800: '#183262', 900: '#152c58', 950: '#0c1a36' },
        accent: { 50: '#fff1f1', 100: '#ffdfdf', 200: '#ffc5c5', 300: '#ff9d9d', 400: '#ff6464', 500: '#f52f30', 600: '#e3141b', 700: '#bf0d14', 800: '#9e1016', 900: '#831419' },
        sky2: { 100: '#e3f1fc', 200: '#d3eafa', 300: '#a9d4f5' },
      },
      fontFamily: { sans: ['var(--font-sans)', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
} satisfies Config;
