/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#10243e",
        sand: "#f4efe6",
        brass: "#b07d3c"
      },
      fontFamily: {
        display: ['"Libre Baskerville"', "Georgia", "serif"],
        body: ['"IBM Plex Sans"', "system-ui", "sans-serif"]
      }
    }
  },
  plugins: []
};
