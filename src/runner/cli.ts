#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { puzzles } from '../examples.ts'
import { openForgePuzzle } from '../forge/play.ts'
import { checkCode } from '../sandbox/node.ts'
import { defaultTimeout, recordBatch, runBatch } from './index.ts'

const usage = `BlackBox · 黑盒解谜
  blackbox play  [--puzzle 01 | --draft puzzle.json] [--agent infer|./agent.mjs] [--out replay.json]
  blackbox batch [--puzzle 01 --puzzle 02] [--workers 2] [--timeout 60] [--out records.json]
  blackbox list

batch 默认挑战全部示例题，或重复 --draft 指定多份工坊草稿。
两个命令均可指定 --agent 和单题秒数 --timeout。
回放 JSON 输出到标准输出或新文件。策略模块在本机运行，只能加载可信代码。`

async function main([command, ...args]: string[]) {
  if (!command || command === '--help') return console.log(usage)
  if (command === 'list') {
    for (const p of puzzles) console.log(p.id, p.title, p.kind, p.limit + ' 次查询')
    return
  }
  if (command !== 'play' && command !== 'batch') throw Error(usage)
  const { values } = parseArgs({
    args,
    options: {
      agent: { type: 'string', default: 'infer' },
      draft: { type: 'string', multiple: true },
      puzzle: { type: 'string', multiple: true },
      timeout: { type: 'string' },
      workers: { type: 'string' },
      out: { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) return console.log(usage)
  if (values.puzzle && values.draft) throw Error('请分开选择示例题和工坊草稿')
  if (
    command === 'play' &&
    ((values.puzzle?.length ?? values.draft?.length ?? 0) > 1 || values.workers !== undefined)
  )
    throw Error(usage)
  const ids = values.draft
    ? []
    : (values.puzzle ?? (command === 'play' ? [puzzles[0].id] : puzzles.map((p) => p.id)))
  if (new Set(ids).size !== ids.length) throw Error('请选择不重复的题号')
  const selected = ids.map((id) => {
    const puzzle = puzzles.find((p) => p.id === id)
    if (!puzzle) throw Error('未知题号 ' + id + '，用 blackbox list 查看可选题目')
    return puzzle
  })
  const dispose: (() => void)[] = []
  try {
    if (values.draft) {
      if (values.draft.length > 12) throw Error('每批最多同时验证 12 份草稿')
      const wasm = readFileSync(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm')))
      for (const [index, file] of values.draft.entries()) {
        const raw = JSON.parse(readFileSync(file, 'utf8'))
        const game = await openForgePuzzle(raw, wasm, { id: String(99 + index) })
        dispose.push(game.dispose)
        selected.push(game.puzzle)
      }
    }
    const name = values.agent
    const agent =
      name === 'infer' ? name : (await import(pathToFileURL(resolve(name)).href)).default
    if (name !== 'infer' && typeof agent !== 'function') throw Error('策略模块应默认导出策略工厂')
    const timeout = Number(values.timeout ?? defaultTimeout)
    const trials = await runBatch({
      puzzles: selected,
      agent,
      workers: Number(values.workers ?? 2),
      timeout,
      checkCode,
      onProgress(done, total, trial) {
        const error = trial.error ?? trial.code?.error
        if (error) process.exitCode = 1
        console.error(
          '[' + done + '/' + total + ']',
          trial.id,
          trial.log.length + ' 次查询',
          error ?? '预测 ' + trial.grading?.passed + '/4，程序 ' + trial.code?.passed + '/64',
        )
      },
    })
    const file = await recordBatch(selected, trials, { model: basename(name), timeout })
    const body = JSON.stringify(file)
    if (values.out === undefined) console.log(body)
    else writeFileSync(values.out, body + '\n', { flag: 'wx', mode: 0o600 })
  } finally {
    for (const close of dispose) close()
  }
}

main(process.argv.slice(2)).catch((error: Error) => {
  console.error(error.message)
  process.exitCode = 1
})
