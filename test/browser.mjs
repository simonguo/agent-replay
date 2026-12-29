import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { once } from 'node:events';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { codexHistory } from './fixtures/codex-history.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
});
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-browser-'));
process.env.AGENT_REPLAY_HOME = path.join(scratch, 'app');
const { serve } = await import('../lib/server.mjs');
const server = serve(0);
await once(server, 'listening');
const local = 'http://127.0.0.1:' + server.address().port + '/';
const errors = [];
try {
  for (const [locale, width] of [
    ['en-US', 1366],
    ['es-MX', 1024],
    ['ja-JP', 375],
    ['zh-CN', 320],
  ]) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 900 },
      colorScheme: 'light',
    });
    page.setDefaultTimeout(7000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(process.env.DEMO_URL || local);
    const click = (selector) => page.locator(selector).first().click();
    const text = (selector) => page.locator(selector).innerText();
    await page.waitForSelector('.line.plus');
    assert.equal(await page.locator('html').getAttribute('lang'), locale.split('-')[0]);
    assert.equal(await text('#elapsed'), '09:42');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await click('#theme');
    assert.equal(await page.locator('html').getAttribute('class'), 'night');
    await click('#filter');
    await click('[data-filter=error]');
    assert.equal(await text('#count'), '2');
    await page.keyboard.press('ArrowRight');
    assert.equal(await text('#elapsed'), '07:35');
    assert.equal(await text('#count'), '2');
    await click('#content [data-go="11"]');
    assert.equal(await text('#count'), '25');
    await click('[data-view=code]');
    await page.waitForSelector('.code');
    assert.match(await text('#content'), /calculateTotal/);
    await click('#expand');
    await page.keyboard.press('Escape');
    await click('#search');
    await page.fill('#query', 'rounding.test.ts');
    assert.ok(Number(await text('#count')) < 25);
    await click('#search');
    await click('[data-stat=errors]');
    await click('dialog [data-go="9"]');
    await click('#language');
    await click('[data-lang=ja]');
    await page.waitForSelector('html[lang=ja] .event.active');
    assert.equal(await text('#elapsed'), '07:35');
    await page.goto((process.env.DEMO_URL || local) + '#demo/12');
    await page.waitForSelector('.line.plus');
    await click('#restore');
    if (process.env.DEMO_URL) {
      const download = page.waitForEvent('download');
      await click('dialog a[download]');
      assert.equal((await download).suggestedFilename(), 'step-12.zip');
    } else {
      await click('#confirm');
      await page.waitForSelector('dialog [data-copy]');
      const dir = await page.locator('dialog [data-copy]').getAttribute('data-copy');
      assert.match(fs.readFileSync(path.join(dir, 'src/lib/checkout.ts'), 'utf8'), /taxableAmount/);
    }
    await click('#close');
    await page.selectOption('#speed', '60');
    await click('#play');
    await page.waitForFunction(() => document.querySelector('#elapsed').textContent !== '09:42');
    await click('#play');
    console.log(locale, width, 'OK');
    await page.close();
  }
  const project = path.join(scratch, 'repo');
  fs.mkdirSync(project);
  execFileSync('git', ['init', '-q'], { cwd: project });
  const cli = fileURLToPath(new URL('../bin/agent-replay.mjs', import.meta.url));
  const child = spawn(
    process.execPath,
    [
      cli,
      'record',
      '--',
      process.execPath,
      '-e',
      "require('fs').writeFileSync('file.js','const name = 1');setTimeout(()=>console.log('live finished'),2600)",
    ],
    { cwd: project },
  );
  await once(child.stderr, 'data');
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(local);
  await page.waitForSelector('#badge:visible', { timeout: 3000 });
  await page.waitForSelector('#badge', { state: 'hidden', timeout: 10000 });
  assert.match(await page.locator('#content').innerText(), /live finished/);
  assert.equal(await page.locator('#count').innerText(), '3');
  console.log('Live recording OK');
  await page.close();

  const { reviewTools } = await import('../lib/review-tools.mjs');
  const fixture = codexHistory(project);
  const review = reviewTools(fixture.connect);
  try {
    fs.writeFileSync(path.join(project, 'checkout.js'), 'current file');
    const result = await review.call('review_codex_task', { workspace: project, threadId: fixture.threadId, current: true });
    for (const width of [1280, 375]) {
      const detail = await browser.newPage({ locale: 'zh-CN', viewport: { width, height: 900 } });
      detail.setDefaultTimeout(7000);
      detail.on('pageerror', (error) => errors.push(error.message));
      await detail.addInitScript(() => {
        navigator.clipboard.writeText = async (text) => { window.copiedLink = text; };
      });
      await detail.goto(result.links.overview);
      await detail.locator('#reviewSummary').waitFor();
      assert.match(await detail.locator('#reviewSummary').innerText(), /任务已完成.*测试通过/s);
      assert.equal(await detail.locator('#restore').isVisible(), false);
      assert.equal(await detail.locator('.player').isVisible(), false);
      await detail.click('#share');
      assert.equal(await detail.evaluate(() => window.copiedLink), result.links.overview);
      await detail.getByRole('link', { name: '查看失败输出' }).click();
      await detail.locator('#content pre').first().waitFor();
      assert.match(await detail.locator('#content pre').first().innerText(), /98 !== 97\.2/);
      if (width === 1280) {
        await detail.click('#play');
        await detail.waitForSelector('.event.active[data-go="2"]');
        await detail.click('#play');
        await detail.keyboard.press('ArrowLeft');
        await detail.waitForSelector('.event.active[data-go="1"]');
        const bar = await detail.locator('#scrub').boundingBox();
        await detail.mouse.click(bar.x + bar.width * 0.6, bar.y + 5);
        await detail.waitForSelector('.event.active[data-go="3"]');
        await detail.click('.event[data-go="1"]');
      }
      await detail.getByRole('link', { name: '对比这段改动' }).click();
      await detail.waitForFunction(() => document.querySelectorAll('#content .line.plus').length === 2);
      assert.equal(await detail.locator('#feed .event').count(), 1);
      assert.equal(await detail.innerText('#detailHead .delta'), '+2 −2');
      await detail.click('#share');
      const copied = await detail.evaluate(() => window.copiedLink);
      assert.equal(copied, result.failure.compareUrl + '?step=4');
      await detail.close();

      // The previous comparison must not satisfy the wait for the copied link.
      const reopened = await browser.newPage({ locale: 'zh-CN', viewport: { width, height: 900 } });
      reopened.on('pageerror', (error) => errors.push(error.message));
      await reopened.goto(copied);
      await reopened.waitForFunction(() => document.querySelectorAll('#content .line.plus').length === 2);
      assert.match(await reopened.innerText('#content'), /price = 97\.2/);
      assert.match(await reopened.getByRole('link', { name: '在 VS Code 打开当前文件' }).getAttribute('href'), /^vscode:\/\/file\//);
      assert.equal(await reopened.evaluate(() => document.documentElement.scrollWidth), width);
      await reopened.close();
    }
    const items = fixture.turns[0].items;
    items.at(-1).aggregatedOutput = '# tests 0\n# pass 0\n# fail 0';
    const pending = await review.call('review_codex_task', { workspace: project, threadId: fixture.threadId, current: true });
    const pendingPage = await browser.newPage({ locale: 'zh-CN', viewport: { width: 320, height: 900 } });
    pendingPage.on('pageerror', (error) => errors.push(error.message));
    await pendingPage.goto(pending.links.overview);
    await pendingPage.waitForSelector('#reviewSummary');
    const summary = await pendingPage.innerText('#reviewSummary');
    assert.match(summary, /命令成功.*测试结果未知.*未记录同一测试再次通过.*失败后的改动.*checkout.js/s);
    assert.equal(await pendingPage.evaluate(() => document.documentElement.scrollWidth), 320);
    await pendingPage.goto(new URL(pending.links.overview).origin + '/#history-00000000-0000-0000-0000-000000000000');
    await pendingPage.waitForSelector('#unavailable');
    assert.equal(await pendingPage.locator('main').isVisible(), false);
    await pendingPage.reload();
    await pendingPage.waitForSelector('#unavailable');
    assert.match(await pendingPage.innerText('#unavailable'), /复盘链接已过期/);
    await pendingPage.close();

    const versions = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 900 } });
    versions.setDefaultTimeout(8000);
    versions.on('pageerror', (error) => errors.push(error.message));
    await versions.goto(result.links.overview);
    await versions.getByRole('link', { name: '检查点' }).click();
    await versions.click('#toggleCheckpoints');
    await versions.waitForSelector('#toCheckpoint');
    await versions.getByText('自动保存等待授权').waitFor();
    for (const hook of fixture.hooks) hook.trustStatus = 'trusted';
    await versions.getByRole('button', { name: '重新检查' }).click();
    await versions.getByText('已开启自动检查点').waitFor();
    fs.writeFileSync(path.join(project, 'checkout.js'), 'changed');
    await versions.click('#saveCheckpoint');
    await versions.waitForSelector('#content .plus');
    assert.match(await versions.innerText('#content'), /current file[\s\S]*changed/);
    assert.equal(await versions.innerText('#detailHead .delta'), '+1 −1');
    await versions.selectOption('#fromCheckpoint', '2');
    await versions.getByText('两个检查点的文件内容和权限相同').waitFor();
    await versions.selectOption('#fromCheckpoint', '1');
    await versions.waitForSelector('#content .plus');
    await versions.setViewportSize({ width: 320, height: 900 });
    assert.equal(await versions.evaluate(() => document.documentElement.scrollWidth), 320);
    await versions.click('[data-restore="1"]');
    await versions.click('#createCopy');
    const copy = await versions.locator('dialog [data-copy]').getAttribute('data-copy');
    assert.equal(fs.readFileSync(path.join(copy, 'checkout.js'), 'utf8'), 'current file');
    assert.equal(fs.readFileSync(path.join(project, 'checkout.js'), 'utf8'), 'changed');
    await versions.click('#close');
    await versions.click('#toggleCheckpoints');
    await versions.getByText('自动检查点已关闭').waitFor();
    await versions.close();
    console.log('Checkpoint controls, comparison and independent recovery OK');
  } finally {
    review.close();
  }
  assert.deepEqual(errors, []);
  console.log('Codex history overview, failure output and patch comparison OK');
} finally {
  server.close();
  await browser.close();
  fs.rmSync(scratch, { recursive: true, force: true });
}
