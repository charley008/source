// Run against win-unpacked. Use a temporary profile and stub only native file choosers.
const { _electron } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const server = require('./server.cjs')();
const dir = fs.mkdtempSync(
  path.join(require('node:os').tmpdir(), 'source-debug-test-'),
);
const profile = path.join(dir, 'profile');
let requests = 0;
server.on('request', () => requests++);
async function test(restart) {
  console.log('启动测试，重启模式', restart);
  const app = await _electron.launch({
    executablePath: path.resolve(
      process.env.TEST_EXE || 'release/build/win-unpacked/SourceDebug.exe',
    ),
    args: ['--user-data-dir=' + profile],
    env: {
      ...process.env,
      SOURCE_LOCAL: '1',
      NO_PROXY: '127.0.0.1,localhost',
      no_proxy: '127.0.0.1,localhost',
    },
    timeout: 20000,
  });
  let page;
  try {
    page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    await page.evaluate(() =>
      localStorage.setItem('app-tour-completed', 'true'),
    );
    await page.reload();
    await page.waitForTimeout(300);
    const click = (name) =>
      page.getByText(name, { exact: true }).first().click();
    const wait = (text) =>
      page.locator('.xs .summary').filter({ hasText: text }).waitFor();
    if (!restart) {
      const bookSourceUrl = 'http://127.0.0.1:18482';
      for (const rules of [
        {
          searchUrl: bookSourceUrl + '/books?q={{key}}',
          ruleSearch: { bookList: 'li', name: 'a@text', bookUrl: 'a@href' },
        },
        {
          ruleSearchUrl: bookSourceUrl + '/books?q=searchKey',
          ruleSearchList: 'li',
          ruleSearchName: 'a@text',
          ruleSearchNoteUrl: 'a@href',
        },
      ]) {
        const result = await page.evaluate(
          (source) => window.debugApi.search(source, 'test'),
          { bookSourceUrl, bookSourceName: '本地', ...rules },
        );
        assert.equal(result.success, true, result.error);
        assert.equal(result.parsedItems.length, 2);
        assert.match(result.parsedItems[1].name, /远山来信/);
      }
      console.log('阅读和异次元本地搜索通过');
    }
    await click('香色闺阁');
    if (restart) {
      await click('同站目录单测');
      await click('联网测试');
      await wait('原始 3');
      await click('分页实验室');
      assert.match(await page.locator('.xcode').inputValue(), /作者测试/);
      console.log('重启、同站多源切换通过');
      return;
    }
    await app.evaluate(
      ({ dialog }, { file, dir }) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [file],
        });
        dialog.showSaveDialog = async (_, o) => ({
          canceled: false,
          filePath: dir + '/' + o.defaultPath,
        });
      },
      { file: path.join(__dirname, 'demo.json'), dir },
    );
    await click('导入 JSON / XBS');
    await page.locator('.xs-name').filter({ hasText: '分页实验室' }).waitFor();
    await page.getByPlaceholder('搜索书名').fill('远山');
    const menu = page.getByLabel('分页实验室 书源操作');
    await menu.click();
    await page.getByText('删除书源', { exact: true }).waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: 'release/sidebar/menu.png',
      clip: { x: 0, y: 0, width: 320, height: 440 },
    });
    await click('导出书源');
    await page
      .getByText(/已导出 .*分页实验室.json/)
      .first()
      .waitFor();
    await menu.click();
    await click('在线验证');
    await wait('原始 2');
    const editor = page.locator('.xcode'),
      src = await editor.inputValue(),
      before = requests;
    await editor.fill(src.slice(0, -1));
    assert.equal(
      await page.getByRole('button', { name: '联网测试' }).isDisabled(),
      true,
    );
    await editor.fill(
      src.replaceAll(
        '//span/text()',
        '//span/text()||@js:return "作者测试"'.replaceAll('"', '\\"'),
      ),
    );
    await click('用上次响应重跑');
    await wait('原始 2');
    assert.equal(requests, before);
    await page.locator('.result .entry').nth(1).click();
    await wait('原始 1');
    await page.locator('.result .entry').first().click();
    await wait('原始 3');
    await page.locator('.result .entry').nth(1).click();
    await wait('原始 1');
    await click('下一页');
    await wait('原始 2');
    assert.match(
      await page.locator('.novel').innerText(),
      /信到了。[\s\S]*山那边/,
    );
    await click('返回');
    await wait('原始 3');
    await click('发现');
    await click('请求配置');
    await page.getByLabel('起始页').fill('41');
    await page.getByLabel('结束页').fill('82');
    await page.getByLabel('间隔').fill('100');
    await click('联网测试');
    await wait('整页重复 → 第 42 页');
    assert.match(await page.locator('.summary').innerText(), /原始 6 · 唯一 4/);
    await click('脱敏报告');
    await page.waitForFunction(() =>
      document.querySelector('.summary').innerText.includes('已导出'),
    );
    const report = JSON.parse(
      fs.readFileSync(path.join(dir, '调试报告.json'), 'utf8'),
    );
    assert.equal(report[2].repeat, 42);
    await click('连续 ≤100');
    await click('停止');
    await wait('用户取消');
    await page.getByLabel('起始页').fill('1');
    await page.getByLabel('结束页').fill('1');
    await click('联网测试');
    await wait('原始 2');
    await editor.press('Control+s');
    await click('整包');
    await click('导出 JSON');
    await page
      .locator('.notice')
      .filter({ hasText: '分页实验室.json' })
      .waitFor();
    const data = JSON.parse(
      fs.readFileSync(path.join(dir, '分页实验室.json'), 'utf8'),
    );
    const expected = structuredClone(require('./demo.json').同站目录单测);
    expected.chapterList.validConfig = '';
    assert.deepEqual(data.同站目录单测, expected);
    await click('导出 XBS');
    await page
      .locator('.notice')
      .filter({ hasText: '分页实验室.xbs' })
      .waitFor();
    const xxtea = require('xxtea-node');
    const decoded = Buffer.from(
      xxtea.decrypt(
        fs.readFileSync(path.join(dir, '分页实验室.xbs')),
        Buffer.from('e587bce8a486e6bbbfe98791e6baa1e5', 'hex'),
      ),
    );
    assert.deepEqual(JSON.parse(decoded.toString()), data);
    await app.evaluate(
      ({ dialog }, file) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [file],
        });
      },
      path.join(dir, '分页实验室.xbs'),
    );
    await click('导入 JSON / XBS');
    await click('覆盖');
    await click('分页实验室');
    assert.match(await editor.inputValue(), /作者测试/);
    console.log('草稿、回放、五动作、分页、停止、报告、整包导出通过');
  } catch (e) {
    console.error((await page?.locator('body').innerText())?.slice(-700));
    throw e;
  } finally {
    await app.close();
    console.log('已关闭窗口');
  }
}
server.listen(18482, '127.0.0.1', async () => {
  try {
    await test(false);
    await test(true);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
