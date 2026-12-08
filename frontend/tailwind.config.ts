import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'rgb(var(--bg) / <alpha-value>)',
        panel: 'rgb(var(--panel) / <alpha-value>)',
        primary: 'rgb(var(--primary) / <alpha-value>)',
        dim: 'rgb(var(--dim) / <alpha-value>)',
        text: 'rgb(var(--text) / <alpha-value>)',
        name: 'rgb(var(--name) / <alpha-value>)',
        amber: '#ffb000',
        danger: '#ff3131',
      },
      fontFamily: {
        mono: ['var(--font-mono, monospace)'],
      },
      boxShadow: {
        glow: '0 0 6px rgb(var(--primary) / 0.45)',
      },
      borderRadius: {
        none: '0px',
      },
    },
  },
  plugins: [],
} satisfies Config;
