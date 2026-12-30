// The file list of a rollback result: a long reason belongs under the file name, not beside it.

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from './lib.mjs'

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 15000 })
}

function makeRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'regatta-e2e-layout-'))
  git(['init', '-b', 'main'], repo)
  mkdirSync(join(repo, 'docs'), { recursive: true })
  writeFileSync(join(repo, 'notes.txt'), 'one')
  writeFileSync(join(repo, 'docs', 'readme-long-name.txt'), 'one')
  git(['add', '.'], repo)
  git(
    ['-c', 'user.name=Regatta Test', '-c', 'user.email=test@regatta.local', '-c', 'commit.gpgsign=false', 'commit', '-m', 'first commit'],
    repo
  )
  return repo
}

async function setWidth(t, width) {
  await t.app.evaluate(({ BrowserWindow }, w) => {
    const target = BrowserWindow.getAllWindows()[0]
    target?.setMinimumSize(1, 1)
    target?.setContentSize(w, 800)
  }, width)
  await t.win.waitForFunction((w) => window.innerWidth === w, width, { timeout: 8000 })
  await t.win.waitForTimeout(250)
}

async function setTheme(t, theme, bg) {
  await t.win.evaluate((next) => window.regatta.invoke('prefs:set', { theme: next }), theme)
  await t.win.waitForFunction(
    (want) => getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() === want,
    bg,
    { timeout: 8000 }
  )
  await t.win.waitForTimeout(250)
}

export default async function rollbackLayout() {
  const repo = makeRepo()
  const t = await launch('rollback-layout', { cwd: repo })
  const { win } = t

  await t.step('a step changes a file whose name is then written with other capitals', async () => {
    await t.startAgent('Test Agent')
    await win.waitForTimeout(800)
    await t.typeInto(0, 'change the files')
    await t.waitForState(0, 'working', 6000)
    await win.waitForTimeout(1200)
    writeFileSync(join(repo, 'notes.txt'), 'two')
    writeFileSync(join(repo, 'docs', 'readme-long-name.txt'), 'two')
    await t.waitForState(0, 'idle', 12000)

    const lower = join(repo, 'docs', 'readme-long-name.txt')
    const aside = join(repo, 'docs', 'readme-long-name.txt.aside')
    renameSync(lower, aside)
    renameSync(aside, join(repo, 'docs', 'README-long-name.txt'))
  })

  await t.step('roll back leaves it with a long reason', async () => {
    await win.locator('[data-testid=pane] button[aria-label="Pane actions"]').first().click()
    await win.locator('[data-testid=pane] button', { hasText: 'Checkpoints' }).first().click()
    await win.waitForSelector('[data-testid=checkpoint-step]', { timeout: 8000 })
    await win.locator('[data-testid=checkpoint-rollback]').first().click()
    await win.waitForSelector('[data-testid=checkpoint-confirm]:enabled', { timeout: 8000 })
    await win.locator('[data-testid=checkpoint-confirm]').first().click()
    await win.waitForSelector('[data-testid=checkpoint-result]', { timeout: 8000 })
    const name = win.locator('[data-testid=checkpoint-result] [data-testid=checkpoint-file-name][title="docs/readme-long-name.txt"]')
    await name.waitFor({ timeout: 8000 })
    const action = win.locator('[data-testid=checkpoint-result] [data-testid=checkpoint-file-action]', { hasText: 'the name on disk' })
    const text = await action.textContent()
    t.check(
      'the long reason is there',
      text === 'kept: not touched: the name on disk has different capitals',
      String(text)
    )

    const geometry = await name.evaluate((el) => {
      const rowEl = el.parentElement?.parentElement
      const actionEl = rowEl?.querySelector('[data-testid=checkpoint-file-action]')
      const nameBox = el.getBoundingClientRect()
      const actionBox = actionEl?.getBoundingClientRect()
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      context.font = getComputedStyle(el).font
      return {
        title: el.getAttribute('title'),
        width: nameBox.width,
        bottom: nameBox.bottom,
        actionTop: actionBox?.top ?? 0,
        actionRight: actionBox?.right ?? 0,
        rowRight: rowEl?.getBoundingClientRect().right ?? 0,
        characters: context.measureText('0').width === 0 ? 0 : nameBox.width / context.measureText('0').width
      }
    })
    t.check('the file name keeps room for about twelve characters', geometry.characters >= 11.5, `${geometry.characters.toFixed(1)} characters`)
    t.check('the reason is under the file name', geometry.actionTop >= geometry.bottom - 1, `top ${geometry.actionTop}, bottom ${geometry.bottom}`)
    t.check('the reason does not run out of the row', geometry.actionRight <= geometry.rowRight + 1, `right ${geometry.actionRight}, row ${geometry.rowRight}`)
    t.check('hover has the whole path', geometry.title === 'docs/readme-long-name.txt', String(geometry.title))
  })

  await t.step('pictures at both widths, light and dark', async () => {
    for (const [width, theme, bg, label] of [
      [900, 'paper', '#f8f4ec', '01-900-light'],
      [900, 'harbor', '#0b0e13', '02-900-dark'],
      [1400, 'paper', '#f8f4ec', '03-1400-light'],
      [1400, 'harbor', '#0b0e13', '04-1400-dark']
    ]) {
      await setWidth(t, width)
      await setTheme(t, theme, bg)
      await t.shot(label)
    }
  })

  return t.close()
}
