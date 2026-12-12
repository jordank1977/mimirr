import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Warm Literary dark ramp
        background: {
          deep: '#11100e',
          DEFAULT: '#161513',
          card: '#1c1a18',
          hover: '#252320',
        },
        foreground: {
          DEFAULT: '#efe9de',
          secondary: '#b0a99d',
          muted: '#918a7f',
        },
        primary: {
          DEFAULT: '#d98a3c',
          hover: '#e3984d',
          light: '#eab072',
          foreground: '#161513',
        },
        secondary: {
          DEFAULT: '#252320',
          hover: '#2e2b27',
          foreground: '#efe9de',
        },
        accent: {
          blue: '#5b9bd5',
          green: '#4cc38a',
          yellow: '#d99b38',
          red: '#e5484d',
        },
        border: {
          DEFAULT: '#2a2825',
          light: '#383530',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      transitionTimingFunction: {
        unslop: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
}
export default config
