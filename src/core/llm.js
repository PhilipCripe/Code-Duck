// Talks to the local llama-server through its OpenAI-style /v1/chat/completions endpoint.
// Streams text, collects native tool calls, and falls back to reading tool calls written as text
// (small local models sometimes print them instead of using the tool-call format).

async function chat({ url, messages, tools, temperature = 0.15, maxTokens = 4096, onToken = () => {}, signal }) {
  const body = { model: 'local', messages, temperature, max_tokens: maxTokens, stream: true };
  if (tools && tools.length) { body.tools = tools; body.tool_choice = 'auto'; }
  const r = await fetch(url + '/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error('Model server error ' + r.status + ': ' + t.slice(0, 600));
  }
  let content = '';
  let finish = null;
  let usage = null;
  const calls = [];
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of r.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let j;
      try { j = JSON.parse(data); } catch { continue; }
      if (j.usage) usage = j.usage;
      if (j.timings) usage = { ...(usage || {}), timings: j.timings };
      const ch = j.choices && j.choices[0];
      if (!ch) continue;
      if (ch.finish_reason) finish = ch.finish_reason;
      const d = ch.delta || {};
      if (d.content) { content += d.content; onToken(d.content); }
      for (const tc of d.tool_calls || []) {
        const k = tc.index ?? calls.length;
        calls[k] = calls[k] || { id: tc.id || 'call_' + k + '_' + Date.now(), type: 'function', function: { name: '', arguments: '' } };
        if (tc.id) calls[k].id = tc.id;
        if (tc.function && tc.function.name) calls[k].function.name += tc.function.name;
        if (tc.function && tc.function.arguments) calls[k].function.arguments += tc.function.arguments;
      }
    }
  }
  let toolCalls = calls.filter(Boolean);
  if (!toolCalls.length && tools && tools.length) {
    const parsed = parseTextToolCalls(content, tools.map((t) => t.function.name));
    if (parsed.calls.length) { toolCalls = parsed.calls; content = parsed.rest; }
  }
  return { content, toolCalls, finish, usage };
}

// Reads tool calls a model wrote as plain text. Understands:
//   [TOOL_CALLS]name[ARGS]{...}            (Mistral raw format)
//   [TOOL_CALLS][{"name":..,"arguments":..}]
//   ```json {"tool": "name", "args": {...}} ```  or {"name":..,"arguments":..}
function parseTextToolCalls(text, names) {
  const known = new Set(names);
  const calls = [];
  let rest = text;
  const add = (name, args) => {
    if (!known.has(name)) return false;
    calls.push({ id: 'call_t' + calls.length + '_' + Date.now(), type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args || {}) } });
    return true;
  };

  const raw = /\[TOOL_CALLS\]\s*([A-Za-z_][\w]*)\s*\[ARGS\]\s*/g;
  let m;
  while ((m = raw.exec(text))) {
    const obj = readJson(text, m.index + m[0].length);
    if (obj && add(m[1], obj.value)) rest = rest.replace(text.slice(m.index, obj.end), '');
  }
  if (!calls.length) {
    const idx = text.indexOf('[TOOL_CALLS]');
    if (idx >= 0) {
      const obj = readJson(text, idx + 12);
      const list = obj && (Array.isArray(obj.value) ? obj.value : [obj.value]);
      for (const c of list || []) add(c.name, c.arguments || c.parameters || {});
      if (calls.length) rest = text.slice(0, idx) + text.slice(obj.end);
    }
  }
  if (!calls.length) {
    const fence = /```(?:json|tool)?\s*([\[{][\s\S]*?)```/g;
    while ((m = fence.exec(text))) {
      let v;
      try { v = JSON.parse(m[1]); } catch { continue; }
      for (const c of Array.isArray(v) ? v : [v]) {
        const name = c.tool || c.name || c.function;
        if (typeof name === 'string' && add(name, c.args || c.arguments || c.parameters || {})) rest = rest.replace(m[0], '');
      }
    }
  }
  return { calls, rest: rest.trim() };
}

// Reads one JSON value starting at position `from` (skipping spaces). Returns {value, end} or null.
function readJson(text, from) {
  let i = from;
  while (i < text.length && /\s/.test(text[i])) i++;
  const open = text[i];
  if (open !== '{' && open !== '[') return null;
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) {
        try { return { value: JSON.parse(text.slice(i, j + 1)), end: j + 1 }; } catch { return null; }
      }
    }
  }
  return null;
}

// Parses a tool call's argument string, forgiving small mistakes local models make.
function parseArgs(s) {
  if (!s) return {};
  if (typeof s === 'object') return s;
  try { return JSON.parse(s); } catch { /* try repairs */ }
  const fixed = s.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"');
  try { return JSON.parse(fixed); } catch { /* give up */ }
  const obj = readJson(s, 0);
  if (obj) return obj.value;
  throw new Error('Could not read the tool arguments as JSON: ' + s.slice(0, 200));
}

module.exports = { chat, parseTextToolCalls, parseArgs, readJson };
