// Renders assets/duck.svg to PNGs and packs assets/icon.ico (Windows app icon).
// Run with: npm run icon   (uses Electron's own renderer, so no image tools are needed)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ASSETS = path.join(__dirname, '..', 'assets');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

function packIco(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const o = 6 + i * 16;
    head.writeUInt8(size >= 256 ? 0 : size, o);
    head.writeUInt8(size >= 256 ? 0 : size, o + 1);
    head.writeUInt8(0, o + 2); head.writeUInt8(0, o + 3);
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8); head.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(ASSETS, 'duck.svg'), 'utf8')
    // tiny sizes: drop the shadow and cheek so the shape stays clear
    ;
  const pngs = [];
  // Draw the SVG onto a canvas at each size inside one hidden page and read back PNG data.
  const w = new BrowserWindow({ show: false, width: 300, height: 300 });
  await w.loadURL('about:blank');
  for (const size of SIZES) {
    const small = size <= 32;
    const art = small ? svg.replace(/<ellipse[^>]*opacity="0.18"\/>/, '').replace(/<circle cx="148"[^>]*\/>/, '') : svg;
    const src = 'data:image/svg+xml;base64,' + Buffer.from(art).toString('base64');
    const dataUrl = await w.webContents.executeJavaScript(`new Promise((ok, bad) => {
      const img = new Image(); img.onerror = bad;
      img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${size};
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, ${size}, ${size}); ok(c.toDataURL('image/png')); };
      img.src = ${JSON.stringify(src)};
    })`);
    const data = Buffer.from(dataUrl.split(',')[1], 'base64');
    fs.writeFileSync(path.join(ASSETS, 'icon-' + size + '.png'), data);
    pngs.push({ size, data });
  }
  w.destroy();
  fs.copyFileSync(path.join(ASSETS, 'icon-256.png'), path.join(ASSETS, 'icon.png'));
  fs.writeFileSync(path.join(ASSETS, 'icon.ico'), packIco(pngs));
  console.log('Wrote assets/icon.ico with sizes ' + SIZES.join(', '));
  app.quit();
});
