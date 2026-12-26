import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0e1013", panel: "#171a1f", line: "#262b33", mute: "#8b93a1",
        flame: "#ff5a36", ok: "#3ddc97", warn: "#f5b83d", bad: "#ff6b6b",
      },
      fontFamily: { sans: ["var(--font-body)", "system-ui", "sans-serif"], display: ["var(--font-display)", "system-ui", "sans-serif"] },
    },
  },
  plugins: [],
} satisfies Config;
