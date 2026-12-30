# SUPER.MD

A virtual filesystem for Markdown files that run their own code.

super.md mounts a folder on your machine. Inside that folder, `.super.md` files behave like
normal Markdown when you edit them, and like live programs when you read them: the code blocks
are executed at read time and their output replaces the block.

<img width="400" height="" alt="carbon (3)" src="https://github.com/user-attachments/assets/5d3bd3b9-1258-4458-a133-8835b940ae63" />
<img width="400" height="" alt="carbon (4)" src="https://github.com/user-attachments/assets/36ea6e67-9406-47dd-af8f-e7dd977654b1" />

---

## 1. Requirements

- **Node.js 20 or newer** (`node -v` to check)
- **FUSE** — Linux (`fuse3` / `libfuse2`) or macOS (macFUSE)
- Build tools for the native dependencies (`better-sqlite3`, `fuse-native`):
  - Debian/Ubuntu: `sudo apt install build-essential python3 fuse3`
  - Fedora: `sudo dnf install gcc-c++ make python3 fuse-libs`
  - macOS: `xcode-select --install` + macFUSE
- super.md runs on **Linux and macOS** only (no Windows).

Scheduled tasks (section 10) additionally require **Linux with systemd**.

---

## 2. Install

```bash
npm install -g @ippodake.labs/super-md
```

This installs the `super-md` command. Running it with no arguments prints the usage
(and exits with code `1`):

```bash
super-md
```

```
Uso: super-md <project_dir> [--mode edit|exec]
     super-md mounts list|close <path>|close-all
```

You can also run it without installing:

```bash
npx @ippodake.labs/super-md <project_directory>
```

---

## 3. First run

```bash
super-md ~/my-project
```

The first time you open a project it asks where the virtual filesystem should be mounted
(the message is in Spanish):

```
No se encontró punto de montaje para este proyecto.
Escribe la ruta donde quieres montar el VFS:
```

Type a path (it is created if it does not exist), for example `/tmp/vfs`, and press Enter.
The answer is saved in `<project>/.super_md/config.json` so you are only asked once:

```
Configuración guardada en: /home/you/my-project/.super_md/config.json
VFS ONLINE: /tmp/vfs
```

**`VFS ONLINE: <path>` means you are ready.** From now on, treat `<path>` as a normal folder:
open it in your editor, `cd` into it, `cat` files, run scripts on them.

Press **Ctrl+C** in the super.md terminal to unmount and exit.

> Tip: pick a mount point that is empty and dedicated to this project, e.g. `~/vfs/my-project`.

---

## 4. What gets created

Inside your project:

