// Turns the owner's logo picture (assets/logo-source.webp) into the app logo:
//   assets/logo.png  512 px square, rounded corners, transparent outside
//   assets/duck.svg  the same picture wrapped as SVG (the window, chat and welcome screen use this file)
// Then run `npm run icon` to rebuild assets/icon.ico for Windows.
// Run with: npx electron tools/import-logo.js [source] [cropX cropY cropSize]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ASSETS = path.join(__dirname, '..', 'assets');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--') && !/import-logo\.js$/.test(a) && !/electron(\.exe)?$/i.test(a));
const src = args[0] && !/^\d+$/.test(args[0]) ? args.shift() : path.join(ASSETS, 'logo-source.webp');
const [cx, cy, cs] = args.map(Number);

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 300, height: 300 });
  await w.loadURL('about:blank');
  const data = 'data:image/webp;base64,' + fs.readFileSync(src).toString('base64');
  const png = await w.webContents.executeJavaScript(`new Promise((ok, bad) => {
    const img = new Image(); img.onerror = () => bad('cannot read picture');
    img.onload = () => {
      // square crop around the ducks (default: centred, 80% of the picture)
      const s = ${cs || 0} || Math.round(Math.min(img.width, img.height) * 0.8);
      const x = ${Number.isFinite(cx) ? cx : -1} >= 0 ? ${cx || 0} : Math.round((img.width - s) / 2 + img.width * 0.01);
      const y = ${Number.isFinite(cy) ? cy : -1} >= 0 ? ${cy || 0} : Math.round((img.height - s) / 2 - img.height * 0.02);
      const N = 512, r = N * 0.2;
      const c = document.createElement('canvas'); c.width = c.height = N;
      const g = c.getContext('2d');
      g.beginPath(); g.moveTo(r, 0); g.arcTo(N, 0, N, N, r); g.arcTo(N, N, 0, N, r); g.arcTo(0, N, 0, 0, r); g.arcTo(0, 0, N, 0, r); g.closePath(); g.clip();
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, x, y, s, s, 0, 0, N, N);
      ok(c.toDataURL('image/png'));
    };
    img.src = ${JSON.stringify(data)};
  })`);
  const buf = Buffer.from(png.split(',')[1], 'base64');
  fs.writeFileSync(path.join(ASSETS, 'logo.png'), buf);
  fs.writeFileSync(path.join(ASSETS, 'duck.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 512 512">\n' +
    '  <!-- Code Duck logo (made from assets/logo-source.webp by tools/import-logo.js) -->\n' +
    '  <image width="512" height="512" href="data:image/png;base64,' + buf.toString('base64') + '"/>\n</svg>\n');
  console.log('Wrote assets/logo.png and assets/duck.svg');
  app.quit();
});
