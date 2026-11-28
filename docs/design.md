# Code Duck design

## Flow of one request
1. The window sends the text to the main process (`ipcMain 'send'`). If the model is not running it is started (`modelserver.ensure`).
2. `Agent.run` searches the knowledge index (BM25) and appends the best 1-3 matching notes to the user message. The system prompt holds the rules, environment, project list and the project's own CLAUDE.md / AGENTS.md / CODEDUCK.md and `.codeduck/memory.md`.
3. The conversation goes to llama-server `/v1/chat/completions` with the tool list (`--jinja` enables native tool calls). Text streams to the window.
4. Tool calls are run one by one. `write` tools ask in "ask" mode, `exec` tools ask unless mode is "auto"; risky commands (recursive delete, git push/reset, deploy, DROP TABLE...) and edits outside the project or to `.env*` always ask.
5. Results go back to the model; repeat until it answers without tools (max 40 steps).
6. When the conversation grows past ~72% of the context (24k tokens), old tool results are shortened and then the oldest exchanges dropped.

## Local model notes
- Ministral 3 14B Q4_K_M: ~31 tokens/s generation on the 3060, native tool calls work. Vision via the BF16 mmproj.
- Small models sometimes write tool calls as text; `llm.parseTextToolCalls` reads `[TOOL_CALLS]name[ARGS]{...}` and JSON code blocks.
- Mistral's template requires tool-call ids of exactly 9 letters/digits: the agent rewrites all ids.
- KV cache in q8_0 keeps 24k context + model + vision projector under 12 GB.

## Screen testing
- Web pages: hidden Electron window (collects console errors, load failures) or Edge headless in the CLI.
- Windows / screen: PowerShell + System.Drawing (`CopyFromScreen`), scaled to max 1600 px wide.
- Comparison: pngjs pixel diff with tolerance, magenta diff picture, baseline approval.
- Vision questions: a separate model call with the picture (keeps pictures out of the main conversation's context).

## Ideas for later
- Fine-tune (QLoRA) on the owner's repos if retrieval is not enough; Unsloth/Axolotl on 12 GB for a 14B model is feasible but slow.
- Embedding search (e.g. a small non-Chinese embedding model) alongside BM25.
- Sub-agents: Claude Code can build specialised Code Duck agents (prompt + tool subset) as JSON presets.
- Parallel tool calls, git-aware diff view, image paste in the chat box.
