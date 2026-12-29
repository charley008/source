import { isValidElement, memo, useRef, useState, type ReactNode } from 'react';
import Markdown from 'markdown-to-jsx';
import './AssistantMarkdown.css';

function CodeBlock({ children }: { children?: ReactNode }) {
  const pre = useRef<HTMLPreElement>(null);
  const [status, setStatus] = useState('复制');
  const language = isValidElement<{ className?: string }>(children)
    ? children.props.className?.match(/language-([^\s]+)/)?.[1]
    : undefined;
  async function copy() {
    try {
      await navigator.clipboard.writeText(pre.current?.textContent ?? '');
      setStatus('已复制');
    } catch {
      setStatus('复制失败');
    }
  }
  return (
    <div className="assistant-code">
      <div>
        <span>{language || '代码'}</span>
        <button
          type="button"
          onClick={copy}
          onBlur={() => setStatus('复制')}
          onMouseLeave={() => setStatus('复制')}
        >
          {status}
        </button>
      </div>
      <pre ref={pre}>{children}</pre>
    </div>
  );
}

function Link({ href, children }: { href?: string; children?: ReactNode }) {
  if (!href || !/^https?:\/\//i.test(href)) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={href}>
      {children}
    </a>
  );
}

const options = {
  forceBlock: true,
  forceWrapper: true,
  disableParsingRawHTML: true,
  disableAutoLink: true,
  overrides: {
    pre: CodeBlock,
    a: Link,
    img: ({ alt }: { alt?: string }) => <span>{alt || '图片'}</span>,
    table: ({ children }: { children?: ReactNode }) => (
      <div className="assistant-table">
        <table>{children}</table>
      </div>
    ),
  },
};

export const AssistantMarkdown = memo(function AssistantMarkdown({
  text,
}: {
  text: string;
}) {
  return (
    <div className="assistant-md">
      <Markdown options={options}>{text}</Markdown>
    </div>
  );
});
