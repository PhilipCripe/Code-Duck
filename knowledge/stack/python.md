# Python guide

## Virtual environments on Windows
- Create: `python -m venv .venv`. Run without activating: `.\.venv\Scripts\python.exe -m pip install -r requirements.txt`.
- Always call `python -m pip` / `python -m pytest` with the venv's python so the right packages are used.
- Ask the owner before installing large packages (torch, CUDA wheels): state the size.

## Style
- Type hints, `pathlib.Path` for paths, f-strings, `dataclasses` for plain records.
- `with open(p, encoding="utf-8")` always set encoding on Windows (default is cp1252 and breaks on non-ASCII).
- `subprocess.run([...], check=True, capture_output=True, text=True)`; pass a list, not a shell string. `creationflags=subprocess.CREATE_NO_WINDOW` hides console windows.
- `json.dumps(obj, indent=2, ensure_ascii=False)`.
- Logging: `logging.basicConfig(level=logging.INFO)`; `log = logging.getLogger(__name__)`.
- Don't catch bare `except:`; catch specific exceptions and keep the message.

```python
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
import json

class H(BaseHTTPRequestHandler):
    def _json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path == "/health": return self._json(200, {"ok": True})
        self._json(404, {"error": "not found"})
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        self._json(200, {"got": body})

ThreadingHTTPServer(("127.0.0.1", 8765), H).serve_forever()
```
Bind to 127.0.0.1, not 0.0.0.0, for local tools.

```python
from fastapi import FastAPI
from pydantic import BaseModel
app = FastAPI()
class Item(BaseModel):
    name: str
@app.post("/items")
async def add(item: Item): return {"ok": True, "name": item.name}
```
Run: `uvicorn main:app --host 127.0.0.1 --port 7000 --reload`.

## Testing with pytest
- Files `tests/test_*.py`, functions `test_*`, plain `assert`.
- Fixtures: `tmp_path` (temp folder), `monkeypatch` (env vars, attributes), `capsys`.
- Run: `python -m pytest -q`, one test: `python -m pytest -q tests/test_x.py::test_name`, stop at first failure: `-x`.
- Parametrize: `@pytest.mark.parametrize("a,b", [(1, 2), (3, 4)])`.
- Without pytest: `python -m unittest discover -s tests`.

## GPU / AI processes
- `torch.cuda.is_available()`, `torch.cuda.mem_get_info()` to check memory.
- 4-bit loading: bitsandbytes NF4 via `BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4")`.

## Blender scripting (headless)
`blender --background --python script.py -- arg1 arg2`; inside, args after `--` are `sys.argv[sys.argv.index("--")+1:]`. `import bpy`. Export: `bpy.ops.export_scene.fbx(filepath=..., global_scale=1.0, apply_unit_scale=True)`, `bpy.ops.export_scene.gltf(filepath=...)`.
