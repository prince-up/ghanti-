// Turns ../index.html into page.js, with Three.js packed in, so the phone app
// shows the same screens as the website. Runs by itself before `npm start`.
const fs = require('fs');
const path = require('path');

const here = (...p) => path.join(__dirname, ...p);
const tag = /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/three@[^"]+"><\/script>/;
const page = fs.readFileSync(here('..', 'index.html'), 'utf8');
const three = fs
  .readFileSync(here('node_modules', 'three', 'build', 'three.min.js'), 'utf8')
  .replace(/<\/script/gi, '<\\/script');

if (!tag.test(page)) throw new Error('Three.js script tag not found in index.html');
const html = page.replace(tag, () => `<script>${three}</script>`);
fs.writeFileSync(here('page.js'), `// Made by build-page.js. Edit ../index.html instead.\nexport default ${JSON.stringify(html)};\n`);
console.log('page.js is ready');
