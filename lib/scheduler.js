const fs = require('fs')
const path = require('path')
const os = require('os')
const { execSync } = require('child_process')
const cache = require('./cache')

const TASK_SUFFIX = '.task.md'
const USER_UNITS_DIR = path.join(os.homedir(), '.config', 'systemd', 'user')
const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

let SCRIPTS_DIR = ''

function init(projectRoot) {
  SCRIPTS_DIR = path.join(projectRoot, '.super_md', 'scheduler', 'scripts')
  fs.mkdirSync(USER_UNITS_DIR, { recursive: true })
  fs.mkdirSync(SCRIPTS_DIR, { recursive: true })
  const db = cache.getInstance().db
  db.exec(`
    CREATE TABLE IF NOT EXISTS scheduler_tasks (
      id TEXT PRIMARY KEY,
      unit_name TEXT NOT NULL,
      schedule TEXT NOT NULL,
      executor TEXT NOT NULL,
      command TEXT,
      expires INTEGER,
      file_mtime INTEGER,
      updated_at INTEGER
    )
  `)
  const cols = db.prepare('PRAGMA table_info(scheduler_tasks)').all().map(c => c.name)
  if (cols.length && !cols.includes('expires')) {
    db.exec('ALTER TABLE scheduler_tasks ADD COLUMN expires INTEGER')
  }
  reconcileDb()
}

function reconcileDb() {
  const db = cache.getInstance().db
  const rows = db.prepare('SELECT id FROM scheduler_tasks').all()
  for (const row of rows) {
    if (!fs.existsSync(row.id)) {
      db.prepare('DELETE FROM scheduler_tasks WHERE id = ?').run(row.id)
    }
  }
}

function isTaskFile(filePath) {
  return filePath.endsWith(TASK_SUFFIX)
}

function parseFrontmatter(content) {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/)
  if (!match) return { yaml: {}, body: content }
  const yaml = {}
  match[1].split('\n').forEach(line => {
    const idx = line.indexOf(':')
    if (idx === -1) return
    const key = line.slice(0, idx).trim()
    let value = line.slice(idx + 1).trim()
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1)
    yaml[key] = value
  })
  return { yaml, body: content.slice(match[0].length).trim() }
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function cronFieldToSystemd(field, type) {
  if (field === '*') return '*'
  return field.split(',').map(seg => {
    const starStep = seg.match(/^\*\/(\d+)$/)
    if (starStep) return type === 'min' ? `0/${starStep[1]}` : `1/${starStep[1]}`
    const numStep = seg.match(/^(\d+)\/(\d+)$/)
    if (numStep) return `${numStep[1]}/${numStep[2]}`
    return seg
  }).join(',')
}

function cronToOnCalendar(expr) {
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) return null
  const [min, hour, dom, mon, dow] = parts

  const monSys = cronFieldToSystemd(mon, 'mon')
  const domSys = cronFieldToSystemd(dom, 'dom')
  const minSys = cronFieldToSystemd(min, 'min')
  const hourSys = cronFieldToSystemd(hour, 'hour')

  let out = ''
  if (dow !== '*') {
    out += dow.split(',').map(d => {
      const starStep = d.match(/^\*\/(\d+)$/)
      if (starStep) return `Mon/${starStep[1]}`
      const range = d.match(/^(\d+)-(\d+)$/)
      if (range) return `${DOW_NAMES[Number(range[1]) % 7]}..${DOW_NAMES[Number(range[2]) % 7]}`
      const n = Number(d)
      return isNaN(n) ? d : DOW_NAMES[n % 7]
    }).join(',') + ' '
  }

  if (mon === '*' && dom === '*') out += '*-*-*'
  else if (mon === '*' && dom !== '*') out += `*-*-${pad2(domSys)}`
  else if (mon !== '*' && dom === '*') out += `*-${pad2(monSys)}-*`
  else out += `*-${pad2(monSys)}-${pad2(domSys)}`

  const timePart = hour === '*'
    ? (min === '*' ? '*:*' : `*:${pad2(minSys)}`)
    : `${pad2(hourSys)}:${minSys === '*' ? '*' : pad2(minSys)}`

  return out + ' ' + timePart + ':00'
}

function resolveSchedule(raw) {
  const trimmed = (raw || '').trim()
  if (!trimmed) return null
  const cron = cronToOnCalendar(trimmed)
  return cron || trimmed
}

const DURATION_RE = /^(\d+)\s*([smhd])$/

function parseExpires(raw, now = Date.now()) {
  const trimmed = (raw || '').trim()
  if (!trimmed) return null
  const m = trimmed.match(DURATION_RE)
  if (m) {
    const mult = { s: 1000, m: 60e3, h: 3600e3, d: 86400e3 }[m[2]]
    return now + Number(m[1]) * mult
  }
  const parsed = Date.parse(trimmed)
  return isNaN(parsed) ? null : parsed
}

function unitNameFromFile(filePath) {
  return 'super-task-' + path.basename(filePath, TASK_SUFFIX).replace(/[^a-zA-Z0-9._-]/g, '-').replace(/-+/g, '-')
}

function systemctl(args) {
  const env = { ...process.env }
  if (!env.XDG_RUNTIME_DIR) env.XDG_RUNTIME_DIR = `/run/user/${process.getuid()}`
  execSync(`systemctl --user ${args}`, { env, stdio: ['ignore', 'ignore', 'inherit'] })
}

