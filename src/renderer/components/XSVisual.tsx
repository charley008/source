import { FlowNode, FlowArrow } from './SourceVisualizer';
import { useState } from 'react';
import {
  Badge,
  Button,
  Group,
  Modal,
  Textarea,
  Text,
  Menu,
  SegmentedControl,
} from '@mantine/core';
import {
  IconChevronDown,
  IconSearch,
  IconCompass,
  IconBook,
  IconCode,
  IconList,
  IconFileText,
  IconSparkles,
} from '@tabler/icons-react';
import {
  actions,
  Dict,
  categories,
  object,
  parseDraft,
  pretty,
  sensitive,
} from '../../shared/xiangse';
import { Issue, inspectSource, formatScripts, jsonLayout } from './xsTools';
import { FieldHint } from './FieldHint';
type Path = string[];
function kind(v: string) {
  if (/\|\|\s*@js:/i.test(v)) return '规则 + JS';
  if (/^\s*@js:/i.test(v)) return 'JS';
  if (/^\s*\//.test(v) && v.includes('//')) return 'XPath';
  if (/^\s*\$/.test(v)) return 'JSONPath';
  if (/^https?:/.test(v)) return 'URL';
  if (/@regex:|@match:|##/.test(v)) return '正则';
  return '';
}
export function XSVisual({
  source,
  name,
  open,
  locate,
  apply,
}: {
  source: Dict;
  name: string;
  open: (key: string) => void;
  locate: (path: Path) => void;
  apply: (text: string) => void;
}) {
  const [view, show] = useState('流程图'),
    [path, choose] = useState<Path>([]),
    [value, set] = useState(''),
    [error, msg] = useState('');
  const nodes = [
    ['searchBook', '搜索', IconSearch, 'brand', ['requestInfo']],
    [
      'searchBook',
      '搜索解析',
      IconCode,
      'brand',
      ['list', 'bookName', 'detailUrl'],
    ],
    ['bookWorld', '发现', IconCompass, 'grape', ['requestInfo']],
    [
      'bookWorld',
      '发现解析',
      IconCode,
      'grape',
      ['list', 'bookName', 'detailUrl'],
    ],
    ['bookDetail', '书籍详情', IconBook, 'cyan', ['bookName']],
    ['chapterList', '目录', IconList, 'indigo', ['list', 'title', 'url']],
    ['chapterContent', '正文', IconFileText, 'pink', ['content']],
  ] as const;
  const stats = nodes.map(([k, title, Icon, color, fields]) => {
    const rules =
      k === 'bookWorld'
        ? categories(source[k]).map((p) => p.reduce((v, n) => v[n], source[k]))
        : [source[k]];
    const total = fields.length * Math.max(1, rules.length);
    const filled = rules.reduce(
      (n, r) => n + fields.filter((f) => String(r?.[f] ?? '').trim()).length,
      0,
    );
    return { k, title, Icon, color, total, filled };
  });
  function flow(indices: number[]) {
    return (
      <div className="xs-flow">
        {indices.map((idx, i) => {
          const { k, title, Icon, color, filled, total } = stats[idx];
          return (
            <div key={title} className="xs-part">
              {i > 0 && <FlowArrow />}
              <div className="xs-step">
                <FlowNode
                  icon={<Icon size={24} />}
                  title={title}
                  color={color}
                  status={
                    !filled
                      ? 'empty'
                      : filled === total
                        ? 'configured'
                        : 'partial'
                  }
                  onClick={() => open(k)}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  }
  function tree(obj: Dict, parents: Path = []): React.ReactNode {
    return Object.entries(obj).map(([k, v]) => {
      if (k === 'actionID') return null;
      const p = [...parents, k],
        label = Object.hasOwn(actions, k)
          ? actions[k as keyof typeof actions] + ' · ' + k
          : k;
      if (v !== null && typeof v === 'object')
        return (
          <details key={k}>
            <summary>
              {label}　
              <small>
                {Object.keys(v).filter((n) => n !== 'actionID').length} 项
              </small>
            </summary>
            <div>{tree(v, p)}</div>
          </details>
        );
      const text = typeof v === 'string' ? v : pretty(v),
        tag = kind(text),
        secret = p.some((x) => sensitive.test(x) && x !== 'key');
      return (
        <div className="xs-leaf" key={k}>
          <Group gap={4}>
            <b>{label}</b>
            <FieldHint field={k} section={p.length === 1 ? 'basic' : p[0]} />
            {tag && (
              <Badge variant="light" size="xs">
                {tag}
              </Badge>
            )}
          </Group>
          <code>{secret ? '••••••' : text || '空'}</code>
          <Group gap={4}>
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={() => {
                msg('');
                choose(p);
                set(text);
              }}
            >
              编辑
            </Button>
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={() => locate(p)}
            >
              定位源码
            </Button>
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={() =>
                navigator.clipboard
                  .writeText(text)
                  .then(() => msg('已复制 ' + k))
                  .catch((e) => msg(String(e)))
              }
            >
              复制
            </Button>
          </Group>
        </div>
      );
    });
  }
  return (
    <div className="xs-visual">
      <Group justify="space-between" gap={6}>
        <b>{name}</b>
        <SegmentedControl
          size="xs"
          data={['流程图', '规则树']}
          value={view}
          onChange={show}
        />
      </Group>
      <small>{source.sourceUrl}</small>
      {error && !path.length && <small>{error}</small>}
      {view === '流程图' ? (
        <>
          <Text size="sm" c="dimmed">
            书源解析流程
          </Text>
          <section>
            <Text size="xs" c="dimmed">
              入口
            </Text>
            {flow([0, 1])}
            {flow([2, 3])}
          </section>
          <section>
            <Text size="xs" c="dimmed">
              阅读流程
            </Text>
            {flow([4, 5, 6])}
          </section>
          <section>
            <Text size="xs" c="dimmed" mb="xs">
              配置统计
            </Text>
            <Group gap={6}>
              {stats.map(({ title, color, total, filled }) => (
                <Badge
                  key={title}
                  variant="light"
                  color={filled ? color : 'gray'}
                >
                  {title} {filled}/{total}
                </Badge>
              ))}
            </Group>
          </section>
        </>
      ) : (
        <div className="xs-tree">{tree(source)}</div>
      )}
      <Modal
        opened={!!path.length}
        title={path.join(' › ')}
        onClose={() => {
          choose([]);
          msg('');
        }}
      >
        <Textarea
          label="字段值"
          autosize
          minRows={3}
          maxRows={16}
          value={value}
          onChange={(e) => set(e.currentTarget.value)}
        />
        <Text c="red" size="xs">
          {error}
        </Text>
        <Button
          mt="sm"
          onClick={() => {
            try {
              const next = structuredClone(source),
                parent = path.slice(0, -1).reduce((o, k) => o[k], next),
                k = path.at(-1)!;
              parent[k] =
                typeof parent[k] === 'string' ? value : JSON.parse(value);
              apply(pretty({ [name]: next }));
              choose([]);
              msg('');
            } catch (e) {
              msg(String(e));
            }
          }}
        >
          应用
        </Button>
      </Modal>
    </div>
  );
}

export function XSFormat({
  code,
  apply,
  locate,
}: {
  code: string;
  apply: (s: string) => void;
  locate: (p: Path, pos?: number) => void;
}) {
  const [preview, set] = useState<{
    title: string;
    original: string;
    items: Issue[];
    next: string;
  }>();
  const [busy, wait] = useState(false);
  async function run(title: string) {
    wait(true);
    try {
      const doc = parseDraft(code);
      if (title === '格式化 JSON' || title === '压缩 JSON') {
        apply(jsonLayout(code, title === '压缩 JSON'));
        return;
      }
      if (
        !object(doc) ||
        Object.keys(doc).length !== 1 ||
        !object(Object.values(doc)[0])
      )
        throw Error('需要一个书源别名和配置对象');
      const source = Object.values(doc)[0] as Dict;
      const items =
        title === '格式化 JS'
          ? await formatScripts(source)
          : inspectSource(source, title === '修复配置');
      set({ title, original: code, items, next: pretty(doc) });
    } catch (e: any) {
      set({
        title,
        original: code,
        items: [{ path: [], message: String(e.message) }],
        next: code,
      });
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="xs-format">
        <Button
          variant="subtle"
          disabled={busy}
          px={4}
          onClick={() => run('格式化 JSON')}
          leftSection={<IconSparkles size={15} />}
        >
          格式化
        </Button>
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button
              disabled={busy}
              variant="subtle"
              aria-label="格式化选项"
              px={3}
            >
              <IconChevronDown size={14} />
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {[
              '格式化 JSON',
              '压缩 JSON',
              '格式化 JS',
              '规范检查',
              '修复配置',
            ].map((t) => (
              <Menu.Item key={t} onClick={() => run(t)}>
                {t}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      </div>
      <Modal
        opened={!!preview}
        onClose={() => set(undefined)}
        title={preview?.title}
        size="lg"
      >
        {preview && (
          <>
            {!preview.items.length && (
              <Text size="sm">
                {preview.title === '格式化 JS'
                  ? '没有需要调整的脚本'
                  : '未发现常规配置问题'}
              </Text>
            )}
            {preview.items.map((i, n) => (
              <div className="xs-diff" key={n}>
                <Group justify="space-between">
                  <b>{i.path.join(' › ')}</b>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    onClick={() => {
                      set(undefined);
                      locate(i.path);
                    }}
                  >
                    定位源码
                  </Button>
                </Group>
                <Text size="sm">{i.message}</Text>
                {i.after !== undefined && (
                  <>
                    <pre>
                      −{' '}
                      {i.before === undefined
                        ? '缺失'
                        : typeof i.before === 'string' &&
                            preview.title === '格式化 JS'
                          ? i.before
                          : pretty(i.before)}
                    </pre>
                    <pre>
                      +{' '}
                      {preview.title === '格式化 JS'
                        ? String(i.after)
                        : pretty(i.after)}
                    </pre>
                  </>
                )}
              </div>
            ))}
            {preview.items.some((i) => i.after !== undefined) && (
              <Button
                mt="md"
                disabled={preview.original !== code}
                onClick={() => {
                  apply(preview.next);
                  set(undefined);
                }}
              >
                应用 {preview.items.filter((i) => i.after !== undefined).length}{' '}
                项修改
              </Button>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
