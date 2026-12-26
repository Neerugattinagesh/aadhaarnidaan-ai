/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#0B4F9C',
          navy: '#0A2A5E',
          cyan: '#12B5FF',
          sky: '#7CC4F5',
          mist: '#E6F1FB',
          green: '#22A06B',
          orange: '#F28C28',
          teal: '#14B8A6',
        },
        deep: { 950: '#031a3f', 900: '#052858', 800: '#07408a', 700: '#0a56b5' },
      },
      fontFamily: {
        sans: ['Poppins', 'Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 20px 60px -15px rgba(11, 79, 156, 0.35)',
        glass: '0 8px 30px rgba(11, 79, 156, 0.18)',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-8px)' },
        },
      },
      animation: { float: 'float 6s ease-in-out infinite' },
    },
  },
  plugins: [],
};
