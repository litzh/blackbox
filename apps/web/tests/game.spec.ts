import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { parseReplay } from 'blackbox/replay'

const click = async (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click()
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

test('手动试验、交卷和导入导出，导入损坏文件不影响当前题', async ({ page }, info) => {
  await page.goto('./')
  await expect(page.getByRole('heading', { name: '奇妙机器' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('machine.png'), fullPage: true })
  await page.getByLabel('查询输入').fill('1000')
  await click(page, '运行黑盒')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('查询输入').fill('5')
  await page.getByLabel('查询输入').press('Enter')
  await expect(page.getByLabel('查询输出')).toContainText('17')
  await click(page, '领取试卷')
  await click(page, '确认领卷')
  await expect(page.getByLabel('查询输入')).toHaveCount(0)
  for (const [i, value] of [2, 23, 77, 245].entries())
    await page.getByLabel('第 ' + (i + 1) + ' 个答案').fill(String(value))
  await click(page, '提交答案')
  await expect(page.getByText('答案正确 4 / 4')).toBeVisible()
  const download = page.waitForEvent('download')
  await click(page, '导出本局')
  const buffer = readFileSync(await (await download).path())
  const data = await parseReplay(JSON.parse(buffer.toString()))
  expect(data.kind).toBe('blackbox-manual')
  expect(data).not.toHaveProperty('hidden')
  await click(page, '下一题')
  await click(page, '回放')
  const upload = page.getByLabel('选择回放文件')
  await upload.setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  })
  await expect(page.getByRole('alert')).toBeVisible()
  await upload.setInputFiles({ name: 'round.json', mimeType: 'application/json', buffer })
  await expect(page.getByLabel('回放进度')).toHaveAttribute('max', '3')
  await click(page, '最后一步')
  await expect(page.getByText('答案正确 4 / 4')).toBeVisible()
  await click(page, '返回解谜台')
  await expect(page.getByRole('heading', { name: '神秘读数' })).toBeVisible()
})

test('窄屏全部题型，格子点击、切题恢复、AI 演示与程序复测', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('./')
  await expect(page.getByRole('heading', { name: '奇妙机器' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('narrow.png'), fullPage: true })
  for (const id of ['01', '02', '03', '04', '05', '06']) {
    await page.getByLabel('切换谜题').selectOption(id)
    if (id === '03') await page.getByLabel('查询输入 第1行第1列').click()
    await click(page, '运行黑盒')
    if (id === '03') await expect(page.getByLabel('查询输出')).toContainText('2')
    if (id === '06') await page.screenshot({ path: info.outputPath('tiles.png'), fullPage: true })
    await fits(page)
    await click(page, '领取试卷')
    await click(page, '确认领卷')
    await expect(page.locator('.bx-answer')).toHaveCount(4)
    await fits(page)
  }
  await page.getByLabel('切换谜题').selectOption('01')
  await expect(page.locator('.bx-answer')).toHaveCount(4)
  await click(page, 'AI 演示')
  await click(page, '最后一步')
  await expect(page.getByText('答案正确 4 / 4')).toBeVisible()
  await expect(page.getByText('程序复测 64 / 64')).toBeVisible()
  await fits(page)
  await click(page, '返回解谜台')
  await click(page, '重开')
  await click(page, '重新开始')
  await expect(page.getByLabel('查询输入')).toBeVisible()
})

test('工坊验证示例、复现规律、自制题试玩与草稿保留', async ({ page }) => {
  await page.goto('./')
  await click(page, '出题工坊')
  const field = page.getByLabel('题目草稿')
  const raw = JSON.parse(await field.inputValue())
  raw.title = '手工输入的挑战'
  await field.fill(JSON.stringify(raw))
  await click(page, '验证题目')
  await expect(page.getByText(/已通过验证/)).toBeVisible()
  await page.getByLabel('自测解法').fill(raw.solve)
  await click(page, '对比解法')
  await expect(page.getByText(/全部一致/)).toBeVisible()
  await click(page, '试玩此题')
  await expect(page.getByRole('heading', { name: raw.title })).toBeVisible()
  await page.getByLabel('查询输入').fill('[4,2,1]')
  await click(page, '运行黑盒')
  await expect(page.getByLabel('查询输出')).toContainText('[2, 2, 2]')
  await click(page, '出题工坊')
  await expect(field).toHaveValue(JSON.stringify(raw))
})