```
my-project/
├── .super_md/
│   ├── config.json        # mount point (the only setting super.md reads)
│   ├── archives/          # where every .super.md file actually lives
│   ├── scripts/           # working folder for ```script blocks
│   ├── scheduler/scripts/ # files used by scheduled tasks
│   └── cache.db           # cached block results (SQLite)
└── ... your real files ...
```

At the mount root you will also see a virtual file called **`.mode`** (section 6).

> `.super_md`, `node_modules`, `.git` and `mnt` are hidden at the root of the mount. They are
> still there — just not listed.

---

## 5. Files in the mount

| What you do | Where it lands |
| :--- | :--- |
| Create/edit a normal file (`notes.txt`, `data.json`, `photo.png`) | your project folder |
| Create/edit a `something.super.md` file | `<project>/.super_md/archives/` |
| Create a folder | your project folder |
| Create a `*.task.md` file | your project folder (section 10) |

**Rule: create `.super.md` files through the mount**, e.g. `touch /tmp/vfs/idea.super.md` or
from your editor while the folder is open. A `.super.md` file you drop into the project folder
by hand is in the wrong place and reading it through the mount fails with an I/O error — move
it into `.super_md/archives/` and it works again.

Everything else behaves exactly like a regular folder:

- Standard `.md` files are untouched — no blocks are executed.
- Several code blocks per file are fine.
- Subfolders work: `reports/weekly.super.md` is a valid file.
- `mkdir`, `mv` and `rm` work through the mount.
- **`rmdir` is not supported** — removing a directory gives `ENOSYS: Function not implemented`.
  Delete it from the real project folder instead (`rm -rf <project>/<dir>`).
- `ls -la` shows **1 MB** as the size of every file. That is a display quirk of the mount;
  the content you read is correct.

---

## 6. Modes

super.md has two modes. The mode decides what you get when you **read** a `.super.md` file.

| Mode | What `cat file.super.md` returns |
| :--- | :--- |
| **edit** (default) | the raw source, code blocks included |
| **exec** | the source with every code block replaced by its output |

### Switching modes

**From the terminal running super.md** (needs a real terminal, not a background/pipe):

| Key | Action |
| :--- | :--- |
| `1` or `e` | edit mode |
| `2` or `x` | exec mode |
| `Ctrl+C` | unmount and quit |

**When starting:**

```bash
super-md ~/my-project --mode exec    # start directly in exec mode
super-md ~/my-project --mode edit    # start in edit mode (default)
```

**From anywhere else** (scripts, other terminals, no TTY) using the virtual `.mode` file:

```bash
cat /tmp/vfs/.mode              # shows the current mode: "edit" or "exec"
echo exec > /tmp/vfs/.mode      # switch to exec
echo edit > /tmp/vfs/.mode      # switch to edit
```

Only the values `edit` and `exec` are accepted; anything else makes the write fail.

> Exec mode changes what reads return. It is **not** a write lock: saving a `.super.md` file
> while in exec mode still modifies the source.

---

## 7. Code blocks

Blocks only run when you read the file in **exec** mode.

### `run-node` — JavaScript with Node.js

````markdown
# My report

```run-node
console.log("## Today is " + new Date().toISOString().slice(0, 10));
```
````

`cat report.super.md` in exec mode returns:

````markdown
# My report

## Today is 2026-12-30
````

The code runs with the **project folder as the working directory**, and `fs` and `path` are
already available. `await` works at the top level of the block.

### `run` — any shell command

````markdown
```run
echo "**hello** from $(pwd)"
```
````

Runs with the **project folder as the working directory**.

### `script` — commands run from the scripts folder

````markdown
```script
./build.sh
```
````

Runs with `<project>/.super_md/scripts` as the working directory, so put helper scripts there.

### Helpers for `run-node`

Load them with `use()` before calling:

| Helper | What it does |
| :--- | :--- |
| `use("read")` | `read("file.txt")` → file contents as a string |
| `use("ls")` | `ls(".")` → array of names in a folder |
| `use("exists")` | `exists("file.txt")` → `true` / `false` |
| `use("json")` | `json("data.json")` → parsed object, or `null` if it is missing/invalid |
| `use("print")` | `print("...")` → same as `console.log` |

````markdown
```run-node
use("ls");
use("read");
console.log("files: " + ls(".").join(", "));
console.log("first line: " + read("README.md").split("\n")[0]);
```
````

Asking for a helper that does not exist raises `Helper 'x' not found`.

### Errors and limits

- Every block has a **10 second timeout**.
- A failing block does not break the file: the error is printed **in place of the block** and
  the rest of the document is processed normally.

````markdown
[Error en RUN: Command failed: ...]
[Error en RUN-NODE: ReferenceError: foo is not defined]
````

- The super-md terminal logs each run: `[EXEC START]`, `[EXEC SUCCESS]`, `[EXEC ERROR]`.

---

## 8. Caching

Append `:<duration>` to the block tag to reuse its output instead of running it again:

````markdown
```run:10m
curl -s https://api.example.com/stats
```
````

Supported units: **`s`** seconds, **`m`** minutes, **`h`** hours, **`d`** days.
Examples: `:30s`, `:10m`, `:1h`, `:7d`.

- While the result is fresh, reading the file logs `[CACHE HIT] Found in cache (TTL: 10m)`
  and nothing is executed.
- When it expires, the block runs again on the next read.
- Results are stored in `<project>/.super_md/cache.db`. Delete that file to clear everything.

---

## 9. Transmutation: `.super.html.md` → `.super.html`

Name a file `name.super.<extension>.md` and, in **exec mode**, it appears in listings without
the trailing `.md`:

```
reporte.super.html.md   →   reporte.super.html   (exec mode)
reporte.super.html.md   →   reporte.super.html.md (edit mode)
```

Reading `reporte.super.html` in exec mode returns a complete HTML page — the code blocks run
first, then the Markdown is rendered:

```html
<html>
    <head><style>body { font-family: sans-serif; padding: 40px; }</style></head>
    <body><h1>My report</h1>...</body>
