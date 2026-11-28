# Testing and screen testing with Code Duck

## Which tests to run
- `run_tests` with no kind finds and runs: `npm test`, lint, TypeScript check, pytest, ctest, custom commands in `.codeduck/tests.json` (`{"commands":[{"name":"build","command":"npm.cmd run build"}]}`).
- Unreal: `run_tests` kind `unreal`, filter like `Project.Survival` (editor must be closed).
- Screen tests: `run_tests` kind `screen`.
- After every code change: run the closest test first (one file), then the whole suite, then the build when the change touches config or bundling.

## Screen tests file: .codeduck/screentests.json
```json
{ "tests": [
  { "name": "home", "url": "http://localhost:3000/", "width": 1280, "height": 800, "wait": 3000,
    "threshold": 0.01, "ask": "Does the page show the site header and main content with no error message?" },
  { "name": "home-mobile", "url": "http://localhost:3000/", "width": 390, "height": 844, "ask": "Is the layout readable on a phone with no text cut off?" },
  { "name": "unreal-editor", "window": "UnrealEditor", "compare": false, "ask": "Is a level viewport visible with no error dialog?" },
  { "name": "desktop", "screen": true, "compare": false }
] }
```
Fields: `url` | `window` (process name) | `screen`; `width`/`height`/`wait` (ms) for pages; `threshold` = share of pixels allowed to change (0.01 = 1%); `tolerance` = colour difference ignored per pixel (default 24); `compare: false` skips the picture comparison; `ask` = yes/no question for the vision model; `failOnConsoleErrors: false` to ignore browser console errors.

How it works: pictures go to `.codeduck/screens/latest/`; the first run saves `baseline/`; later runs compare and write a magenta `diff/` picture. After an intended visual change, approve new baselines (Tests tab button) so the next run compares against them.

## Ad-hoc visual checks
- `screenshot` with `url` (+ question): captures a page and reports console errors and load failures.
- `screenshot` with `window: "UnrealEditor"` / `"electron"` / `"chrome"` or no target for the whole screen.
- The vision model is a 14B model: ask concrete, checkable questions ("Is there a red error banner?", "How many product cards are visible?") rather than "is it good?". Pixel diffs catch small changes the model misses.

