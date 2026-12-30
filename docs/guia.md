# super.md — User Guide

super.md mounts a folder on your machine and gives `.super.md` files two lives: edit them as
plain Markdown, read them as live documents whose code blocks run on the spot.

This is the short version. The full reference is in [README.md](../README.md).

---

## Install

```bash
npm install -g @ippodake.labs/super-md
```

Needs Node.js >= 20, FUSE, and a compiler toolchain for the native dependencies
(`build-essential python3 fuse3` on Debian/Ubuntu). Linux and macOS only.

---

## Start

```bash
super-md ~/my-project
```

First time in a project, it asks where to mount (answer in Spanish) and remembers it in
`<project>/.super_md/config.json`:

```
Escribe la ruta donde quieres montar el VFS: /tmp/vfs
VFS ONLINE: /tmp/vfs
```

**`VFS ONLINE` means go.** Use `/tmp/vfs` like any folder: open it in your editor, `cd` into
it, `cat` files. Ctrl+C in the super.md terminal unmounts and exits.

```bash
super-md ~/my-project --mode exec   # start directly in exec mode
npx @ippodake.labs/super-md ~/my-project   # run without installing
```

---

## Files

| You create | It lands in |
| :--- | :--- |
| a normal file or folder | your project folder |
| a `something.super.md` file | `<project>/.super_md/archives/` |
| a `*.task.md` file | your project folder |

Always create `.super.md` files **through the mount**. A `.super.md` file placed in the project
folder by hand cannot be read through the mount (I/O error) — move it into
`.super_md/archives/`.

Plain `.md` and every other file type behave exactly as they normally would. Subfolders work.
`mkdir`, `mv` and `rm` work; `rmdir` does not (`ENOSYS`) — delete directories from the project
folder. `ls -la` always reports 1 MB per file; the content is right.

---

## Modes

The mode decides what a **read** of a `.super.md` file returns.

| Mode | `cat file.super.md` gives you |
| :--- | :--- |
| `edit` (default) | the raw source, code blocks included |
| `exec` | the source with each block replaced by its output |

Switch from the super.md terminal: **`1`** or **`e`** = edit, **`2`** or **`x`** = exec,
**Ctrl+C** = quit. Those keys need a real terminal.

From anywhere else, use the virtual `.mode` file at the mount root:

```bash
cat /tmp/vfs/.mode           # current mode
echo exec > /tmp/vfs/.mode   # switch
echo edit > /tmp/vfs/.mode
```

Only `edit` and `exec` are accepted. Exec mode changes what reads return; it is not a write lock.

---

## Code blocks

Blocks run only when the file is read in exec mode.

````markdown
```run
echo "**hello** from $(pwd)"
```

```run-node
use("ls");
console.log(ls(".").join(", "));
```

```script
./build.sh
```
````

- `run` — shell command, working directory = project folder
- `run-node` — Node.js code, working directory = project folder (`fs` and `path` are available,
  `await` works, helpers load with `use("read" | "ls" | "exists" | "json" | "print")`)
- `script` — command run from `<project>/.super_md/scripts`

Each block has a 10 second timeout. Failures appear in place of the block
(`[Error en RUN: ...]`) and the rest of the file still processes.

### Cache a block

````markdown
```run:10m
curl -s https://api.example.com/stats
```
````

Units: `s`, `m`, `h`, `d`. While fresh, the terminal logs `[CACHE HIT]` and nothing runs.
Results live in `<project>/.super_md/cache.db` — delete it to clear them.

---

## Render to HTML

Name the file `report.super.html.md`. In exec mode it is listed as `report.super.html` and
reading it returns a full HTML page with the Markdown rendered:

```bash
echo exec > /tmp/vfs/.mode
cat /tmp/vfs/report.super.html > ~/report.html
```

---

## Scheduled tasks

A `.task.md` file saved through the mount while super.md runs becomes a systemd user timer
(Linux + systemd only).

````markdown
---
schedule: 0 9 * * *
expires: 7d
---
echo "hello from the scheduler"
````

| Key | Required | Description |
| :--- | :--- | :--- |
| `schedule` | yes | cron expression `min hour dom mon dow` |
| `executor` | no | `shell` (default) or `ai` |
| `command` | with `ai` | program that receives the body as a prompt |
| `expires` | no | `30s`, `5m`, `2h`, `7d` or a date; on expiry the task stops and the file is deleted |

With `executor: ai`, `{prompt}` in `command` is replaced by a file containing the body
(`kilo run --auto "$(cat {prompt})"`); without `{prompt}` the body is piped to stdin.

Edit the file to reschedule, delete it to stop the task. Check with
`systemctl --user list-timers 'super-task-*'`.

---

## Managing mounts

```bash
super-md mounts list           # every FUSE mount on the system
super-md mounts close <path>   # unmount one path
super-md mounts close-all      # unmount ALL FUSE mounts — use with care
```

These commands see all FUSE mounts, not only super.md's. After unmounting, press Ctrl+C in the
super-md terminal so the process does not linger. Mounting an already-mounted path makes
super-md exit with code 1 and no message.

---

## Troubleshooting quick list

| Symptom | Fix |
| :--- | :--- |
| install fails on `better-sqlite3` / `fuse-native` | install build tools, then `npm rebuild -g @ippodake.labs/super-md` |
| I/O error reading a `.super.md` | it is not in `.super_md/archives/` — create it through the mount |
| exits immediately, code 1 | mount point already in use → `super-md mounts close <path>` |
| `1`/`2`/`x` keys do nothing | no real terminal → use `--mode` or `.mode` |
| `[Error en RUN: ...]` | command failed or exceeded 10 s |
| `rmdir` → `Function not implemented` | not supported; delete the folder from the project |
| task never fires | needs Linux systemd + save while mounted; check `systemctl --user list-timers 'super-task-*'` |
