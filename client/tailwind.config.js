/** @type {import('tailwindcss').Config} */
import { colors } from './src/theme/tokens.js';

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    // Phase 7 "mocha rose": the palette REPLACES Tailwind's default colours, so a stray `bg-slate-50` or raw
    // colour class simply does nothing (and is easy to spot) instead of drifting from the design.
    colors,
    extend: {
      fontFamily: {
        display: ['Fraunces', 'Georgia', 'serif'], // headings 500/600
        body: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'], // body 400/500/600
      },
      borderRadius: { card: '20px', btn: '13px' },
      // used by the indeterminate progress bar on the Analyze page
      keyframes: {
        slide: { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(300%)' } },
      },
    },
  },
  plugins: [],
};
