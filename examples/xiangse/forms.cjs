const { _electron } = require('playwright-core'),
  path = require('path'),
  fs = require('fs');
(async () => {
  const app = await _electron.launch({
    executablePath: path.resolve(
      'release/headers/win-unpacked/SourceDebug.exe',
    ),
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
      process.argv[2],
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
    const tab = (t) =>
      panel.locator('.xs-tabs').getByText(t, { exact: true }).click();
    const shot = async (name) => {
      await w.waitForTimeout(220);
      await panel.screenshot({
        path: 'release/headers/' + name + '.png',
        scale: 'css',
      });
    };
    await click('表格');
    await shot('basic');
    await panel.locator('[data-key=httpHeaders]').click();
    await click('补入示例请求头');
    const headers = JSON.parse(
      await w.locator('[role=dialog] textarea').inputValue(),
    );
    assert.ok(headers['User-Agent']);
    assert.equal(headers.Referer, 'https://www.baidu.com');
    await click('应用');
    src.httpHeaders = headers;
    const help = panel.locator('[aria-label="sourceUrl 说明"]');
    assert.equal(await help.getAttribute('data-required'), 'true');
    await help.hover();
    await w.getByRole('tooltip').filter({ hasText: 'config.host' }).waitFor();
    await w.waitForTimeout(300);
    await w.screenshot({
      path: 'release/headers/help.png',
      clip: { x: 242, y: 50, width: 515, height: 610 },
      scale: 'css',
    });
    await w.mouse.move(900, 400);
    assert.doesNotMatch(
      await panel.locator('.xs-fields').innerText(),
      /外层别名|常用配置|书籍搜索|书籍详情|章节列表|章节内容|书籍分类/,
    );
    const checkHidden = async () =>
      assert.doesNotMatch(
        await panel.locator('.xs-fields').innerText(),
        /动作标识|actionID|· 固定/,
      );
    for (const item of ['搜索', '发现', '详情', '目录', '正文']) {
      await tab(item);
      await checkHidden();
      if (item !== '发现') {
        assert.equal(
          await panel.locator('.xs-fields h4').first().innerText(),
          '响应规则',
        );
        assert.equal(
          await panel.locator('.xs-field').first().getAttribute('data-key'),
          'requestInfo',
        );
      }
      assert.equal(
        await panel.locator('.xs-tabs [aria-pressed=true]').innerText(),
        item,
      );
    }
    await tab('基本');
    await panel.getByText('权重', { exact: true }).click();
    await w.getByLabel('字段值').fill('8888');
    await click('应用');
    src.weight = '8888';
    await tab('搜索');
    await shot('search');
    const parser = panel.getByLabel('解析器', { exact: true });
    assert.equal(await parser.inputValue(), 'DOM');
    assert.equal(await panel.locator('button[data-key=actionID]').count(), 0);
    await parser.selectOption('JSON');
    assert.equal(
      await panel.getByLabel('响应格式', { exact: true }).inputValue(),
      'json',
    );
    await parser.selectOption('DOM');
    await panel
      .locator('.xs-fields')
      .evaluate((el) => (el.scrollTop = el.scrollHeight));
    assert.match(
      await panel.locator('[data-key=validConfig]').innerText(),
      /空/,
    );
    await shot('more');
    await click('测试正则表达式');
    await w.getByLabel('正则表达式', { exact: true }).fill('([0-9]+)');
    await w.getByLabel('测试文本').fill('hello123');
    await click('匹配');
    await w.locator('[role=dialog] pre').filter({ hasText: '123' }).waitFor();
    await w.keyboard.press('Escape');
    await click('测试请求响应');
    await w.getByPlaceholder('搜索书名').waitFor();
    for (const section of ['详情', '目录', '正文']) {
      await tab(section);
      assert.equal(await parser.inputValue(), 'DOM');
    }
    await tab('发现');
    await panel.getByText('分类', { exact: true }).first().click();
    await checkHidden();
    await shot('world');
    const filters = panel.locator('[data-key=requestFilters]');
    const field = w.locator('[role=dialog] textarea').first();
    await filters.click();
    const groups = src.bookWorld.分类.moreKeys.requestFilters;
    const dlg = w.locator('[role=dialog]');
    assert.equal(
      await dlg.getByLabel('选项名称 1', { exact: true }).inputValue(),
      groups[0].items[0].title,
    );
    await w.waitForTimeout(300);
    await w
      .locator('[role=dialog]')
      .screenshot({ path: 'release/headers/array.png', scale: 'css' });
    groups[0].items[0].title = '分类修改测试';
    await dlg
      .getByLabel('选项名称 1', { exact: true })
      .fill(groups[0].items[0].title);
    await click('添加分组');
    await dlg.getByLabel('分组键').fill('_sort');
    await dlg.getByLabel('选项名称 1', { exact: true }).fill('最新');
    await dlg.getByLabel('实际参数值 1', { exact: true }).fill('01');
    groups.push({ key: '_sort', items: [{ title: '最新', value: '01' }] });
    await click('编辑原文');
    assert.deepEqual(JSON.parse(await field.inputValue()), groups);
    await click('返回表格');
    await click('应用');
    for (const k of ['排行榜', '更新与完结']) {
      await tab('发现');
      await panel.locator('.xs-field').filter({ hasText: k }).first().click();
      await filters.click();
      const more = src.bookWorld[k].moreKeys;
      assert.equal(await dlg.getByLabel('分组键').inputValue(), 'cat');
      if (k === '排行榜') {
        await w.waitForTimeout(300);
        await w
          .locator('[role=dialog]')
          .screenshot({ path: 'release/headers/string.png', scale: 'css' });
      }
      more.requestFilters += '\n测试::/test/';
      await click('添加选项');
      await dlg.locator('[aria-label^="选项名称 "]').last().fill('测试');
      await dlg.locator('[aria-label^="实际参数值 "]').last().fill('/test/');
      await click('编辑原文');
      assert.equal(await field.inputValue(), more.requestFilters);
      await click('应用');
    }
    assert.equal(await parser.count(), 1);
    await click('可视化');
    await shot('visual');
    await panel.locator('.xs-step').first().click();
    await checkHidden();
    await click('定位源码');
    assert.deepEqual(JSON.parse(await text.inputValue()), data);
    await text.fill(JSON.stringify(data));
    await click('格式化');
    assert.deepEqual(JSON.parse(await text.inputValue()), data);
    await w.setViewportSize({ width: 1024, height: 690 });
    await click('表格');
    await shot('small');
    console.log('PASS');
  } finally {
    await app.close();
  }
})();
