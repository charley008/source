import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AssistantMarkdown } from '../renderer/components/AssistantMarkdown';

test('助手渲染标题、列表、强调、引用、表格和代码', async () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  const json = '{"rule":"@css:a@href","example":"<b>"}';
  const text = [
    '## 规则说明',
    '',
    '- **搜索**',
    '- 目录',
    '',
    '> 提示',
    '',
    '|字段|规则|',
    '|---|---|',
    '|作者|作者名|',
    '',
    '~~~json',
    json,
    '~~~',
  ].join('\n');
  const { container } = render(<AssistantMarkdown text={text} />);
  expect(screen.getByRole('heading')).toHaveTextContent('规则说明');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(container.querySelector('strong')).toHaveTextContent('搜索');
  expect(container.querySelector('blockquote')).toHaveTextContent('提示');
  expect(screen.getByRole('table')).toHaveTextContent('作者名');
  expect(container.querySelector('pre code')?.textContent).toBe(json);
  expect(container.querySelector('.assistant-code span')).toHaveTextContent(
    'json',
  );
  fireEvent.click(screen.getByRole('button', { name: '复制' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(json));
});
test('助手不加载外部图片，不执行回复中的 HTML 或脚本链接', () => {
  const { container } = render(
    <AssistantMarkdown
      text={
        '<img src="https://example.invalid/test">\n\n![图片](https://example.invalid/a) [危险](javascript:alert) [文档](https://example.org)'
      }
    />,
  );
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByRole('link')).toHaveAttribute(
    'href',
    'https://example.org',
  );
});
