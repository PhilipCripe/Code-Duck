/* global duck */
// First-run setup screen: shown when llama.cpp or the model file is missing (e.g. a fresh install).
(async function firstRun() {
  const q = (s) => document.querySelector(s);
  let st;
  try { st = await duck.setupStatus(); } catch { return; }
  if (st.ready) return;
  const list = q('#setupList');
  list.innerHTML = '';
  const li = (t) => { const e = document.createElement('li'); e.textContent = t; list.appendChild(e); };
  if (!st.llama.ok) {
    const g = st.gpuInfo || {};
    const where = g.vendor === 'nvidia' ? ' on your ' + g.name + ' (NVIDIA CUDA version)'
      : g.vendor === 'amd' || g.vendor === 'intel' ? ' on your ' + g.name + ' (Vulkan version' + (g.integrated ? '; this is a built-in graphics chip, so expect it to be slow' : '') + ')'
      : ' on the processor (no supported graphics card found, so it will be slow)';
    li('llama.cpp, the program that runs the model' + where + ': about ' + st.llama.sizeMb + ' MB. Licence: ' + st.llama.licence + '.');
  }
  if (!st.model.ok) {
    if (st.model.canDownload) li(st.model.name + ' by ' + st.model.maker + ': about ' + st.model.sizeGb + ' GB. Licence: ' + st.model.licence + '. Needs a graphics card with about 12 GB of memory for full speed.');
    else li('The model file for ' + (st.model.name || 'the chosen model') + ' was not found. Set its path in the Model tab.');
  }
  q('#setupGo').hidden = !st.model.canDownload && st.model.ok === false && st.llama.ok;
  q('#setup').hidden = false;
  q('#setupLater').onclick = () => { q('#setup').hidden = true; };
  const log = q('#setupLog');
  duck.onSetupProgress((t) => {
    log.hidden = false;
    const lines = log.textContent.split('\n');
    // replace the last progress line for the same download instead of adding hundreds of lines
    const key = t.split(':')[0];
    if (lines.length && lines[lines.length - 1].split(':')[0] === key) lines[lines.length - 1] = t; else lines.push(t);
    log.textContent = lines.filter(Boolean).join('\n');
  });
  q('#setupGo').onclick = async () => {
    q('#setupGo').disabled = true; q('#setupLater').disabled = true;
    q('#setupGo').textContent = 'Downloading...';
    const r = await duck.setupRun();
    q('#setupLater').disabled = false;
    if (r.ok && r.status.ready) {
      q('#setupGo').textContent = 'Done';
      log.textContent += '\nAll set. Click Start next to the model name to begin.';
      q('#setupLater').textContent = 'Close';
    } else {
      q('#setupGo').disabled = false; q('#setupGo').textContent = 'Try again';
      log.hidden = false; log.textContent += '\nProblem: ' + (r.error || 'something is still missing');
    }
  };
})();
