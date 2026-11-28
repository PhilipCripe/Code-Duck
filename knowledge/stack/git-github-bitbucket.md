# Git, GitHub and Bitbucket

Git for Windows includes Git Bash. GitHub's optional `gh` command-line tool: ask the owner before installing (`winget install GitHub.cli`, about 40 MB); the owner signs in with `gh auth login` themself.

## Everyday git
- Look first: `git status`, `git diff`, `git diff --staged`, `git log --oneline -15`, `git branch -vv`.
- Save work: `git add <files>` (avoid `git add -A` when untracked junk or secrets may exist), `git commit -m "Say what and why"`. Commit only when the owner asks.
- Update: `git fetch`, then `git pull --rebase` on your own branch, or merge main into it: `git merge origin/main`.
- Undo safely: `git restore <file>` (discard local edits to a file: ask first, it loses work), `git revert <commit>` (new commit that undoes one; safe on shared branches). Avoid `reset --hard` and force-push.
- See who changed a line: `git blame -L 40,60 path`. Find when a bug appeared: `git bisect`.
- Stash: `git stash push -m "wip"`, `git stash pop`.
- `.gitignore` must cover: `node_modules/`, `.next/`, `.env*`, `dist/`, `build/`, `.venv*/`, `__pycache__/`, Unreal `Binaries/ Intermediate/ Saved/ DerivedDataCache/`, model weights (`*.gguf`, `*.safetensors`).
- Large binary files (Unreal content, models): Git LFS (`git lfs install`, `git lfs track "*.uasset"`) or keep them out of git.

## Remotes and sign-in
- Never put tokens or passwords in remote URLs. Git Credential Manager (bundled with Git for Windows) stores sign-ins safely; the owner signs in when the browser window opens.
- SSH instead: `ssh-keygen -t ed25519 -C "code duck"` then add the `.pub` key in GitHub/Bitbucket settings (the owner does the adding). Test: `ssh -T git@github.com`, `ssh -T git@bitbucket.org`.
- Add a remote: `git remote add origin https://github.com/<user>/<repo>.git` or `https://bitbucket.org/<workspace>/<repo>.git`.

## GitHub
- Create a repo: owner creates it on github.com, or with gh: `gh repo create <name> --private --source . --push` (asks).
- Pull requests: `gh pr create --fill`, `gh pr view --web`, `gh pr checks`. Actions CI files live in `.github/workflows/*.yml`.

## Bitbucket
- Pull requests are made on bitbucket.org (no official CLI). Pipelines config: `bitbucket-pipelines.yml`.

## Writing good commits
- One logical change per commit. Subject line under ~70 characters, imperative ("Fix rankings sort for ties"). Body says why.
