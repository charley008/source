import { randomUUID } from 'node:crypto';
import { sourceId, useBookSourceStore as store } from '../renderer/stores/bookSourceStore';

// jsdom does not expose the browser's crypto.randomUUID in every version.
if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID });
test('A01 A10 草稿错误不会请求或回退，晚到结果失效，切换不串源', async () => {
  const search = jest
    .fn()
    .mockResolvedValue({ success: true, parsedItems: [{ name: 'ok' }] });
  window.debugApi = { search } as any;
  const a = { bookSourceUrl: 'a', ruleSearch: {} },
    b = { bookSourceUrl: 'b', ruleSearchUrl: 'b' };
  store.getState().importSources(JSON.stringify([a, b]));
  await store.getState().runTestWithParams('search', '书');
  expect(store.getState().testResult?.success).toBe(true);
  store.getState().updateSourceCode('{\n"broken: 1}');
  await store.getState().runTest();
  expect(store.getState().testResult?.error).toContain('第 2 行');
  expect(search).toHaveBeenCalledTimes(1);
  store.getState().updateSourceCode(JSON.stringify(a));
  let release!: (value: any) => void;
  search.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const old = store.getState().runTest();
  const second = store.getState().sources.find(s => s.bookSourceUrl === 'b')!;
  store.getState().selectSource(sourceId(second));
  await store.getState().runTestWithParams('search', '新');
  release({ success: false, error: 'old' });
  await old;
  expect(store.getState().testResult?.success).toBe(true);
  expect(store.getState().getCurrentSourceFormat()).toBe('yiciyuan');
  expect(search).toHaveBeenLastCalledWith(b, '新');
});

test('分页重复时停止，取消后忽略迟到结果', async () => {
  const search = jest.fn().mockResolvedValue({ success: true, parsedItems: [{bookUrl: '/a'}] });
  window.debugApi = {search} as any;
  store.getState().importSources(JSON.stringify([{bookSourceUrl:'pagination',ruleSearch:{}}]));
  store.getState().setTestInput('分页');
  const page = jest.fn();
  await store.getState().runRange(2, 6, 50, page);
  expect(search).toHaveBeenCalledTimes(2);
  expect(search).toHaveBeenLastCalledWith(expect.anything(), '分页', 3, 50);
  expect(store.getState().runningRange).toBe(false);
  const pending = store.getState().runRange(1, 3, 50, page);
  store.getState().stopTest();
  await pending;
  expect(store.getState().testResult).toBeNull();
  expect(store.getState().runningRange).toBe(false);
});
