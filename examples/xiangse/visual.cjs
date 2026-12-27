const { _electron } = require('playwright-core'),
  path = require('path'),
  fs = require('fs');
(async () => {
  const app = await _electron.launch({
    executablePath: path.resolve(
      'release/diagram/win-unpacked/SourceDebug.exe',
    ),
    env: { ...process.env, SOURCE_LOCAL: '1', NO_PROXY: '127.0.0.1' },
    args: [
      '--user-data-dir=' +
        fs.mkdtempSync(path.join(require('os').tmpdir(), 'split-')),
    ],
  });
  try {
    const w = await app.firstWindow();
    w.on('pageerror', (e) => console.log(e.message));
    await w.evaluate(() => localStorage.setItem('app-tour-completed', 'true'));
    await w.reload();

    const assert = require('assert/strict');
    w.setDefaultTimeout(4000);
    await w.setViewportSize({ width: 1910, height: 1020 });
    await w.waitForTimeout(400);
    await app.evaluate(
      ({ dialog }, f) =>
        (dialog.showOpenDialog = async () => ({ filePaths: [f] })),
      process.argv[2] || path.join(__dirname, 'demo.json'),
    );
    const click = (t) =>
      ['表格', '可视化', '文本'].includes(t)
        ? w.locator('.xs-editbar label').filter({ hasText: t }).click()
        : w.getByText(t, { exact: true }).first().click();
    await click('香色闺阁');
    await click('导入 JSON / XBS');
    await w.waitForTimeout(450);
    const panel = w.locator('.xs-edit'),
      text = w.locator('.xcode'),
      data = JSON.parse(await text.inputValue()),
      src = Object.values(data)[0];
    const menu = async (item) => {
      await w.getByLabel('格式化选项').click();
      await click(item);
    };
    const shot = async (n) => {
      await w.waitForTimeout(300);
      await panel.screenshot({
        path: 'release/diagram/' + n + '.png',
        scale: 'css',
      });
    };
    await w.getByPlaceholder('搜索书名').fill('保持输入');
    await click('可视化');
    await shot('flow');
    assert.equal(await panel.locator('.xs-step').count(), 7);
    assert.doesNotMatch(await panel.innerText(), /测试通过|测试失败|已测/);
    await panel.locator('label').filter({ hasText: '规则树' }).click();
    await panel.locator('summary').filter({ hasText: 'searchBook' }).click();
    await panel
      .locator('summary')
      .filter({ hasText: 'searchBook' })
      .evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shot('tree');
    await panel
      .locator('.xs-leaf:visible')
      .filter({ hasText: 'bookName' })
      .getByText('编辑')
      .first()
      .click();
    await w.getByLabel('字段值').fill('//*[');
    await click('应用');
    await panel.locator('label').filter({ hasText: '流程图' }).click();
    await panel.locator('.xs-step').last().getByText('正文').click();
    assert.equal(await w.getByPlaceholder('搜索书名').inputValue(), '保持输入');
    await click('文本');
    src.weight = 123;
    src.searchBook.bookName = '//a/text()||@js:return   result.trim()';
    await text.fill(JSON.stringify(data));
    await menu('格式化 JS');
    await w.waitForTimeout(500);
    await w
      .locator('[role=dialog]')
      .screenshot({ path: 'release/diagram/js.png', scale: 'css' });
    console.log((await w.locator('[role=dialog]').innerText()).slice(0, 180));
    await w.locator('[role=dialog] button').filter({ hasText: '应用' }).click();
    await menu('修复配置');
    await w.locator('[role=dialog] button').filter({ hasText: '应用' }).click();
    assert.equal(
      Object.values(JSON.parse(await text.inputValue()))[0].weight,
      '123',
    );
    await menu('压缩 JSON');
    assert.ok(!(await text.inputValue()).includes('\n'));
    await click('格式化');
    assert.ok((await text.inputValue()).includes('\n'));
    console.log('PASS');
  } finally {
    await app.close();
  }
})();
