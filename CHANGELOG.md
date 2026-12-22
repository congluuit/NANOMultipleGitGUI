# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Entries are derived from [Conventional Commits](https://www.conventionalcommits.org/).

## [Unreleased]

## [1.6.0] - 2026-12-22

### Added

- **Projects**: group repository tabs into projects. The button left of the tabs switches between them: only the tabs of that project are shown, with the one used last selected, and the others stay open in the background. A repository can be in several projects. Create one from that button, from a tab's right-click menu or from the command palette.
- **Badges on the tabs**: each tab shows the files to commit, the commits to pull and to push, and conflicts. The project menu adds them up per project, and a dot on its button says that another project has work waiting.
- Open repositories in other tabs are fetched in the background too (one at a time, each at most every 15 minutes, only with a signed-in account), so their "to pull" badge stays right.

### Changed

- The app is now shown as **NANO Multiple Git GUI**. The installed program, its folder and the download files keep the name NANOMultipleGitGUI, so updates install over the current version.
- **Close other tabs**, **Close tabs to the right** and **Close all tabs** act on the tabs shown, not on those of other projects.

## [1.5.1] - 2026-12-07

### Added

- **Switch AI service from Settings**: under AI commit messages, a row lists the services that are ready (a signed-in CLI, a saved key, Ollama running). One click switches, without opening AI settings.
- **Your plan and its usage**: for Codex CLI and Claude Code, AI settings shows whether the account is personal or business and how much of the 5-hour and weekly limits is used, with the time each one resets. One email can have both a personal and a business ChatGPT account; **Switch account** signs in with the other one.
- **Model and effort in one menu**: the model button lists the models the tool offers (Codex reads its own list) with an Effort submenu (low to max where the model supports it), and **Other model…** to type a name.

### Fixed

- Codex CLI, Claude Code and Gemini CLI no longer show **Sign in** when you are already signed in. The app now asks each tool, and checks again when you come back from the sign-in window.

## [1.5.0] - 2026-12-07

### Added

- **AI with your subscription instead of an API key**: OpenAI, Anthropic and Gemini each let you choose between an API key and the vendor's own command-line tool (Codex CLI, Claude Code, Gemini CLI). With the CLI, commit messages, reviews and Ask AI use the plan you already pay for: no key to paste, no API bill. The app says whether the tool is installed and signed in, installs it with one click when it is missing (needs Node.js), and opens a terminal to sign in.
- **Ollama and LM Studio found by themselves**: under OpenAI-compatible, the app looks for both on this computer. **Use** fills in the server address and lists the models you have downloaded (read with `ollama list` and `lms ls`), so you pick one instead of typing its name. **Start server** starts a server that is installed but not running. The API key is optional for local servers.

### Fixed

- A folder that holds a second Git repository inside it (a subfolder with its own `.git`) no longer breaks staging. The subfolder is marked "Separate repo", Stage and Stage all skip it, and a notice offers to open it as its own repository or to add it to `.gitignore`. Before, staging it once turned it into a broken link and every later stage of its files failed.

### Changed

- Clearer wording in the app and the guide: menu paths, ranges and the AI button are written the same way everywhere.
- New app icon: the same N with branches, redrawn with cleaner shapes and less gradient.

## [1.4.1] - 2026-11-26

### Fixed

- The app no longer opens to a blank white window on macOS Monterey (12) and older Macs. A text pattern used to find issue references (`#12`) was not understood by the older Safari engine these systems use, which stopped the whole window from loading.

## [1.4.0] - 2026-11-24

### Added

