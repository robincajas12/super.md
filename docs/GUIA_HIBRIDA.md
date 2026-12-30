# super.md — Hybrid Workflow Guide

super.md is designed for working on a **real project and its documentation/diagnostics at the
same time, in one single folder**. One mount shows both:

- **your project files** — code, data, images, plain Markdown. They are read and written
  exactly as they are on disk.
- **`.super.md` files** — documents with executable blocks. They live apart from the project
  (`<project>/.super_md/archives/`) and change shape depending on the mode you are in.

That combination is the "hybrid" workflow: edit, then execute, then read the result, without
ever leaving the folder.

---

## 1. One folder, two kinds of files

```bash
super-md ~/my-project
```

```
~/vfs/my-project/            ← the mount: what you open in your editor
├── src/                     ← real project files (normal)
├── data.json                ← real project file (normal)
├── README.md                ← normal Markdown, never executed
├── .mode                    ← virtual file that shows/switches the mode
└── diagnostico.super.md     ← executable document (stored in .super_md/archives/)
```

Routing rules:

| You create | It is stored in |
| :--- | :--- |
| `src/`, `data.json`, `README.md`, anything that is not `.super.md` | `<project>/` (your real project) |
| `diagnostico.super.md`, `informe.super.html.md`, any `*.super.*.md` | `<project>/.super_md/archives/` |
| `backup.task.md` | `<project>/` (scheduled task, section 4) |

Create `.super.md` files through the mount. If you drop one into the project folder by hand it
cannot be read through the mount (I/O error) — move it to `.super_md/archives/`.

Supported filesystem operations through the mount: **create, read, write, `mkdir`, `mv`,
`rm`**. **`rmdir` is not implemented** (`ENOSYS: Function not implemented`): remove empty
directories from the real project folder instead.

---

## 2. Modes

| Mode | What a `.super.md` read returns |
| :--- | :--- |
| **edit** | the source you wrote, code blocks intact — this is where you write |
| **exec** | the same document with every block replaced by its output — this is where you read |

Real files are unaffected by the mode: `data.json` is `data.json` either way.

### Controls (terminal running super.md)

| Key | Action |
| :--- | :--- |
| `1` or `e` | edit mode |
| `2` or `x` | exec mode |
| `Ctrl+C` | unmount and quit |

The keys need a real terminal. When super.md runs in the background or under a pipe, control it
through the virtual `.mode` file at the mount root:

```bash
cat ~/vfs/my-project/.mode
echo exec > ~/vfs/my-project/.mode
echo edit > ~/vfs/my-project/.mode
```

You can also choose at startup: `super-md ~/my-project --mode exec`.

> Exec mode changes what you read. It does not block writes: saving a `.super.md` file in exec
> mode still edits the source.

---

## 3. The hybrid loop

1. **Write in edit mode.** Create `estado.super.md` through the mount, type your Markdown and
   your blocks.
2. **Switch to exec mode** (`2`/`x`, or `echo exec > .../.mode`).
3. **Read the result.** `cat estado.super.md` now shows the document with the code executed.
4. **Go back to edit** (`1`/`e`) to change something. Repeat.

````markdown
# Estado del proyecto

```run-node
use("ls");
const files = ls("src");
console.log("## " + files.length + " archivos en src/");
files.slice(0, 5).forEach(f => console.log("- " + f));
```

```run:30m
git log --oneline -3
```
````

Block types: `run` (shell), `run-node` (Node.js), `script` (runs from
`<project>/.super_md/scripts`). Append `:<duration>` (`30s`, `10m`, `1h`, `7d`) to cache a
result. Each block times out after 10 seconds and failures show up inline as
`[Error en RUN: ...]` without breaking the rest of the document.

### Reading a document as HTML

Name it `informe.super.html.md`. In exec mode it is listed as `informe.super.html`, and reading
it gives a complete HTML page with the Markdown rendered:

```bash
echo exec > ~/vfs/my-project/.mode
cat ~/vfs/my-project/informe.super.html > ~/informe.html
```

---

## 4. Scheduled documents

Drop a `*.task.md` file through the mount while super.md is running and it is registered as a
systemd user timer (Linux + systemd):

````markdown
---
schedule: 0 9 * * *
executor: ai
command: kilo run --auto "$(cat {prompt})"
---
Escribe un resumen diario del proyecto.
````

Save the file to (re)register it, edit it to reschedule, delete it to stop the task. See the
[README](../README.md#10-scheduled-tasks) for all fields.

---

## 5. Keeping the mount healthy

```bash
super-md mounts list           # all FUSE mounts on the system
super-md mounts close <path>   # unmount one specific path
super-md mounts close-all      # unmount every FUSE mount — careful
```

- `list` and `close-all` are not scoped to super.md; they see every FUSE mount on the machine.
  Prefer `close <path>`.
- After unmounting externally, press Ctrl+C in the super-md terminal so the process exits.
- Mounting a path twice makes super.md exit with code 1 and without a message.

---

## 6. Notes and quirks

- `ls -la` reports **1 MB** for every file in the mount — a display quirk; content is correct.
- `.super_md`, `node_modules`, `.git` and `mnt` are hidden at the root of the mount.
- Standard `.md` files are never executed.
- Cache results live in `<project>/.super_md/cache.db`; delete the file to clear them.
- `.super_md/config.json` stores the mount point — that is the only setting super.md reads.
