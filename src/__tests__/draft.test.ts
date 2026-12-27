import { useBookSourceStore as store } from '../renderer/stores/bookSourceStore';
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
  store.getState().selectSource('b');
  await store.getState().runTestWithParams('search', '新');
  release({ success: false, error: 'old' });
  await old;
  expect(store.getState().testResult?.success).toBe(true);
  expect(store.getState().getCurrentSourceFormat()).toBe('yiciyuan');
  expect(search).toHaveBeenLastCalledWith(b, '新');
});