- **Conflict forecast before a merge**: the Merge dialog says whether the branch merges cleanly or which files will conflict, before anything is changed. The Rebase dialog shows the same as an estimate, and a branch's menu has **Check for conflicts**.
- **Secret Guard**: before each commit, the lines you add are checked for passwords, tokens and private keys (AWS, GitHub, GitLab, Slack, Stripe, Google, OpenAI, Anthropic, npm, PyPI, private keys and more, from the gitleaks rules). The secret is shown masked; unstage the file, ignore it once, or always ignore it in this repository. `gitleaks:allow` and `.gitleaksignore` are respected. Turn it off in Settings.
- **Search in all open repositories**: the search panel has a "This repo / All repos" switch (also Ctrl+Alt+Shift+F and the command palette). Results arrive repository by repository, and a click opens the file at the line in its tab.
- **All repositories** window: filter by changes or out of sync, group by folder or by account, tick the repositories to work on, **Push** them in the order you choose (stop at the first failure or go on), and **Commit** what is already staged in several repositories with one message. Every commit and push still goes through Commit Guard, Push Guard and Large File Guard; a repository that needs a look is skipped and marked. The LFS upload of each repository is shown before the push starts.
- The editor opens and saves files in UTF-8 with BOM, UTF-16 and Windows-1252 exactly as they were, and converts between LF and CRLF from the status bar. Markdown, SVG and JSON files have a **Preview**.
- **CSV and TSV files** open as a table in the diff: added and removed rows, changed cells with the old value, rows paired by a key column.
- **Git LFS Overview**: where LFS files are stored, the server's quota, the usage the server reports (GitLab, GitHub billing), the total size and the largest files.
- **Track with LFS** runs in the background with progress in the transfer queue, and can be stopped.
- Builds for **Windows on ARM** and **Linux ARM64**.

## [1.3.0] - 2026-11-13

### Added

