<p align="center"><img src="assets/logo.png" width="160" alt="Code Duck logo"></p>

# Code Duck

**Free to use Locally Stored Open Source Vibe Coding app**

A coding assistant that runs **entirely on your own PC**, on your own graphics card, with open models.
It reads your projects, edits files, runs commands and tests, builds and checks web pages, works with
git, and can look at the screen to check that things look right. No cloud AI, no subscription,
no code leaves your computer.

It works like an AI coding agent such as Claude Code, but the model is local: by default **Ministral 3 14B**
by Mistral AI (Apache 2.0), run with [llama.cpp](https://github.com/ggml-org/llama.cpp).

## Features
- **Agent with tools**: read, search, edit and create files; run PowerShell, Git Bash or WSL commands; run
  long-running dev servers in the background; call local APIs.
- **Asks before acting**: file edits and commands need your OK (or relax it per session). Deleting,
  pushing, deploying, connecting to servers, installing software and `sudo` always ask.
- **Tests**: finds and runs npm/Vitest/Jest, pytest, CMake/ctest and Unreal automation tests.
- **Screen tests**: pictures of web pages (exact desktop and phone sizes, console errors collected),
  program windows or the whole screen, compared with an approved picture and checked by the vision model.
- **Security gate**: before any `git push`, deploy, `scp`/`rsync`, `docker push` or `npm publish`, the code
  being sent is scanned for leaked secrets, injection, XSS, unsafe code and vulnerable packages
  (npm audit, OSV.dev). The push is refused while anything serious remains.
- **Knowledge**: built-in guides (C++, Unreal, Python, JavaScript/TypeScript, Next.js and Vercel, SQL,
  MariaDB/PostgreSQL, web design, git, Linux distribution building, Docker and server deploys, Electron,
  secure coding), plus your own private notes, searched automatically for every request.
- **Private notebook**: Code Duck keeps notes on what it did and learned, in your user folder, never
  inside your projects, so it is never committed or deployed.
- **Roles**: General coder, Web designer, Linux distro builder, Code reviewer, Deployer. Add your own
  as small JSON files.
- **Model updates that never break anything**: it can look for newer open models that fit your
  graphics card, download one only after you agree, test it, and switch only if it scores at least as
  well. Old models stay installed as fallback.
- **Works with Claude Code** (optional): an MCP server lets Claude Code hand smaller tasks to Code Duck.

## PC requirements

Code Duck has been tested on the "recommended" setup below. The other rows are estimates.

| | Minimum (works, slow) | Recommended (tested) | Best |
|---|---|---|---|
| System | Windows 10 or 11, 64-bit | Windows 11, 64-bit | Windows 11, 64-bit |
| Graphics card | 8 GB (NVIDIA, AMD or Intel), or none (processor only) | NVIDIA RTX with **12 GB** (tested: RTX 3060 12 GB) | 16-24 GB or more, or two cards |
| Memory (RAM) | 16 GB | 32 GB | 64 GB |
| Processor | 4 cores | 6 cores or more | 8 cores or more |
| Free disk space | 15 GB | 20 GB on an SSD | 50 GB+ on an SSD (room for more models) |
| Graphics driver | NVIDIA 550+, or a current AMD/Intel driver | current | current |
| Speed (14B model, writing) | about 11 tokens/s with an 8 GB card (measured*); processor only: a few tokens/s | about 30 tokens/s writing, 1,100 tokens/s reading | faster, longer conversations, and bigger models (24B coding models) fit fully |

\* Measured on the RTX 3060 with only 7.5 GB of the model's layers on the card, the rest in RAM.

What the space is for: the program (~150 MB), llama.cpp (about 730 MB for NVIDIA, 40 MB for AMD/Intel,
25 MB for processor-only) and the model (9.1 GB, including the part that reads pictures).

### Which graphics cards work
First-run setup looks at your PC and picks the matching llama.cpp build:
- **NVIDIA**: the CUDA build (fastest). Chosen even if the processor also has built-in AMD/Intel graphics.
- **AMD Radeon and Intel Arc**: the Vulkan build. Built-in graphics chips work too, but slowly. Newer
  Radeon RX cards can be faster with AMD's ROCm build: set `"llamaCpp": {"variant": "rocm-10.0-x64"}` in
  settings and delete `%APPDATA%\CodeDuck\llama` to reinstall (not tested yet).
- **No suitable card**: the processor-only build. It works, slowly.

### Graphics card + RAM, and hybrid setups
- **Too little card memory?** Code Duck splits the model automatically: what fits goes on the card, the
  rest runs from normal RAM on the processor. Slower, but it works.
- **Card busy** (a game, a game engine, another AI program)? Code Duck offers to wait, or to load split
  between card and RAM. Set `"ramSplitWhenBusy": true` to always split instead of waiting.
- **Two or more graphics cards** in one PC: llama.cpp spreads the model over them. Set the share with
  `"extraLlamaArgs": ["--tensor-split", "3,1"]` (e.g. 3 parts on the first card, 1 on the second).
- **Another PC's graphics card**: llama.cpp's RPC server (`ggml-rpc-server.exe` from the same llama.cpp
  download) runs on the other PC; add `"extraLlamaArgs": ["--rpc", "192.168.1.20:50052"]`. Only do this on
  your own private network: the RPC server has no password.
These advanced setups have not been tested with Code Duck yet.

## Install
1. Download `Code Duck <version>.exe` from the Releases page and run it (portable: no installation).
2. On first start it shows what is missing (llama.cpp and the model), with sizes and licences. Click
   **Download and set up**. Downloads resume if interrupted.
3. Pick a project folder, click **Start** next to the model name, and ask for something.

Everything Code Duck stores is in `%APPDATA%\CodeDuck`:
`settings.json`, `knowledge\` (your private notes), `agents\` (your own roles), `notebook\`, `models\`, `llama\`.

## What goes online
Code Duck sends nothing about your code anywhere. It only goes online when:
- first-run setup downloads llama.cpp (GitHub) and the model (Hugging Face);
- you ask it to search the web, read a page, look up security advisories (OSV.dev, GitHub) or check for newer models (Hugging Face);
- a command you approved does (e.g. `npm install`, `git push`).

## Settings worth knowing (`%APPDATA%\CodeDuck\settings.json`)
- `permissionMode`: `ask` (default), `edits`, or `auto`.
- `ownerRules`: rules Code Duck always follows (shown to the model in every request).
- `excludedModelMakers`: e.g. `["China", "Russia"]` to have the model check skip models from developers in those countries.
- `models`, `model`: installed models and the default. `llamaServer`: use your own llama.cpp build.
- `knowledgeSources`: extra folders of Markdown to search (e.g. a framework's docs inside `node_modules`).
- `unrealEditorCmd`: path to `UnrealEditor-Cmd.exe` for Unreal automation tests.

Your own knowledge pages go in `%APPDATA%\CodeDuck\knowledge\` (Markdown). A page with the same name as a
built-in guide (e.g. `stack\nextjs-vercel.md`) replaces it. List your projects in
`%APPDATA%\CodeDuck\knowledge\projects.json` so Code Duck knows where they are.

## Use from Claude Code (optional)
Needs Node.js 22+ and this source code:
```
claude mcp add code-duck -- node "<path to Code Duck>/src/mcp.js"
```
Claude Code then gets `code_duck_task`, `code_duck_knowledge`, `code_duck_status` and `code_duck_unload`.

## Build from source
Needs Node.js 22 or newer.
```
npm install
npm start            run the app
npm test             unit tests
npm run eval         test the current model on fixed tasks
npm run dist         build the portable .exe into dist\
```

## Authors and supporters
Code Duck was created by **Philip Cripe**, its author and supporter, together with the Code Duck authors
(everyone who contributes).

## Licence
Code Duck is free software under the [MIT licence](LICENSE): you may use, copy, change, share and sell
it, as long as the copyright notice and licence text stay with it. It comes without any warranty.

## Licences of what Code Duck uses
- llama.cpp: MIT. NVIDIA CUDA runtime files: redistributable under NVIDIA's CUDA licence.
- Ministral 3 14B: Apache 2.0 (Mistral AI).
- Electron: MIT. pngjs: MIT.
