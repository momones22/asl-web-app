import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f4f1ff",
          100: "#ebe5ff",
          500: "#7657e8",
          600: "#6847dc",
          700: "#5838c8",
        },
      },
      boxShadow: {
        soft: "0 22px 80px rgba(25, 30, 50, 0.08)",
      },
    },
  },
  plugins: [],
};

export default config;
