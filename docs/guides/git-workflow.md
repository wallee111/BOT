# Git basics

**1. See what changed**

```bash
git status
```

**2. Stage the changes.** `-A` means everything.

```bash
git add -A
```

**3. Commit with a message**

```bash
git commit -m "feat(notes): add a word count"
```

**4. Push**

```bash
git push
```

The first push of a new branch must set the remote branch:

```bash
git push -u origin <branch-name>
```

Do new work on a branch, then open a pull request to `main`. Do not add commits to a branch after its pull request is merged: they do not reach `main`.
