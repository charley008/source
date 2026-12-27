const { _electron } = require('playwright-core'),
  path = require('path'),
  fs = require('fs'),
  server = require('./server.cjs')();
server.listen(18482, '127.0.0.1', async () => {
  const app = await _electron.launch({
    executablePath: path.resolve(
      process.env.TEST_EXE || 'release/build/win-unpacked/SourceDebug.exe',
    ),
    args: [
      '--user-data-dir=' +
        fs.mkdtempSync(path.join(require('os').tmpdir(), 'layout-xs-')),
    ],
    env: {
      ...process.env,
      SOURCE_LOCAL: '1',
      no_proxy: 'localhost,127.0.0.1',
      NO_PROXY: 'localhost,127.0.0.1',
    },
  });
  try {
    const w = await app.firstWindow();
    w.setDefaultTimeout(6500);
    const errors = [];
    w.on('pageerror', (error) => errors.push(error.message));
    await w.evaluate(() => {
      localStorage.setItem('app-tour-completed', 'true');
      localStorage.setItem(
        'book-source-store',
        JSON.stringify({
          version: 0,
          state: {
            sources: [
              {
                bookSourceName: '示例文本源',
                bookSourceUrl: 'https://demo.test',
                ruleSearch: {},
              },
              {
                bookSourceName: '示例图源',
                bookSourceUrl: 'https://image.test',
                ruleSearchUrl: 'a',
              },
            ],
          },
        }),
      );
    });
    await w.reload();
    await w.waitForTimeout(450);
    await app.evaluate(
      ({ dialog }, file) =>
        (dialog.showOpenDialog = async () => ({ filePaths: [file] })),
      path.resolve('examples/xiangse/demo.json'),
    );
    const click = (t) => w.getByText(t, { exact: true }).first().click();
    await click('香色闺阁');
    await click('导入 JSON / XBS');
    await w.locator('.xs-name').filter({hasText:'分页实验室'}).waitFor();
    await w.getByPlaceholder('搜索书名').fill('远山');
    await click('联网测试');
    await w.locator('.result').first().waitFor();
    for (const width of [1024, 1550]) {
      await w.setViewportSize({ width, height: width === 1024 ? 690 : 920 });
      if (width === 1550) await click('AI 助手');
      await w.waitForTimeout(500);
      const gap = await w.evaluate(
        () =>
          document.querySelector('.summary').getBoundingClientRect().top -
          Array.from(document.querySelectorAll('.xs button'))
            .find((b) => b.innerText.includes('停止'))
            .getBoundingClientRect().bottom,
      );
      if (gap > 30) throw Error('控件下方存在多余空白 ' + gap);
      console.log(
        await w.evaluate(() =>
          [
            '.summary',
            '.result',
            '.xs .xscroll[style*="65%"]',
            '.xs textarea[placeholder="尽管问..."]',
          ].map((k) => {
            let r = document.querySelector(k)?.getBoundingClientRect();
            return [r?.y, r?.width, r?.height];
          }),
        ),
      );
      fs.mkdirSync('release/ui', { recursive: true });
      await w.screenshot({
        path: 'release/ui/layout' + width + '.png',
        scale: 'css',
      });
    }
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('ai:chat');
      ipcMain.handle('ai:chat', (_, messages) => ({
        success: true,
        content:
          messages.length === 2 && messages[1].content === '检查规则'
            ? '本地模拟通过'
            : '意外附加内容',
      }));
    });
    const input = w.getByPlaceholder('尽管问...');
    await input.fill('检查规则');
    await input.press('Enter');
    await w.getByText('本地模拟通过', { exact: true }).waitFor();
    console.log('模拟助手对话通过');
    await click('AI 助手');
    await w.waitForTimeout(300);
    if (errors.length) throw Error(errors.join(' | '));
    await click('日志');
    await w.getByText('示例文本源').click();
    await w.getByText('规则测试器', { exact: true }).first().waitFor();
  } finally {
    await app.close();
    server.close();
  }
});