function expiryGuard(expiresMs, unitName, taskPath) {
  if (!expiresMs) return ''
  const seconds = Math.floor(expiresMs / 1000)
  return `if [ "$(date +%s)" -ge ${seconds} ]; then
  systemctl --user stop ${unitName}.timer >/dev/null 2>&1 || true
  systemctl --user disable ${unitName}.timer >/dev/null 2>&1 || true
  rm -f ${USER_UNITS_DIR}/${unitName}.service ${USER_UNITS_DIR}/${unitName}.timer
  systemctl --user daemon-reload
  rm -f "${taskPath}"
  exit 0
fi
`
}

function buildScript(yaml, body, unitName, expiresMs, taskPath) {
  const guard = expiryGuard(expiresMs, unitName, taskPath)
  if (yaml.executor === 'ai') {
    const command = (yaml.command || '').trim() || 'cat'
    const withPromptFile = command.includes('{prompt}')
    const commandLine = withPromptFile ? command.replace(/\{prompt\}/g, `${SCRIPTS_DIR}/${unitName}.prompt.txt`) : `${command} < ${SCRIPTS_DIR}/${unitName}.prompt.txt`
    return `#!/bin/bash\nset -e\n${guard}${commandLine}\n`
  }
  return `#!/bin/bash\nset -e\n${guard}${body}\n`
}

function writeUnits(unitName, onCalendar) {
  const service = `[Unit]
Description=Super.md task: ${unitName}

[Service]
Type=oneshot
ExecStart=/bin/bash ${SCRIPTS_DIR}/${unitName}.sh

[Install]
WantedBy=default.target
`

  const timer = `[Unit]
Description=Super.md scheduler: ${unitName}

[Timer]
OnCalendar=${onCalendar}
Persistent=true
Unit=${unitName}.service

[Install]
WantedBy=timers.target
`
  fs.writeFileSync(path.join(USER_UNITS_DIR, `${unitName}.service`), service)
  fs.writeFileSync(path.join(USER_UNITS_DIR, `${unitName}.timer`), timer)
}

function removeUnits(unitName) {
  const timer = path.join(USER_UNITS_DIR, `${unitName}.timer`)
  const service = path.join(USER_UNITS_DIR, `${unitName}.service`)
  if (fs.existsSync(timer)) fs.unlinkSync(timer)
  if (fs.existsSync(service)) fs.unlinkSync(service)
  const script = path.join(SCRIPTS_DIR, `${unitName}.sh`)
  if (fs.existsSync(script)) fs.unlinkSync(script)
  const prompt = path.join(SCRIPTS_DIR, `${unitName}.prompt.txt`)
  if (fs.existsSync(prompt)) fs.unlinkSync(prompt)
}

function upsertDb(row) {
  cache.getInstance().db.prepare(`
    INSERT OR REPLACE INTO scheduler_tasks (id, unit_name, schedule, executor, command, expires, file_mtime, updated_at)
    VALUES (@id, @unit_name, @schedule, @executor, @command, @expires, @file_mtime, @updated_at)
  `).run(row)
}

function getDb(id) {
  return cache.getInstance().db.prepare('SELECT * FROM scheduler_tasks WHERE id = ?').get(id)
}

function removeDb(id) {
  cache.getInstance().db.prepare('DELETE FROM scheduler_tasks WHERE id = ?').run(id)
}

function handleTask(realPath) {
  try {
    const content = fs.readFileSync(realPath, 'utf8')
    const { yaml, body } = parseFrontmatter(content)
    const schedule = yaml.schedule

    const stat = fs.statSync(realPath)
    const existing = getDb(realPath)
    if (!schedule) {
      if (existing) removeTask(realPath)
      return
    }

    if (existing && existing.file_mtime === stat.mtimeMs) return

    const onCalendar = resolveSchedule(schedule)
    if (!onCalendar) return

    const unitName = unitNameFromFile(realPath)
    const executor = yaml.executor === 'ai' ? 'ai' : 'shell'
    const command = yaml.command || ''
    const expiresMs = parseExpires(yaml.expires)

    if (executor === 'ai') {
      const header = `[Scheduled task] You were launched by the super.md scheduler, not manually.
Task: ${unitName}
Schedule: ${schedule}
Task file: ${realPath}

`
      fs.writeFileSync(path.join(SCRIPTS_DIR, `${unitName}.prompt.txt`), header + body)
    }
    fs.writeFileSync(path.join(SCRIPTS_DIR, `${unitName}.sh`), buildScript(yaml, body, unitName, expiresMs, realPath))
    writeUnits(unitName, onCalendar)
    systemctl('daemon-reload')
    systemctl(`enable --now ${unitName}.timer`)

    upsertDb({
      id: realPath,
      unit_name: unitName,
      schedule,
      executor,
      command,
      expires: expiresMs,
      file_mtime: stat.mtimeMs,
      updated_at: Date.now()
    })
  } catch (e) {
    console.error(`[scheduler] error en ${realPath}:`, e.message)
  }
}

function removeTask(realPath) {
  try {
    const row = getDb(realPath)
    if (row) {
      systemctl(`disable --now ${row.unit_name}.timer 2>/dev/null || true`)
      removeUnits(row.unit_name)
      systemctl('daemon-reload')
      removeDb(realPath)
    }
  } catch (e) {
    console.error(`[scheduler] error al remover ${realPath}:`, e.message)
  }
}

function listScheduled() {
  const rows = cache.getInstance().db.prepare('SELECT * FROM scheduler_tasks').all()
  return rows.map(r => ({ task: r.id, unit: r.unit_name, schedule: r.schedule, executor: r.executor }))
}

module.exports = {
  init,
  isTaskFile,
  handleTask,
  removeTask,
  listScheduled,
  TASK_SUFFIX
}
