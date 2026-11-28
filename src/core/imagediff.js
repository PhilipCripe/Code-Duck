// Pixel comparison of two PNG screenshots. Writes a diff picture with changed pixels in magenta.
const fs = require('fs');
const { PNG } = require('pngjs');

function read(p) { return PNG.sync.read(fs.readFileSync(p)); }

// tolerance: per-channel difference (0-255) that still counts as "same" (hides anti-aliasing noise)
function compare(aPath, bPath, diffPath, { tolerance = 24 } = {}) {
  const a = read(aPath);
  const b = read(bPath);
  if (a.width !== b.width || a.height !== b.height) {
    return { same: false, sizeChanged: true, ratio: 1, changed: null, a: [a.width, a.height], b: [b.width, b.height] };
  }
  const out = new PNG({ width: a.width, height: a.height });
  let changed = 0;
  let box = null;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4;
      const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
      if (d > tolerance) {
        changed++;
        out.data[i] = 255; out.data[i + 1] = 0; out.data[i + 2] = 255; out.data[i + 3] = 255;
        if (!box) box = [x, y, x, y];
        else { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
      } else {
        // faded copy of the new picture so the changes stand out
        out.data[i] = (b.data[i] + 510) / 3; out.data[i + 1] = (b.data[i + 1] + 510) / 3; out.data[i + 2] = (b.data[i + 2] + 510) / 3; out.data[i + 3] = 255;
      }
    }
  }
  if (diffPath) fs.writeFileSync(diffPath, PNG.sync.write(out));
  const ratio = changed / (a.width * a.height);
  return { same: changed === 0, ratio, changed, box, width: a.width, height: a.height };
}

module.exports = { compare };
