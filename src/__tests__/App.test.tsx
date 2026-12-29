import '@testing-library/jest-dom';
import { randomUUID } from 'node:crypto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../renderer/App';
import { useBookSourceStore } from '../renderer/stores/bookSourceStore';

HTMLElement.prototype.scrollIntoView = () => {};
if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID });
Object.assign(window, {
  matchMedia: () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }),
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  IntersectionObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
});
localStorage.setItem('app-tour-completed', 'true');
// Rendering the full editor and querying its accessibility tree can take
// several seconds on Windows CI. Keep the same role and state assertions.
jest.setTimeout(30000);

describe('App', () => {
  afterEach(() => {
    useBookSourceStore.setState({
      sources: [],
      activeSourceId: null,
      sourceCode: '',
      isModified: false,
    });
  });

  it('should render', () => {
    expect(render(<App />)).toBeTruthy();
  });

  it('keeps an AI revision in chat until the user applies it', async () => {
    const source = {
      bookSourceName: '原书源',
      bookSourceUrl: 'https://example.org',
      ruleContent: { content: '@css:article@text' },
    };
    const store = useBookSourceStore.getState;
    store().importSources(JSON.stringify(source));
    const originalId = store().activeSourceId;
    const count = store().sources.length;
    const revised = { ...source, ruleContent: { content: '@css:main@text' } };
    Object.assign(window, {
      aiApi: {
        getProvidersV2: async () => ({ success: false }),
        getUsageStats: async () => ({ success: false }),
        chatWithKnowledge: async () => ({ success: true, content: JSON.stringify(revised) }),
      },
    });
    render(<App />);
    const input = screen.getByPlaceholderText('尽管问...');
    fireEvent.change(input, { target: { value: '修复当前书源的正文规则' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const apply = await screen.findByRole('button', { name: '替换当前书源草稿' }, { timeout: 10000 });
    expect(store().sources).toHaveLength(count);
    expect(JSON.parse(store().sourceCode)).toEqual(source);
    fireEvent.click(apply);
    await waitFor(() => expect(JSON.parse(store().sourceCode)).toEqual(revised));
    expect(store().sources).toHaveLength(count);
    expect(store().activeSourceId).toBe(originalId);
    expect(store().isModified).toBe(true);
  });

  it('edits each Legado book update time in its own rule object', () => {
    const source = {
      bookSourceName: '测试更新时间',
      bookSourceUrl: 'https://example.org',
      ruleSearch: { bookList: '@css:li', updateTime: '@css:span.date@text' },
      ruleExplore: { bookList: '@css:article' },
      ruleBookInfo: { name: '@css:h1@text' },
    };
    const store = useBookSourceStore.getState;
    store().importSources(JSON.stringify(source));
    render(<App />);
    fireEvent.click(screen.getByText('表格', { exact: true }));

    const phases = [
      ['搜索', 'ruleSearch', '@css:.search-date@text'],
      ['发现', 'ruleExplore', '@css:.explore-date@text'],
      ['详情', 'ruleBookInfo', '@css:time@datetime'],
    ] as const;
    for (const [label, key, rule] of phases) {
      fireEvent.click(screen.getByRole('tab', { name: label }));
      const panel = screen.getByRole('tabpanel');
      const field = panel.querySelector('textarea[placeholder="提取书籍更新时间，例如 @css:time@text"]');
      if (!field) throw new Error('缺少更新时间字段：' + label);
      expect(field).toHaveValue(key === 'ruleSearch' ? source.ruleSearch.updateTime : '');
      fireEvent.change(field, { target: { value: rule } });
      expect(JSON.parse(store().sourceCode)[key]).toEqual({ ...source[key], updateTime: rule });
    }
  });

  it('sends a recorded Legado draft and its keyword to the rule tester', async () => {
    const sample = {
      url: 'https://example.org/search?q=REDACTED',
      structure: 'main\n a class="book"',
      method: 'GET',
      status: 200,
    };
    const source = {
      bookSourceName: '录制测试书源',
      bookSourceUrl: 'https://example.org',
      searchUrl: '/search?q={{key}}',
      ruleSearch: { bookList: '@css:a.book', name: 'text', bookUrl: 'href' },
    };
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'recorder:capture') return sample;
      if (channel === 'recorder:knowledge') return { name: 'legado.md', excerpt: '选择器参考' };
      return undefined;
    });
    const chat = jest.fn().mockResolvedValue({ success: true, content: JSON.stringify(source) });
    Object.assign(window, { electron: { ipcRenderer: { invoke, on: () => () => {} } }, aiApi: { chat } });

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '录制书源' }));
    fireEvent.change(await screen.findByLabelText('录制时使用的搜索词'), { target: { value: '测试小说' } });
    fireEvent.click(screen.getAllByRole('button', { name: '采集' })[0]);
    await screen.findByText('搜索结果 · ' + sample.url);
    await screen.findByText('内置知识库 · legado.md');
    expect(invoke).toHaveBeenCalledWith('recorder:knowledge', undefined);
    fireEvent.click(screen.getByRole('button', { name: '生成书源草稿' }));
    fireEvent.click(await screen.findByRole('button', { name: '送到规则测试器' }, { timeout: 10000 }));

    await waitFor(() => expect(useBookSourceStore.getState().testInput).toBe('测试小说'));
    expect(useBookSourceStore.getState().testMode).toBe('search');
    expect(JSON.parse(useBookSourceStore.getState().sourceCode)).toEqual(source);
    expect(JSON.parse(chat.mock.calls[0][0][1].content)).toEqual({
      keyword: '测试小说',
      pages: { search: sample },
      knowledge: '选择器参考',
    });
  });
});
