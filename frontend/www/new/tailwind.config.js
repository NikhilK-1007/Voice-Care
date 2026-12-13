/* Tailwind build for the new app UI.
   Regenerate with: npx tailwindcss@3 -c tailwind.config.js -i input.css -o app.css --minify */
module.exports = {
  content: ['./index.html'],
  theme: {
    extend: {
      colors: {
        cream: '#FAF6F0',
        paper: '#FFFCF2',
        line: '#DCE7E3',
        forest: '#0D5C50',
        teal: '#0F766E',
        mint: '#14B8A6',
        amberbg: '#FEF3C7',
        amber: '#B45309',
        coralbg: '#FEE2E2',
        coral: '#B91C1C',
        ink: '#17302B',
        muted: '#63736F',
        mist: '#EEF4F1'
      },
      fontFamily: {
        sans: ['Manrope', 'system-ui', 'sans-serif'],
        kn: ['"Noto Sans Kannada"', 'Manrope', 'sans-serif']
      }
    }
  }
};
