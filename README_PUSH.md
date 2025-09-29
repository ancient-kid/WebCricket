How to push this project to GitHub (create `WebCricket` repo)

1) Initialize local git (if not already)

```powershell
cd D:\Playground\WebCricket
git init
git add .
git commit -m "Initial commit - WebCricket project"
```

2) Create a GitHub repository named `WebCricket`
- You can create it via the GitHub web UI or use the gh CLI:

```powershell
# using GitHub CLI (install from https://cli.github.com/)
gh repo create WebCricket --public --source=. --remote=origin --push
```

If you prefer web UI: create repo `WebCricket`, then add remote and push:

```powershell
git remote add origin https://github.com/<your-username>/WebCricket.git
git branch -M main
git push -u origin main
```

3) If large files are present (e.g., DB, builds), they are already excluded by `.gitignore`. If you accidentally committed files, remove them from git history before pushing:

```powershell
# remove tracked DB file
git rm --cached handcricket/data/handcricket_db.mv.db
git commit -m "Remove DB file from history"
```

4) After push, verify repository on GitHub and check `.gitignore` to ensure node_modules and `handcricket/data` are ignored.

Troubleshooting:
- If your push is rejected due to size, check `git status` and `git ls-files` to find large files and remove them with `git rm --cached <path>`.
- Use `git lfs` for large binary files if needed.

