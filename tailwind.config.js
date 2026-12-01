/** @type {import('tailwindcss').Config} */
// Every color family the app uses reads from a CSS variable (src/theme.css), so
// a theme switch (src/lib/theme.ts) repaints every screen without touching the
// components.
const STEPS = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
const FAMILIES = ['slate', 'teal', 'amber', 'emerald', 'red', 'rose', 'sky', 'violet', 'orange', 'blue'];
const ramp = (family) => Object.fromEntries(STEPS.map((s) => [s, `rgb(var(--c-${family}-${s}) / <alpha-value>)`]));

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        white: 'rgb(var(--c-white) / <alpha-value>)',
        ...Object.fromEntries(FAMILIES.map((f) => [f, ramp(f)])),
      },
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
      transitionDuration: {
        DEFAULT: '160ms',
      },
    },
  },
  plugins: [],
};