- A push refused because a file is over the server's size limit no longer offers a plain Retry (which only waited for the same long upload and failed again). One click on **Move big files to LFS and push again** finds the big files in the commits not on the server yet, moves them to Git LFS and pushes again; **Take big files out of the commits** keeps them on your computer instead (and in `.gitignore`), for files too big even for LFS. Uncommitted changes are put aside and back by themselves, a backup is made first and the result has an Undo. The limit the server reported (GitHub, GitLab, Bitbucket, Azure DevOps) is remembered, so the next push is checked against it before uploading anything. The transfer queue offers the same fix.
- **Publish**: a button next to Description asks the AI for one sentence about the project, from its name, README, manifest and file types (never its code).
- **Ask AI** can now act: the answer ends with buttons for the fixes it recommends (the error's own fix, retry, fetch, pull, push, stash, LFS settings, accounts), so the problem is solved in the app instead of following steps by hand.
- **Stage all** of many files (or very big ones) shows a progress bar with the file being processed and a Cancel, instead of a frozen panel.
- While Publish pushes, **Run in background** closes the window and the push goes on in the transfer queue, so you can work in another project. When a push finishes in another tab, the status bar shows "Push done · project" and the message names the project with a button to open it.

- **All repositories**: with more than one repository open, the new toolbar button (also in the command palette) lists every open repository with its branch, the commits to pull or push, uncommitted changes and stashes. **Fetch all** updates them in one go; **Pull all** fast-forwards only the repositories that are behind and have nothing uncommitted, and leaves the others alone.
- **System notifications**: when the window is in the background, what finishes or fails (a push, an error, what a fetch brought) is also shown as a notification of the operating system. Turn it off in Settings.
- **AI review**: a button next to the commit summary asks the AI to look for mistakes in the changes you are about to commit (bugs, leftover debug code, secrets, files committed by accident). It only runs when you click it, says what is sent and asks first, and never runs by itself before a commit or a push.
- The diff view highlights the words that changed inside an edited line, so a renamed variable or a changed number stands out.
- **Gitea / Forgejo** accounts (Codeberg or your own server), signed in with an access token: push, pull and clone run as the account, and pull requests (create, review, comment, merge), issues and commit statuses work. Answering inside a line thread is not available on these servers (their API has no call for it); add a new comment on the line instead.
- **Bitbucket** and **Azure DevOps** accounts, signed in with an access token (Bitbucket: an API token and the email of your Atlassian account). Push, pull and clone run as the account, like for GitHub and GitLab; pull requests, issues and CI of these servers are not shown in the app yet.
- **Find the commit that broke it** (bisect): right-click a commit that still worked, then answer "It works" / "It is broken" for the commits the app checks out, until the first broken commit is named.
- **Find a lost commit** (reflog): everywhere HEAD has been, with a filter; create a branch on a commit to get it back after a deleted branch or a reset.
- **Patch files**: save a commit or your uncommitted changes as a patch, and apply a patch file as changes or as commits after seeing what it contains.
- **Sparse checkout**: keep only the folders you work on in a very big repository.
- **Repository statistics**: commits, authors, commits per week over the last year, most active authors and most changed files.
- The left panel lists the branches you worked on recently, also those switched to in a terminal (read from git's reflog).
- After a background fetch, a short message says what is new (commits to pull, new or deleted branches), with a Pull button.
- **Group tabs by account** (tab menu, command palette) puts the tabs of the same account next to each other.
- An **Ask AI** chat opened again after a restart still offers its everyday action buttons (fetch, pull, push, stash, LFS, accounts) when its repository is open.

### Changed

- The file size limits learned from servers are kept in the app's database (and so in a full backup) instead of the webview's storage.

### Fixed

- Publishing a repository skipped the check before pushing: a file over the server's limit was uploaded for minutes before being refused. Publish now runs it like any other push.

## [1.2.1] - 2026-11-04

### Added

- **Ask AI how to fix it**: when AI is set up (Settings, AI), every error message offers to ask it. The app shows exactly what will be sent (the error, git's output, the branch and the remotes, never a password or token) and asks first, with a "Don't ask again" option. The AI explains the error in plain words and gives the steps, and you can ask follow-up questions. Chats are kept on this computer only; delete one or the whole history from the chat window. Open the history from Settings or the command palette.
- More errors come with a button that fixes them: push a branch that has no upstream yet, create a branch on a detached HEAD, move commits refused by a protected branch to a new branch, open the conflicts or abort an unfinished merge or rebase, undo the last commit when the server found a password in it, fork a repository you may not push to, fetch first when a force push was refused because someone else pushed, and retry after a network error. Errors with no fix of their own offer to set up AI for guidance.

### Fixed

- A push refused because the remote is bound to an account of another server (for example a github.com remote with a GitLab account) now says so in plain words and offers the ways out: push to the remote of that account instead, use an account of this server for the remote and retry, or sign in to that server. The account menu warns about such a remote and greys out accounts of other servers.

## [1.2.0] - 2026-11-03

### Added

- Built-in file editor: the new **File** mode of the diff view shows the whole file with change markers in the margin. Edit and save with Ctrl+S, revert, stage or unstage one block of changes, see who last changed the current line, and compare with HEAD, a branch, a tag or a commit. Unsaved edits are kept when you switch files, and the app asks before closing with unsaved work.
- **Ctrl+P** opens any file of the repository by name (also `path:line`), or creates a new one.
- The left panel has **Branches**, **Files** and **Search** views: a file tree where you can create, rename, move and delete files and folders, and a search in every file of the repository (**Ctrl+Shift+F**) that opens the file at the line.
- **Sign in to GitLab** in one click: when a repository has a remote on a server you are not signed in to, the yellow banner and the error message offer to sign in there. The browser opens right away, and once you are signed in the repository uses that account by itself.
- Remotes in the left panel show their server and the account they use, and the Push / Pull tooltips say where they go and as which account (for example "Push main to origin (github.com), as Pret").

### Changed

- When a repository has only one signed-in account on a remote's server, that remote uses it automatically, so a gitlab.com remote works as soon as you add a GitLab account.
- Publishing a repository preselects the account chosen for that repository instead of the first account in the list.
- GitLab sign-in now asks for the `api` permission, needed to create projects, forks and merge requests from the app. Sign in again to get it on an existing GitLab account.
- Messages and the guide are easier to read: long dashes were replaced by plain sentences.

### Fixed

- Push and Pull kept using the GitHub account after switching a repository to a GitLab account, when the current branch still tracked a GitHub remote. The account menu now warns about it, and Push / Pull (toolbar and command palette) ask first: **Push to gitlab** moves the branch to the remote of the chosen account, or keep the current remote, which is remembered for that branch.

## [1.1.2] - 2026-10-21

### Added

- "Install it for me" in the setup now shows what the installer is doing while it runs: the current step (preparing, downloading, verifying, installing, finishing), a progress bar with the download percent, the latest installer lines and the elapsed time. **Cancel install** stops it at any point. The same progress view is used by **Install Ollama for me** in the AI settings.

### Fixed

- Installing Git LFS on an Intel Mac no longer fails: Homebrew can no longer install git-lfs there, so the app downloads the official git-lfs release from GitHub, checks its SHA-256 and installs it into `/usr/local/bin` (or `~/.local/bin`) without asking for an administrator password. Macs without Homebrew can now install Git LFS this way too.

## [1.1.1] - 2026-10-17

### Added

- Common git errors now come with a plain-words explanation and a one-click fix in the message bar:
  - "Unable to create '…/index.lock': File exists" → **Remove index.lock and try again** (also other `.lock` files git leaves behind).
  - A damaged index → **Rebuild the index** (your files are not touched).
  - Windows "Filename too long" → **Enable long paths** for the repository.
  - A large push cut off by the server ("RPC failed", HTTP 413) → **Raise the push buffer and try again**.
  - "detected dubious ownership" when opening a folder → **Trust this folder**.
  - Pushing to a repository created on GitHub / GitLab with a README ("refusing to merge unrelated histories") → **Merge both histories**, then Push.
  - Push rejected because the server has new commits → **Pull, then push again**; local changes in the way → **Stash changes first**.
- Pop: when you have several stashes, Pop opens a list to choose one, with the branch each stash was made on and how old it is (Pop, Apply, show files, drop). The ▾ next to Pop pops a recent stash directly.

### Changed

- When another program holds git's `index.lock` for a moment, the app waits a few seconds and carries on instead of failing at once.
- The Pop button shows how many stashes you have and is colored when there is something to pop: green when one stash from this branch pops in one click, amber when the only stash was made on another branch, blue when there are several.

## [1.1.0] - 2026-10-16

### Added

- Tabs: pin a tab (right-click → Pin tab) to keep it first and safe from "Close others / all"; drag tabs sideways to reorder them, and the order is kept for next time.
- Tabs: a "▾" list of every open tab with a filter, a right-click menu (close others / to the right / all, reopen closed tab, copy path) and shortcuts — Ctrl+Tab / Ctrl+Shift+Tab to switch, Ctrl/Cmd+Shift+T to reopen the tab you just closed.
- "+" → **Recent repositories** opens a repository you closed earlier in one click.
- After a Fetch, a short summary says which remote branches got new commits, appeared or were deleted, and how far behind your branches are — with a **Pull** button when your current branch is behind.
- Operations that can be undone (commit, reset, branch delete…) show an **Undo** button right in their success message.
- Keyboard shortcut list: press `?` anywhere outside a text field (also in Settings and the command palette).
- Command palette: **Switch to previous branch** and **Recent branches**.
- A "Getting started" checklist on the welcome screen: connect an account, open a repository, read the guide.

### Changed

- Settings is always in the top-right corner, even before you open a repository, and the welcome screen has **Check for updates**. When you postpone an update, a dot on the Settings button and an **Update now** button remind you.
- Success messages hide after 3 seconds; errors and messages with details or buttons stay 5 seconds.
- Tabs of the same account share a thin colored line, so you can tell accounts apart at a glance.

## [1.0.2] - 2026-10-16

### Fixed

- macOS: signing in to GitHub / GitLab failed with "OS keychain error: Attribute target is invalid … is not User, System, Common, or Dynamic". The keychain entry was named the Windows way; macOS and Linux now store it by service and account only.
- macOS / Linux: the app now sees tools installed with Homebrew or MacPorts (`git-lfs`, `gh`, `glab`, `brew`) when started from Finder, the Dock or a launcher. It takes the `PATH` of your login shell plus the usual tool folders at startup instead of the minimal one GUI apps get, so "restart the app to use it" no longer loops.

## [1.0.1] - 2026-10-16

### Added

- Publish a new project to GitHub / GitLab in one step: the Push button becomes **Publish** while a repository has no remote. Choose the account, where to create it (your account or an organization / group), the name and Private / Public — the app creates the repository, adds it as `origin` with that account and pushes your branch.
- Already created the repository on the web? Add it by URL (toolbar Push menu, the Remote section of the left panel, or the command palette).
- A "New project" checklist under the toolbar walks a freshly created repository through first commit → publish → push.

### Changed

- The first push of a branch that is not on the server yet is now labelled **Publish branch**.

## [1.0.0] - 2026-10-15

First public release.

### Added

- Double-click a branch in the left panel to switch to it safely: uncommitted changes can be stashed automatically and are restored when you come back to that branch.
- Custom themes: two High Contrast presets and a theme editor (export / import as JSON).
- Export / import account settings between computers through a password-encrypted file (sign-in tokens optional).
- AI commit message suggestions with your own API key (OpenAI, Anthropic, Gemini, OpenAI-compatible) or a local model through Ollama.
- "My notes" tab in My Work: colored tags, priority, pin, due date, export / import.
- Full backup and restore of all app data through a password-encrypted file.
- Full Guide in Settings: every feature explained in plain language (English / Vietnamese).
- Monorepo scaffold: Tauri 2 desktop app (React 19 + TypeScript + Vite) and a Cargo workspace of crates.
- Design tokens for Light / Dark / System themes (warm stone + ember palette) with automated WCAG AA contrast tests and a palette preview page.
- Main window: account pill, repository tabs, toolbar, sidebar, commit panel and status bar.
- Vietnamese and English UI (i18next).
- Typed IPC bindings generated with tauri-specta.
- SQLite storage with schema migrations; settings persisted in the database.
- Logging to rotating files with redaction of tokens, `Authorization` headers and URL credentials.
- CI (lint, typecheck, tests on Windows/macOS/Linux) and a release workflow producing `.exe`/`.msi`, universal `.dmg` (ad-hoc signed) and Linux packages with SHA-256 checksums; optional SignPath signing.
- Install guides for macOS and Windows, contributor and security documentation, ADR-001 to ADR-004.
- `nanomgg-credential` helper giving git and Git LFS per-account HTTPS credentials, and a virtualized canvas commit graph that stays smooth with 100k+ commits.
- Open existing repositories (from any subfolder) and create new ones with a chosen initial branch; a folder that is not a repository offers to initialize it.
- Repository tabs that are restored on the next launch, including a recovery screen when a repository folder has moved or disappeared.
- Recent repositories on the welcome screen and in the new-tab menu.
- Startup check for git ≥ 2.35 (blocking banner) and git-lfs ≥ 3.0 (dismissible warning).
- Sidebar with real local branches (upstream, ahead/behind, gone upstream), remotes, tags and stashes; status bar with remote, transport and branch.
- Automatic refresh of branches and the commit graph when a repository changes on disk (e.g. commits made in a terminal).
- `nanomgg <path>` opens a repository from the command line.
- Commit selection in the graph (mouse and keyboard) with a commit details panel: message, author/committer, parents and changed files with line counts.
- Commit search by message, author or SHA (Ctrl/Cmd+F) with match highlighting and navigation.
- Clicking a branch, remote branch or tag in the sidebar jumps to its commit.
- Incremental history refresh: new commits are read without reloading the whole history, keeping the selection and scroll position.
- Working tree panel: staged, unstaged, untracked and conflicted files with size and "Large" badges, multi-select, stage/unstage/discard per file or all, and a "WIP" row above the history.
- Diff viewer: hunk view where single hunks or individual lines can be staged, unstaged or discarded, plus inline and side-by-side views with Monaco (themed from the design tokens); file diffs of any commit.
- Commit and amend with summary/description, character counter, sign-off, Ctrl+Enter, and the identity git will record.
- Right-click menu on commits: checkout (detached), create branch or tag here, cherry-pick, revert, reset soft/mixed/hard, amend the last commit, copy SHA or subject, and actions for the branches and tags on that commit. The same branch/tag actions on sidebar rows.
- Branches: create, checkout (including remote branches as tracking branches), rename, delete (with a forced delete when not fully merged) and merge (fast-forward, no-ff, squash, ff-only).
- Banner for an in-progress merge / rebase / cherry-pick / revert with conflict count, Abort and Continue.
- Fetch, pull (merge, rebase, ff-only) and push (sets upstream for new branches, force-with-lease) with live progress and a cancel button in the status bar.
- Stash create (including untracked, keep staged), apply, pop, drop and file list.
- Git LFS panel: git-lfs version, tracked patterns, track/untrack, install the LFS hooks for the repository only.
- Large File Guard before committing (GitHub warns over 50 MB and blocks over 100 MB, GitLab warns over 50 MB) with one-click tracking in LFS.
- Multiple GitHub/GitLab accounts used side by side, including several accounts on the same host: sign-in with GitHub device flow, GitLab browser login (PKCE) or personal access tokens, GitHub Enterprise and self-hosted GitLab instances; tokens stored in the OS keychain only, with token health (missing scopes, expiry) and automatic GitLab token refresh.
- Each repository (and each remote) is bound to an account: rules by host/owner, folder or URL pick it automatically; the account pill, colored window border and tabs show which account is in use; "Use for this repo" (optionally locked) or "Only for this action"; `Ctrl/Cmd+Alt+1..9` switch accounts.
- Every git command — commit, fetch, pull, push, Git LFS, the integrated terminal — runs as the bound account through the bundled `nanomgg-credential` helper, without touching global git config; the account's identity is written to the repository's `.git/config` (can be turned off).
- SSH keys per account: generate (ed25519) or import, stored with owner-only permissions, upload to GitHub/GitLab, test which user a key authenticates as; no host aliases needed.
- Import of existing `~/.gitconfig` (including `includeIf`), `~/.ssh/config`, GitHub CLI and glab configuration on first run.
- Clone dialog listing repositories of every account, account guess from a pasted URL, destination template per account, HTTPS/SSH, shallow, submodules and Git LFS download now / later / partially.
- Commit Guard (identity email not matching the account or rule, unverified email, missing signing key) and Push Guard (commits with another author with a one-click fix, missing push permission, heavy files in unpushed commits with conversion to LFS), always with a backup ref and Undo.
- Git LFS uploads and downloads with an estimate, per-file progress, speed and ETA in a transfer queue, cancel/resume and plain-language errors (permission, quota, size limits).
- Integrated terminal (Git Bash / PowerShell / login shell) that uses the repository's account.
- Command palette (`Ctrl/Cmd+K`) with fuzzy search, including "Switch account", "Commit as", "Push as" and "Clone as".
- Rebase onto a branch or commit, and interactive rebase with drag-to-reorder (or Alt+↑/↓), pick / reword / squash / fixup / drop / edit, a preview of the result and a warning for commits that are already pushed; a backup ref is always made first.
- Undo and Redo (toolbar, `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`) for commit, amend, reset, checkout, merge, rebase, cherry-pick, revert, pull and branch create / delete / rename, without ever overwriting uncommitted work.
- Drag a branch onto another branch (sidebar or graph labels) to fast-forward, merge or rebase.
- 3-way conflict editor with per-block choices, including binary and Git LFS files with image previews and clear "ours / theirs" labels (also during a rebase, where git swaps them).
- Image diff (side by side, swipe, onion skin), also for Git LFS images.
- File history (following renames), blame with jump-to-commit and blame at the parent commit, and viewing a file at any commit.
- Submodules and worktrees in the sidebar: status, add, update, sync, remove, open as a tab; network access uses the account of each submodule's host.
- Git LFS manager: file list with download state, file locking (lock, unlock, force unlock, lock badges in the file list), lockable patterns, prune with a preview and integrity check.
- Commit signing with GPG or SSH per identity, a "Test signing" button, and the signature status (verified, untrusted key, bad…) in commit details.
- Accounts already signed in with GitHub CLI (`gh`, including several accounts per host) or GitLab CLI (`glab`) are found on start and can be added with one click: the token is read from the CLI only when you click Add, checked like a personal access token and stored in the OS keychain; the gh/glab configuration is never changed. Missing scopes come with the exact command to fix them.
- Getting-started guide on first launch: welcome (language, theme), a tool check for git, Git LFS, OpenSSH, gh, glab and WebView2 with links to the official downloads and an "Install it for me" button (winget / Homebrew / Xcode tools), accounts, and a summary with Open / Clone. It can be run again from Settings.
- Settings → Storage: size and location of the log, cache and app data folders, open / move (with progress) / back to default, clear cache and delete old logs; app data moves on the next start. Warning when the drive holding app data has less than 1 GB free.
- Check for updates from published GitHub releases (on start at most once a day and from Settings or the command palette) with release notes, "Update & restart", "Later" and "Skip this version", plus a beta channel. Builds without a signing key or repository say that updates are not enabled.
- Resizable sidebar and right panel (drag, keyboard, double-click to reset, remembered), collapsible to an icon rail (`Ctrl/Cmd+B`, `Ctrl/Cmd+Alt+B`), and a "⋯" menu for toolbar buttons that do not fit.
- Pull requests (GitHub) and merge requests (GitLab) per account: list with filters in the sidebar, details with description, timeline, commits and changed files, comments (also on lines), reviews, merge (merge / squash / rebase, delete the source branch), close / reopen, create from a branch (offers to push first), and check out a PR/MR branch — also from forks.
- Issues per repository: list, view, comment, create, close / reopen, labels and assignees, create a branch from an issue; `#` suggestions in the commit message and clickable `#123` / `!12` in commit details.
- "My work" panel gathering, across all signed-in accounts, the PRs/MRs waiting for your review, your own PRs/MRs and the issues assigned to you.
- CI status (GitHub Actions checks and statuses, GitLab pipelines) in commit details with each job and a link to its log, in the status bar for HEAD and on pull requests, with a note that CI runs after a push and does not tell whether the push worked. **Off by default**: Settings → "Show CI" turns it on; while off nothing about CI is shown or queried.
- Commit graph styled for quick reading: a "Branch / Tag" column on the left with one lane-colored pill per commit (local and remote branch merged into one pill with laptop / cloud icons, ✓ on the checked-out branch, "+N" for more refs), a connector line to the node, a faint lane-colored row band, and author avatars on commit nodes (GitHub noreply addresses, your accounts, Gravatar; initials when unavailable or when Settings → "Author avatars" is off).
- Branch context menu (sidebar and graph labels): pull (fast-forward if possible, also for a branch that is not checked out), push any branch, set / remove upstream, checkout, create worktree, create branch here, reset, edit commit message, drop commit, revert, merge / rebase, push and start a pull request, rename, delete the branch, its remote branch or both, copy branch name / SHA / web links, create tag or annotated tag. Commit menu gains edit message, drop commit, copy web link and annotated tag.
- The Push and Pull buttons show how many commits wait to be pushed (↑N) or pulled (↓N); pushing a branch that misses commits from its upstream offers "Pull, then push".
- The remotes of the open repository are fetched in the background (on open, every 5 minutes and when the window regains focus) for remotes bound to an account, so the ↓N count stays current.
- A successful push shows a green message with the number of commits, the target branch and the account used.
- Fork & clone (fork to your account or an organization, clone the fork, add `upstream`) and "Fork this repository" for an open repository.
- Every provider action shows the account it runs as and can use another account for that action only.
- Graph columns can be resized (double-click a handle to restore), the message column is the widest by default, and hovering a cut-off message, author or date shows the full text.
- `.env.example` documenting the optional build-time settings in English and Vietnamese.

### Changed

- The bundle identifier is now `io.github.congluuit.nanomultiplegitgui` (app folders follow it). On the first start, data from earlier test builds (accounts, settings, SSH keys, storage locations) is copied over automatically; sign-in tokens stay in the OS keychain.
- The app icon now uses the project's artwork (`apps/desktop/src-tauri/icons/app-icon.png` is the source for all sizes).
- The file watcher ignores changes to files matched by `.gitignore` (build output, `node_modules`...).
- Dialogs scroll inside the window instead of overflowing it; the graph hides the Author and then the Date column on narrow windows.
- The database schema moves to version 4 (new `imported_cli` sign-in method); existing data is kept.
- File rows show "Stage" / "Unstage" / "Undo" as words instead of icons, and "Stage all" / "Unstage all" stand out more.
- The graph is centered in the "Branch / Graph" column.
- English is listed before Vietnamese in the language choices.

### Fixed

- Settings → "View palette" no longer shows a blank window in release builds: the contrast check rejected the short `#fff` colors produced by the minified CSS.
- Closing a terminal on Windows 10 before it finished starting no longer hangs (the console host waited for a cursor-position answer); this also fixes opening a new terminal after closing all of them.
- Typing right after picking an issue from the `#` suggestions no longer puts the next characters before the inserted reference.
- Worktree actions work when the folder is given through a Windows short name (`RUNNER~1`) or a symlink.
- Two history refreshes arriving together (file watcher and UI) no longer reload the whole history and reset the graph version.
- Cancelling fetch, pull, push or an LFS transfer on Windows now also stops processes started by hooks (Windows Job Object).
- An HTTP 403 from the server is reported as missing permission instead of a connection problem.
- Monaco editors no longer crash the window in the Light theme of release builds (short `#fff` colors from the minified CSS); a failing center view now shows an error with a Close button instead of a blank window.
- The toolbar no longer duplicates the Fetch / Pull / Push / Branch buttons after switching repository tabs.
- Backup refs made before history rewrites are no longer drawn in the commit graph.
- Buttons no longer disappear when the window is made smaller, and the file list of the Changes panel keeps its space on short windows.
- GitHub accounts signed in through the browser no longer ask to sign in again right after signing in (and every 8 hours): their expiring tokens are now refreshed automatically, like GitLab's.

[Unreleased]: https://github.com/congluuit/NANOMultipleGitGUI/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/congluuit/NANOMultipleGitGUI/releases/tag/v1.0.0
