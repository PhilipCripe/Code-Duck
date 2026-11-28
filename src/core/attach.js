// Pictures attached or pasted into the chat. Saved inside the project under .codeduck/screens/shots/
// (git-ignored, same place as screenshots), then the model is told to look at them with look_at_image.
const fs = require('fs');
const path = require('path');

const TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg' };
const MAX_BYTES = 15 * 1024 * 1024;

function shotsDir(cwd) { return path.join(cwd, '.codeduck', 'screens', 'shots'); }

// dataUrl: "data:image/png;base64,...". Returns the saved file's absolute path.
function saveImage(cwd, dataUrl, name = 'pasted') {
  const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
  if (!m || !TYPES[m[1].toLowerCase()]) throw new Error('Only PNG and JPG pictures can be attached.');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > MAX_BYTES) throw new Error('The picture is empty or bigger than 15 MB.');
  const dir = shotsDir(cwd);
  fs.mkdirSync(dir, { recursive: true });
  const gi = path.join(cwd, '.codeduck', '.gitignore');
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, 'screens/\nmemory.md\n');
  const safe = String(name).replace(/\.[a-z]+$/i, '').replace(/[^\w.-]+/g, '-').slice(0, 40) || 'pasted';
  const file = path.join(dir, 'attached-' + Date.now() + '-' + safe + TYPES[m[1].toLowerCase()]);
  fs.writeFileSync(file, buf);
  return file;
}

// Text added to the request so the model looks at the pictures.
function attachNote(paths) {
  if (!paths || !paths.length) return '';
  return '\n\n[The owner attached ' + (paths.length === 1 ? 'a picture' : paths.length + ' pictures') + '. Call look_at_image on ' +
    (paths.length === 1 ? 'it' : 'each') + ' first, asking about what the request needs:\n' + paths.map((p) => '- ' + p).join('\n') + ']';
}

module.exports = { saveImage, attachNote, shotsDir };