</html>
```

So you can do this while mounted:

```bash
echo exec > /tmp/vfs/.mode
cat /tmp/vfs/reporte.super.html > ~/reporte.html   # ready to open in a browser
```

The same renaming applies to other extensions (`notes.super.txt.md` is listed as
`notes.super.txt` in exec mode), but only `.html` gets the HTML wrapper.

---

## 10. Scheduled tasks

A file ending in **`.task.md`** works like a cron job written in Markdown: save it while the
filesystem is mounted and super.md registers a systemd timer for it.

**Requirements:** Linux + systemd user session, and the file must be created/saved **through
the mount while super.md is running**.

### Fields (frontmatter at the top of the file)

| Key | Required | Description |
| :--- | :--- | :--- |
| `schedule` | yes | cron expression `min hour dom mon dow` — `0 9 * * *` = every day at 09:00 |
| `executor` | no | `shell` (default) runs the body as a script · `ai` sends the body as a prompt to `command` |
| `command` | with `ai` | the program that receives the prompt (your LLM CLI) |
| `expires` | no | `30s`, `5m`, `2h`, `7d` or a date — when it passes, the task stops and the file is deleted |

Everything below the frontmatter is the body: the script to run (`shell`) or the prompt to send (`ai`).

### Example 1 — run something every day at 9:00

````markdown
---
schedule: 0 9 * * *
expires: 7d
---
echo "hello from the scheduler"
````

### Example 2 — launch an AI agent every day at 9:00

````markdown
---
schedule: 0 9 * * *
executor: ai
command: kilo run --auto "$(cat {prompt})"
---
Escribe un resumen diario del proyecto.
````

- `{prompt}` is replaced by the path of a file containing your body — use it as
  `$(cat {prompt})` (as above) or `--file {prompt}`.
- If the command has no `{prompt}`, the body is piped to the command's **stdin**.

### Updating and removing tasks

- **Edit and save** the file → the schedule is updated.
- **Delete** the file → the task stops and its units are removed.
- The timer shows up as `super-task-<name>.timer`; the script and prompt live in
  `<project>/.super_md/scheduler/scripts/`.

Check your tasks with:

```bash
systemctl --user list-timers 'super-task-*'
```

---

## 11. Managing mounts

If a mount is stuck (after a crash, or if you killed the process):

```bash
super-md mounts list           # list active FUSE mounts
super-md mounts close <path>   # unmount one path, e.g. ~/vfs/my-project
super-md mounts close-all      # unmount every FUSE mount on the system
```

> ⚠️ **`mounts list` and `mounts close-all` act on every FUSE mount on your machine**, not only
> super.md's — that includes mounts from other tools. Prefer `mounts close <path>` with the
> exact path you want freed.

Notes:

- Unmounting does not stop the super.md process. Press **Ctrl+C** in its terminal (or kill it)
  so it does not stay around holding the mount point.
- Mounting a path that is already mounted makes super.md exit with code `1` and no message.
  Unmount it first (see above).

---

## 12. Workflows

### A live notebook

```bash
super-md ~/notes --mode edit
# in another terminal:
cat ~/vfs/notes/todo.super.md        # raw source
echo exec > ~/vfs/notes/.mode
cat ~/vfs/notes/todo.super.md        # with the blocks executed
```

### Generate a report from your data

````markdown
---
title: Weekly numbers
---

```run-node
use("json");
const data = json("data/sales.json") || [];
console.log("## Total: " + data.length + " rows");
```

```run:1h
git log --oneline -5
```
````

Read it in exec mode to get the finished report; read it in edit mode to keep working on it.

### Render it to HTML

```bash
echo exec > ~/vfs/notes/.mode
cat ~/vfs/notes/report.super.html > ~/Desktop/report.html
```

### Automate a recurring job

Create `backup.task.md` through the mount with `schedule: 30 2 * * *` and the body you want
run. Save it; check `systemctl --user list-timers 'super-task-*'`.

---

## 13. Troubleshooting

| Symptom | Cause / fix |
| :--- | :--- |
| `Error: Cannot find module 'better-sqlite3'` or a build failure on install | Native dependency did not compile. Install build tools (section 1) and reinstall: `npm rebuild -g @ippodake.labs/super-md` |
| `fuse.h: No such file or directory` | FUSE headers missing — `sudo apt install fuse3` (or `libfuse2-dev`) |
| `mount: ... permission denied` / `fusermount: ...` | FUSE not available for your user, or the mount point is not usable. Check `ls -ld <mount_point>` and that `fuse` is loaded (`lsmod \| grep fuse`) |
| Reading a `.super.md` gives `Input/output error` | The file is not in `.super_md/archives/`. Create it through the mount, or move it there (section 5) |
| `super-md` exits immediately with code 1 and no output | That mount point is already mounted. `super-md mounts list` then `super-md mounts close <path>` |
| Keys `1`/`2`/`x` do nothing | super-md is not attached to a real terminal (background job, pipe, IDE panel). Start it in a terminal, or use `--mode` / the `.mode` file |
| A block shows `[Error en RUN: ...]` | The command failed or exceeded the 10 second timeout. The rest of the file still works |
| `rmdir: ... Function not implemented` | Not supported through the mount. Remove the directory from the project folder |
| `ls -la` reports 1 MB for every file | Display quirk of the mount; content is correct |
| Scheduled task never fires | Needs Linux + systemd user session, and the file must be saved while mounted. Check `systemctl --user list-timers 'super-task-*'` and the super-md terminal for `[scheduler] error en ...` messages |
| Mount is stuck / process died | `super-md mounts close <path>`, then press Ctrl+C or kill the super-md process |

---

## 14. Command reference

```
super-md <project_dir> [--mode edit|exec]
super-md mounts list
super-md mounts close <path>
super-md mounts close-all
```

| Option / command | Description |
| :--- | :--- |
| `<project_dir>` | the folder to mount (required; resolved to an absolute path) |
| `--mode edit` | start in edit mode — reads return the raw source (default) |
| `--mode exec` | start in exec mode — reads return the executed output |
| `mounts list` | print the FUSE mounts present on the system |
| `mounts close <path>` | unmount one path (`fusermount -u`, falling back to `umount`) |
| `mounts close-all` | attempt to unmount **every** FUSE mount on the system |

**Virtual file `<mount>/.mode`**

| Operation | Effect |
| :--- | :--- |
| `cat .mode` | print the current mode |
| `echo edit > .mode` | switch to edit mode |
| `echo exec > .mode` | switch to exec mode |
| any other value | write fails |

**Block tags**

| Tag | Meaning |
| :--- | :--- |
| ```` ```run ```` | shell command, working directory = project folder |
| ```` ```run-node ```` | Node.js code, working directory = project folder |
| ```` ```script ```` | command, working directory = `<project>/.super_md/scripts` |
| `:<duration>` after the tag | cache the result (`30s`, `10m`, `1h`, `7d`) |

**Exit codes:** `0` on success · `1` on invalid usage (`--mode` value not `edit`/`exec`,
missing project directory, or mount already in use).

---

## License

ISC · Issues: https://github.com/robincajas12/super.md/issues
