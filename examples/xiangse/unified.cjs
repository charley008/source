const { _electron } = require('playwright-core'),
  path = require('path'),
  fs = require('fs'),
  assert = require('assert/strict');
const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'unified-'));
const input = path.join(dir, 'pair.json'),
  output = path.join(dir, 'one.json');
const original = JSON.stringify(
  ['甲', '乙'].map((k) => ({
    bookSourceName: '阅读' + k,
    bookSourceUrl: 'https://example.test/' + k,
    enabled: true,
    ruleSearch: { bookList: 'li' },
  })),
);
fs.writeFileSync(input, original);
(async () => {
  const app = await _electron.launch({
    executablePath: path.resolve(
      process.env.TEST_EXE || 'release/title/win-unpacked/SourceDebug.exe',
    ),
    args: ['--user-data-dir=' + dir],
  });
  try {
    const w = await app.firstWindow();
    w.setDefaultTimeout(4500);
    w.on('pageerror', (e) => console.log(e.message));
    await w.evaluate(() => localStorage.setItem('app-tour-completed', 'true'));
    await w.reload();
    await w.setViewportSize({ width: 1910, height: 1000 });
    await w.waitForTimeout(400);
    await app.evaluate(
      ({ dialog }, [file, other, out]) => {
        const q = [file, other];
        dialog.showOpenDialog = async () => ({ filePaths: [q.shift()] });
        dialog.showSaveDialog = async () => ({
          filePath: out,
          canceled: false,
        });
      },
      [input, path.resolve('examples/xiangse/demo.json'), output],
    );
    const imp = () => w.locator('[aria-label="导入书源"]').last().click();
    const click = (name) =>
      w.locator('.xs-name').filter({ hasText: name }).first().click();
    await imp();
    await click('阅读乙');
    const editor = w.locator('[data-tour=editor] textarea');
    await editor.fill((await editor.inputValue()).replace('阅读乙', '编辑乙'));
    await w.locator('[data-tour=save-btn]').click();
    await w.waitForTimeout(300);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(output)).map((x) => x.bookSourceName),
      ['编辑乙'],
    );
    assert.equal(fs.readFileSync(input, 'utf8'), original);
    await editor.fill((await editor.inputValue()).replace('编辑乙', '再次乙'));
    await editor.press('Control+s');
    await w.waitForTimeout(300);
    assert.equal(
      JSON.parse(fs.readFileSync(output))[0].bookSourceName,
      '再次乙',
    );
    await w.getByText('香色闺阁', { exact: true }).first().click();
    await imp();
    await w.locator('.xs-name').filter({ hasText: '分页实验室' }).waitFor();
    const title = w.locator('.xs-title');
    assert.match(
      await title.textContent(),
      /书源调试器-\[香色闺阁\]分页实验室/,
    );
    for (const [mode, target] of [
      ['xiangse', '阅读甲'],
      ['legado', '同站目录单测'],
    ]) {
      await w.mouse.move(500, 400);
      await w.waitForTimeout(500);
      assert.equal(await w.locator('.xs-source').count(), 5);
      assert.equal(await w.getByText('全部保存').count(), 0);
      console.log(mode, await w.locator('.xs-name').allTextContents());
      await w.screenshot({
        path: 'release/title/' + mode + '.png',
        clip: { x: 0, y: 0, width: 241, height: 710 },
        scale: 'css',
      });
      await click(target);
    }
    await w.waitForTimeout(300);
    assert.match(await w.locator('.xcode').inputValue(), /同站目录单测/);
    await w.locator('[aria-label="新建书源"]').last().click();
    await w.getByText('检测到重名书源', { exact: true }).waitFor();
    await w.keyboard.press('Escape');
    await w.waitForTimeout(300);
    assert.match(await title.textContent(), /同站目录单测/);
    const code = w.locator('.xcode');
    await code.fill(
      (await code.inputValue()).replace('同站目录单测', '目录检查'),
    );
    assert.match(await title.textContent(), /目录检查●/);
    await w
      .locator('.xs-toolbar')
      .screenshot({ path: 'release/title/toolbar.png', scale: 'css' });
    await w.setViewportSize({ width: 1024, height: 690 });
    await w.waitForTimeout(300);
    assert.equal(
      await title.evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
    );
    console.log('双向切换、单源保存和快捷键通过');
  } finally {
    await app.close();
  }
})();
