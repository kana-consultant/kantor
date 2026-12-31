import type { Config } from "tailwindcss";
import defaultTheme from "tailwindcss/defaultTheme";

const config: Config = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        "border-strong": "hsl(var(--border-strong))",
        module: {
          DEFAULT: "color-mix(in oklab, var(--module-primary) calc(<alpha-value> * 100%), transparent)",
          light: "color-mix(in oklab, var(--module-light) calc(<alpha-value> * 100%), transparent)",
          dark: "color-mix(in oklab, var(--module-dark) calc(<alpha-value> * 100%), transparent)",
          on: "rgb(var(--on-module) / <alpha-value>)",
        },
        lamp: "rgb(var(--lamp) / <alpha-value>)",
        
        // Base Colors
        surface: {
          DEFAULT: "hsl(var(--surface))",
          muted: "hsl(var(--surface-muted))",
        },
        
        // Text Colors
        text: {
          primary: "hsl(var(--text-primary))",
          secondary: "hsl(var(--text-secondary))",
          tertiary: "hsl(var(--text-tertiary))",
        },

        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--error))",
          foreground: "hsl(var(--error-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--surface-muted))",
          foreground: "hsl(var(--text-secondary))",
        },
        accent: {
          DEFAULT: "hsl(var(--surface-muted))",
          foreground: "hsl(var(--text-primary))",
        },
        popover: {
          DEFAULT: "hsl(var(--surface))",
          foreground: "hsl(var(--text-primary))",
        },
        card: {
          DEFAULT: "hsl(var(--surface))",
          foreground: "hsl(var(--text-primary))",
        },

        // Module Identity Colors
        ops: {
          DEFAULT: "rgb(var(--ops) / <alpha-value>)",
          light: "rgb(var(--ops-light) / <alpha-value>)",
          dark: "rgb(var(--ops-dark) / <alpha-value>)",
        },
        hr: {
          DEFAULT: "rgb(var(--hr) / <alpha-value>)",
          light: "rgb(var(--hr-light) / <alpha-value>)",
          dark: "rgb(var(--hr-dark) / <alpha-value>)",
        },
        mkt: {
          DEFAULT: "rgb(var(--mkt) / <alpha-value>)",
          light: "rgb(var(--mkt-light) / <alpha-value>)",
          dark: "rgb(var(--mkt-dark) / <alpha-value>)",
        },

        // Semantic Colors
        success: {
          DEFAULT: "rgb(var(--success) / <alpha-value>)",
          vivid: "rgb(var(--success-vivid) / <alpha-value>)",
          light: "rgb(var(--success-light) / <alpha-value>)",
        },
        warning: {
          DEFAULT: "rgb(var(--warning) / <alpha-value>)",
          vivid: "rgb(var(--warning-vivid) / <alpha-value>)",
          light: "rgb(var(--warning-light) / <alpha-value>)",
        },
        error: {
          DEFAULT: "hsl(var(--error) / <alpha-value>)",
          foreground: "hsl(var(--error-foreground) / <alpha-value>)",
          light: "rgb(var(--error-light) / <alpha-value>)",
          strong: "rgb(var(--error-strong) / <alpha-value>)",
        },
        info: {
          DEFAULT: "rgb(var(--info) / <alpha-value>)",
          vivid: "rgb(var(--info-vivid) / <alpha-value>)",
          light: "rgb(var(--info-light) / <alpha-value>)",
        },

        // Priority Colors
        critical: "hsl(var(--error) / <alpha-value>)",
        high: {
          DEFAULT: "rgb(var(--high) / <alpha-value>)",
          light: "rgb(var(--high-light) / <alpha-value>)",
        },
        medium: "rgb(var(--warning) / <alpha-value>)",
        low: {
          DEFAULT: "rgb(var(--low) / <alpha-value>)",
          light: "rgb(var(--low-light) / <alpha-value>)",
        },
        // Form validation (required marks, invalid fields).
        priority: {
          critical: "hsl(var(--error) / <alpha-value>)",
          high: "hsl(var(--error) / <alpha-value>)",
          medium: "rgb(var(--warning) / <alpha-value>)",
        },

        platform: {
          meta: "#0866FF",
          instagram: "#E4405F",
          facebook: "#1877F2",
          google: "#4285F4",
          tiktok: "#000000",
          youtube: "#FF0000",
          email: "#5E6C84",
          whatsapp: "#25D366",
          website: "#FFAB00",
          referral: "#6554C0",
          "cold-reach": "#0C7A8C",
          linkedin: "#0A66C2",
          threads: "#3F3F46",
          "tiktok-youtube": "#C8102E",
          "paid-ads": "#B45309",
          "event-webinar": "#A21CAF",
          community: "#15803D",
          partner: "#4D7C0F",
          "existing-client": "#9D174D",
          "job-portal": "#4338CA",
          tender: "#7C4A21",
          other: "#97A0AF",
        },
      },
      // Same as the module colour, except where that is too light for text.
      textColor: {
        module: {
          DEFAULT: "color-mix(in oklab, var(--module-text) calc(<alpha-value> * 100%), transparent)",
        },
      },
      spacing: {
        '2': '8px',
        '3': '12px',
        '4': '16px',
        '5': '20px',
        '6': '24px',
        '8': '32px',
        '10': '40px',
        '12': '48px',
        '16': '64px',
      },
      // Two shapes only: one for controls, one for containers. The smaller
      // steps are for things that sit inside a control.
      borderRadius: {
        xs: "4px",
        sm: "5px",
        md: "6px",
        lg: "var(--radius-control)",
        xl: "var(--radius-control)",
        "2xl": "var(--radius-card)",
        "3xl": "var(--radius-card)",
      },
      // Fixed steps, about 1.15 apart.
      fontSize: {
        xs: ["13px", "18px"],
        sm: ["15px", "22px"],
        base: ["16px", "24px"],
        lg: ["17px", "26px"],
        xl: ["19px", "28px"],
        "2xl": ["23px", "30px"],
        "3xl": ["26px", "34px"],
        "4xl": ["30px", "38px"],
      },
      // Cards float just above the page; menus, dialogs and drawers float higher.
      boxShadow: {
        xs: "0 1px 2px rgba(16,20,32,0.05)",
        sm: "0 1px 2px rgba(16,20,32,0.06)",
        md: "0 2px 6px -1px rgba(16,20,32,0.10), 0 1px 2px rgba(16,20,32,0.05)",
        lg: "0 8px 24px -6px rgba(16,20,32,0.16), 0 2px 6px -2px rgba(16,20,32,0.08)",
        xl: "0 24px 56px -16px rgba(16,20,32,0.28), 0 4px 12px -4px rgba(16,20,32,0.10)",
        card: "var(--shadow-card)",
        // A card inside a white column: no outline, the shadow draws its edge.
        task: "var(--shadow-task)",
        "task-hover": "var(--shadow-task-hover)",
        button: "var(--shadow-button)",
        "card-hover": "0 2px 6px -1px rgba(16,20,32,0.10)",
        panel: "var(--shadow-card)",
        focus: "0 0 0 2px hsl(var(--surface)), 0 0 0 4px var(--module-primary)",
        field: "0 0 0 3px color-mix(in oklab, var(--module-primary) 20%, transparent)",
      },
      fontFamily: {
        sans: ["var(--font-body)", ...defaultTheme.fontFamily.sans],
        display: ["var(--font-heading)", ...defaultTheme.fontFamily.sans],
        mono: ["var(--font-code)", ...defaultTheme.fontFamily.mono],
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
    },
  },
  plugins: [
    require("tailwindcss-animate"),
  ],
};

export default config;
