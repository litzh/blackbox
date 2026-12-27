// Install only the three release archives into a fresh consumer. No workspace
// links, npm cache, lifecycle scripts, React or TypeScript source loader.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'blackbox-install-')))
const cwd = join(root, 'client')
const env = { ...process.env, NODE_OPTIONS: '', NODE_PATH: '' }
const npm = (dir, args) => {
  const cli = env.npm_execpath
  return execFileSync(
    cli ? process.execPath : 'npm',
    [
      ...(cli ? [cli] : []),
      ...args,
      '--cache',
      join(root, 'cache'),
      '--offline',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
    ],
    { cwd: dir, env, encoding: 'utf8', timeout: 60000 },
  )
}

try {
  mkdirSync(cwd)
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module' }))
  const archives = ['zod', 'quickjs-wasi', 'blackbox'].map((name) => {
    const dir = dirname(fileURLToPath(import.meta.resolve(name + '/package.json')))
    const result = JSON.parse(npm(dir, ['pack', '--pack-destination', root, '--json']))
    const pkg = Array.isArray(result) ? result[0] : result[name]
    assert.equal(pkg.name, name)
    return join(root, pkg.filename)
  })
  npm(cwd, ['install', '--no-save', ...archives])
  const game = join(cwd, 'node_modules', 'blackbox')
  assert.equal(realpathSync(game), game)
  assert.ok(!existsSync(join(game, 'src')))
  assert.ok(!existsSync(join(cwd, 'node_modules', 'react')))
  const pkg = JSON.parse(readFileSync(join(game, 'package.json'), 'utf8'))
  for (const value of Object.values(pkg.exports)) {
    for (const entry of typeof value === 'string' ? [value] : Object.values(value))
      assert.ok(existsSync(join(game, entry)), entry)
  }
  writeFileSync(
    join(cwd, 'example.mts'),
    `
    import { advance, fresh, type Puzzle } from 'blackbox'
    import { puzzles } from 'blackbox/examples'
    import { runBatch } from 'blackbox/runner'
    import { checkCode } from 'blackbox/sandbox/node'
    const p: Puzzle = puzzles[0]
    advance(p, fresh(), { name: "query", input: p.initial })
    await runBatch({ puzzles, checkCode })
  `,
  )
  writeFileSync(
    join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        module: 'NodeNext',
        target: 'ES2023',
        lib: ['ES2024', 'DOM'],
        strict: true,
        noEmit: true,
        types: [],
      },
      files: ['example.mts'],
    }),
  )
  const tsc = fileURLToPath(import.meta.resolve('typescript/bin/tsc'))
  execFileSync(process.execPath, [tsc, '-p', cwd], { cwd, env, stdio: 'inherit', timeout: 60000 })
  const bin = join(game, pkg.bin.blackbox)
  if (process.platform !== 'win32')
    assert.equal(realpathSync(join(cwd, 'node_modules/.bin/blackbox')), bin)
  const run = (...args) =>
    execFileSync(
      process.execPath,
      ['--no-experimental-strip-types', '--no-global-search-paths', ...args],
      { cwd, env, encoding: 'utf8', timeout: 30000 },
    )
  run(bin, 'batch', '--workers', '2', '--out', 'batch.json')
  run(
    '--input-type=module',
    '--eval',
    `
    import assert from 'node:assert/strict'
    import { readFileSync } from 'node:fs'
    import { parseReplay } from 'blackbox/replay'
    import { puzzles } from 'blackbox/examples'
    const batch = await parseReplay(JSON.parse(readFileSync('batch.json','utf8')))
    assert.deepEqual(batch.trials.map(t=>t.id),puzzles.map(p=>p.id))
    for(const trial of batch.trials) {
      assert.equal(trial.grading.passed,4)
      assert.equal(trial.code.passed,64)
    }
  `,
  )
  console.log('独立安装通过。已验证类型、全部公开入口文件、CLI、批量模拟、QuickJS 和回放。')
} finally {
  rmSync(root, { force: true, recursive: true })
}
