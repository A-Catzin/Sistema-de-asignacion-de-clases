import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "var(--ink)",
        muted: "var(--muted)",
        "muted-foreground": "var(--muted-foreground)",
        line: "var(--line)",
        "line-subtle": "var(--line-subtle)",
        panel: "var(--panel)",
        brand: "var(--brand)",
        brandDeep: "var(--brand-deep)",
        brandSoft: "var(--brand-soft)",
        brandSoftStrong: "var(--brand-soft-strong)",
        brandLight: "var(--brand-light)",
        gold: "var(--institutional-gold)",
        goldSoft: "var(--institutional-gold-soft)",
        background: "var(--background)",
        foreground: "var(--foreground)",
        card: "var(--card)",
        "card-foreground": "var(--card-foreground)",
        popover: "var(--popover)",
        "popover-foreground": "var(--popover-foreground)",
        primary: "var(--primary)",
        "primary-foreground": "var(--primary-foreground)",
        secondary: "var(--secondary)",
        "secondary-foreground": "var(--secondary-foreground)",
        accent: "var(--accent)",
        "accent-foreground": "var(--accent-foreground)",
        destructive: "var(--destructive)",
        "destructive-foreground": "var(--destructive-foreground)",
        border: "var(--border)",
        input: "var(--input)",
        ring: "var(--ring)",
        sidebar: "var(--panel)",
        "sidebar-foreground": "var(--foreground)",
        "sidebar-primary": "var(--brand)",
        "sidebar-primary-foreground": "var(--primary-foreground)",
        "sidebar-accent": "var(--accent)",
        "sidebar-accent-foreground": "var(--accent-foreground)",
        "sidebar-border": "var(--line)",
        "sidebar-ring": "var(--ring)"
      },
      boxShadow: {
        subtle: "0 1px 2px rgba(30, 58, 95, 0.06)",
        card: "0 4px 6px -1px rgba(30, 58, 95, 0.08), 0 2px 4px -2px rgba(30, 58, 95, 0.05)",
        panel: "0 4px 6px -1px rgba(30, 58, 95, 0.08), 0 2px 4px -2px rgba(30, 58, 95, 0.05)",
        md: "0 4px 6px -1px rgba(30, 58, 95, 0.08), 0 2px 4px -2px rgba(30, 58, 95, 0.05)",
        lg: "0 10px 15px -3px rgba(30, 58, 95, 0.10), 0 4px 6px -4px rgba(30, 58, 95, 0.06)"
      },
      borderRadius: {
        sm: "calc(var(--radius) - 4px)",
        md: "calc(var(--radius) - 2px)",
        lg: "var(--radius)",
        xl: "calc(var(--radius) + 4px)"
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        serif: ["var(--font-serif)", "Georgia", "serif"],
        mono: ["var(--font-mono)", "monospace"]
      },
      letterSpacing: {
        tighter: "calc(var(--tracking-normal) - 0.05em)",
        tight: "calc(var(--tracking-normal) - 0.025em)",
        normal: "var(--tracking-normal)",
        wide: "calc(var(--tracking-normal) + 0.025em)",
        wider: "calc(var(--tracking-normal) + 0.05em)",
        widest: "calc(var(--tracking-normal) + 0.1em)"
      }
    }
  },
  plugins: []
};

export default config;
