import { TestHistoryMenu } from './TestHistoryMenu';
import {
  useBookSourceStore,
  type XSHistoryItem,
} from '../stores/bookSourceStore';
import { testSummary } from '../../shared/xiangseAI';
import { unpack } from '../../shared/filterGroups';
import { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Tabs, SegmentedControl } from '@mantine/core';
import {
  IconPlayerPlay,
  IconBolt,
  IconChevronDown,
  IconChevronRight,
} from '@tabler/icons-react';
import { Button, Group, Text } from '@mantine/core';
import {
  actions,
  Action,
  Dict,
  Page,
  Trace,
  Task,
  categories,
  object,
  options,
  parseDraft,
  pretty,
  redact,
  report,
  sensitive,
} from '../../shared/xiangse';
import { download } from './sourceFiles';

function groups(v: unknown) {
  return unpack(v).groups;
}
function Cover({ url, offline }: { url: string; offline: boolean }) {
  const [failed, fail] = useState(false);
  if (offline || failed || !/^https?:\/\//i.test(url)) {
    return (
      <span className="xs-cover" title={redact(url)}>
        {offline ? '离线' : failed ? '加载失败' : '无封面'}
      </span>
    );
  }
  return (
    <img
      className="xs-cover"
      loading="lazy"
      referrerPolicy="no-referrer"
      src={url}
      alt="封面"
      onError={() => fail(true)}
    />
  );
}
type State = {
  action: Action;
  keyword: string;
  context: string;
  category: number;
  filters: Dict;
  from: number;
  to: number;
  pages: Page[];
  page: number;
  selection?: number;
  scroll?: number;
};
const fresh = (action: Action): State => ({
  action,
  keyword: '',
  context: '{}',
  category: 0,
  filters: {},
  from: 1,
  to: 1,
  pages: [],
  page: 0,
});
const label = (r: Dict) =>
  String(r.title || r.bookName || r.id || r.detailUrl || r.url || '空字段');
const follow: Partial<Record<Action, Action>> = {
  searchBook: 'bookDetail',
  bookWorld: 'bookDetail',
  bookDetail: 'chapterList',
  chapterList: 'chapterContent',
};
function mask(k: string, v: any) {
  return sensitive.test(k) ? '***' : typeof v === 'string' ? redact(v) : v;
}
export function XSPreview({
  summary,
  target,
  verify,
  source,
  id,
  alias,
  revision,
  code,
  locate,
  consoleNode,
}: {
  summary: { current: (() => string) | null };
  target?: string[];
  verify: number;
  consoleNode: HTMLDivElement | null;
  source?: Dict;
  id: string;
  alias: string;
  revision: number;
  code: string;
  locate: (path: string[]) => void;
}) {
  const [s, set] = useState<State>(() =>
    fresh(
      (Object.keys(actions) as Action[]).find((k) => source?.[k]) ||
        'searchBook',
    ),
  );
  const recent = useBookSourceStore((store) => store.xsHistory[id]) ?? [];
  function updateRecent(items: XSHistoryItem[]) {
    useBookSourceStore.setState((store) => ({
      xsHistory: { ...store.xsHistory, [id]: items },
    }));
  }
  function recall(item: XSHistoryItem) {
    const next = fresh(item.action);
    if (item.action === 'searchBook') next.keyword = item.value;
    else if (item.action === 'bookWorld') {
      const index = cats.findIndex(
        (cat) => JSON.stringify(cat) === JSON.stringify(item.category),
      );
      if (index < 0 && item.category?.length) {
        log('该发现分类已不存在');
        return;
      }
      next.category = Math.max(0, index);
      next.filters = item.filters ?? {};
    } else {
      const key = item.action === 'chapterContent' ? 'url' : 'detailUrl';
      next.context = pretty({ [key]: item.value });
    }
    stack([]);
    change(next);
  }
  const [history, stack] = useState<State[]>([]);
  const [status, log] = useState('');
  const [busy, loading] = useState(false);
  const [interval, delay] = useState(500);
  const [unique, toggle] = useState(false);
  const [tab, show] = useState('分页');
  const [trace, inspect] = useState<Trace>();
  const [showConfig, configure] = useState(false);
  const [ctx, expand] = useState(false);
  const generation = useRef(0),
    running = useRef(false),
    preview = useRef<HTMLDivElement>(null);
  const { action, pages } = s;
  const cats = categories(source?.bookWorld);
  const path = action === 'bookWorld' ? cats[s.category] || [] : [];
  let filterGroups: ReturnType<typeof groups> = [];
  try {
    filterGroups = groups(
      options(path.reduce((r, k) => r?.[k], source?.[action]) || {})
        .requestFilters,
    );
  } catch {}
  const chosen = (g: (typeof filterGroups)[number]) =>
    g.items.some((i) => i.value === s.filters[g.key])
      ? s.filters[g.key]
      : g.items[0]?.value;
  const current = pages[s.page];
  useEffect(() => {
    summary.current = () =>
      testSummary(
        [action, ...path],
        path.reduce((r, k) => r?.[k], source?.[action]),
        current,
      );
    return () => {
      summary.current = null;
    };
  });
  const [view, setView] = useState('可视化');
  const total = pages.reduce((n, p) => n + p.rows.length, 0);
  const count = pages.reduce(
    (n, p) => n + p.duplicates.filter(Boolean).length,
    0,
  );
  function stop() {
    generation.current++;
    if (running.current) void window.xsApi.stop();
    running.current = false;
    loading(false);
  }
  useEffect(() => {
    if (pages.length || busy || history.length) {
      stop();
      set((old) => ({ ...old, pages: [], page: 0 }));
      log('草稿已变更 · 上次结果过期');
      stack([]);
      inspect(undefined);
    }
    return () => {
      generation.current++;
      if (running.current) void window.xsApi.stop();
    };
  }, [code]);
  function change(patch: Partial<State>) {
    replayRange.current = undefined;
    stop();
    set({ ...s, pages: [], page: 0, from: 1, to: 1, ...patch });
    log('');
    show('分页');
    inspect(undefined);
  }
  async function run(state = s, replay = false, append = false, auto = false) {
    if (!source) return;
    stop();
    const token = generation.current;
    running.current = true;
    loading(true);
    show('分页');
    inspect(undefined);
    const list = append ? [...state.pages] : [];
    if (
      replay &&
      replayRange.current &&
      state.from === s.from &&
      state.to === s.to &&
      state.from === 1 &&
      state.to === 1 &&
      replayRange.current.from === 1
    ) {
      state = { ...state, to: replayRange.current.to };
    }
    const first = append
      ? (list.at(-1)?.number || 0) + 1
      : Math.max(1, Math.floor(state.from));
    const last = auto
      ? first + 99
      : append
        ? first
        : Math.min(first + 99, Math.max(first, Math.floor(state.to)));
    set({ ...state, pages: [...list], page: Math.max(0, list.length - 1) });
    try {
      const query = parseDraft(state.context);
      if (!object(query)) throw Error('上下文必须为 JSON 对象');
      if (!replay && !append) {
        const action = state.action;
        const item: XSHistoryItem = { action, value: '' };
        if (action === 'searchBook') item.value = state.keyword.trim();
        else if (action === 'bookWorld') {
          item.category = cats[state.category] || [];
          item.filters = state.filters;
          item.value = [
            item.category.join(' / ') || '全部',
            ...Object.values(state.filters),
          ].join(' · ');
        } else {
          item.value = String(
            action === 'chapterContent'
              ? query.url || ''
              : action === 'chapterList'
                ? query.chapterListUrl ||
                  query.tocUrl ||
                  query.detailUrl ||
                  query.url ||
                  ''
                : query.detailUrl || query.url || '',
          );
          if (redact(item.value) !== item.value) item.value = '';
        }
        if (item.value)
          updateRecent(
            [
              item,
              ...recent.filter(
                (old) => old.action !== action || old.value !== item.value,
              ),
            ].slice(0, 20),
          );
      }
      for (let n = first; n <= last; n++) {
        if (generation.current !== token) return;
        log((replay ? '离线回放' : '测试') + ' · 第 ' + n + ' 页');
        const task: Task = {
          id,
          source,
          alias,
          revision,
          query,
          action: state.action,
          keyword: state.keyword,
          page: n,
          replay,
          next: list.at(-1)?.next,
          path: state.action === 'bookWorld' ? path : [],
          filters:
            state.action === 'bookWorld'
              ? Object.fromEntries(filterGroups.map((g) => [g.key, chosen(g)]))
              : {},
        };
        const prev = list.map((p, i) => ({
          ...p,
          raw: '',
          traces: [],
          rows:
            i === list.length - 1
              ? p.rows
              : p.rows.map(({ title, bookName }) => ({ title, bookName })),
        }));
        const page = { ...(await window.xsApi.page(task, prev)) };
        if (generation.current !== token) return;
        list.push(page);
        if (!replay) replayRange.current = { from: list[0].number, to: n };
        if (!page.reason && n === last)
          page.reason =
            last === first + 99
              ? '调试上限 100 页'
              : first === last
                ? '单页完成'
                : '指定范围结束';
        set({ ...state, pages: [...list], page: list.length - 1 });
        log(page.reason || '间隔等待');
        if (!auto && n < last && page.reason === '不足 pageSize')
          page.warning = '不足 pageSize，继续检查指定范围';
        else if (page.reason) {
          if (page.error || page.traces.some((t) => t.warning)) show('日志');
          break;
        }
        await new Promise((r) => setTimeout(r, Math.max(interval, 100)));
      }
    } catch (e) {
      if (generation.current === token) {
        log(String(e));
      }
    } finally {
      if (generation.current === token) {
        running.current = false;
        loading(false);
      }
    }
  }
  useEffect(() => {
    if (!verify) return;
    const state = source?.searchBook
      ? { ...fresh('searchBook'), keyword: s.keyword.trim() || '测试' }
      : { ...s, from: 1, to: 1, pages: [], page: 0 };
    stack([]);
    set(state);
    void run(state);
  }, [verify]);
  useEffect(() => {
    if (!target) return;
    const a = target[0] as Action;
    const category =
      a === 'bookWorld'
        ? Math.max(
            0,
            cats.findIndex(
              (x) => JSON.stringify(x) === JSON.stringify(target.slice(1)),
            ),
          )
        : 0;
    stack([]);
    if (s.action !== a || category !== s.category)
      change({ ...fresh(a), category });
    show('响应');
    log('请在规则测试器确认参数，点击测试');
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          '.xs-test-input input,.xs-test-input select',
        )
        ?.focus(),
    );
  }, [target]);
  function jump(row: Dict, index: number) {
    replayRange.current = undefined;
    const next = follow[action];
    if (!next || busy) return;
    const context = { ...parseDraft(s.context), ...row };
    if (action === 'bookDetail' && !context.detailUrl)
      context.detailUrl =
        parseDraft(s.context).detailUrl || current.request.final;
    if (action === 'chapterList' && !row.url) delete context.url;

    stack([
      ...history,
      { ...s, selection: index, scroll: preview.current?.scrollTop },
    ]);
    const state = { ...fresh(next), context: pretty(context) };
    expand(false);
    if (preview.current) preview.current.scrollTop = 0;
    run(state);
  }
  function back() {
    replayRange.current = undefined;
    const old = history.at(-1)!;
    stop();
    set(old);
    stack(history.slice(0, -1));
    log('');
    show('分页');
    inspect(undefined);
    requestAnimationFrame(() => {
      if (preview.current) preview.current.scrollTop = old.scroll || 0;
    });
  }
  function field(t: Trace) {
    inspect(t);
    show('字段');
    locate([action, ...path, t.key]);
  }
  function select(i: number) {
    set({ ...s, page: i });
    inspect(undefined);
    show('请求');
    if (preview.current) preview.current.scrollTop = 0;
  }
  const rows = pages
    .flatMap((p, pi) => p.rows.map((row, i) => ({ row, i, p, pi })))
    .filter((x) => !unique || !x.p.duplicates[x.i]);
  const replayRange = useRef<{ from: number; to: number } | undefined>(
    undefined,
  );
  const urlKey =
    action === 'bookDetail' || action === 'chapterList' ? 'detailUrl' : 'url';
  let url = '';
  try {
    url = parseDraft(s.context)?.[urlKey] || '';
  } catch {}
  return (
    <>
      <div className="xcol">
        <Group className="xsbar" justify="space-between">
          <b>规则测试器</b>
          {history.length > 0 && (
            <Button size="compact-xs" variant="default" onClick={back}>
              返回
            </Button>
          )}
        </Group>
        <div
          className="xscroll"
          style={{ height: 'auto', flex: '0 1 auto', maxHeight: '65%' }}
        >
          <SegmentedControl
            fullWidth
            size="xs"
            value={action}
            data={Object.entries(actions).map(([value, label]) => ({
              value,
              label,
            }))}
            onChange={(k) => {
              stack([]);
              change(fresh(k as Action));
            }}
          />
          <Group className="xs-test-input" wrap="nowrap" gap={8} my={5}>
            <div style={{ flex: 1, minWidth: 0 }}>
              {action === 'searchBook' ? (
                <input
                  className="wide"
                  placeholder="搜索书名"
                  value={s.keyword}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') run();
                  }}
                  onChange={(e) => change({ keyword: e.target.value })}
                />
              ) : action === 'bookWorld' ? (
                <Group gap={5} my={6}>
                  {cats.length > 0 && (
                    <select
                      value={s.category}
                      onChange={(e) =>
                        change({ category: +e.target.value, filters: {} })
                      }
                    >
                      {cats.map((x, i) => (
                        <option key={i} value={i}>
                          {x.join(' / ') || '全部'}
                        </option>
                      ))}
                    </select>
                  )}
                  {filterGroups.map((g) => (
                    <select
                      key={g.key}
                      aria-label={g.key}
                      title={g.key}
                      value={String(chosen(g))}
                      onChange={(e) =>
                        change({
                          filters: {
                            ...s.filters,
                            [g.key]: g.items[e.target.selectedIndex].value,
                          },
                        })
                      }
                    >
                      {g.items.map((it) => (
                        <option key={String(it.value)} value={String(it.value)}>
                          {String(it.title)}
                        </option>
                      ))}
                    </select>
                  ))}
                </Group>
              ) : (
                <input
                  className="wide"
                  value={url}
                  placeholder={'单测地址 · ' + urlKey}
                  onChange={(e) => {
                    let q = {};
                    try {
                      q = parseDraft(s.context);
                    } catch {}
                    change({
                      context: pretty({ ...q, [urlKey]: e.target.value }),
                    });
                  }}
                />
              )}
            </div>
            <TestHistoryMenu
              items={recent}
              label={(item) => actions[item.action] + ' · ' + item.value}
              scope="当前香色书源"
              select={recall}
              update={updateRecent}
            />
            <Button
              size="sm"
              color="green.9"
              leftSection={<IconPlayerPlay size={16} />}
              disabled={!source}
              onClick={() => run()}
            >
              测试
            </Button>
          </Group>
          <Button
            variant="subtle"
            size="xs"
            fullWidth
            justify="space-between"
            rightSection={
              showConfig ? (
                <IconChevronDown size={16} />
              ) : (
                <IconChevronRight size={16} />
              )
            }
            leftSection={<IconBolt size={16} />}
            onClick={() => configure(!showConfig)}
          >
            请求配置
          </Button>
          {showConfig && (
            <>
              <Group gap={5}>
                <button className="link" onClick={() => expand(!ctx)}>
                  上下文 {ctx ? '−' : '+'}
                </button>
                从
                <input
                  aria-label="起始页"
                  type="number"
                  min={1}
                  value={s.from || ''}
                  onChange={(e) => set({ ...s, from: +e.target.value })}
                />
                到
                <input
                  aria-label="结束页"
                  type="number"
                  min={1}
                  value={s.to || ''}
                  onChange={(e) => set({ ...s, to: +e.target.value })}
                />
                间隔
                <input
                  aria-label="间隔"
                  type="number"
                  min={100}
                  step={100}
                  value={interval}
                  onChange={(e) => delay(+e.target.value)}
                />
                ms
              </Group>
              {ctx && (
                <textarea
                  className="wide"
                  rows={5}
                  value={s.context}
                  onChange={(e) => change({ context: e.target.value })}
                />
              )}
            </>
          )}
          <Group mt={7} gap={4}>
            <Button
              size="compact-xs"
              variant="light"
              disabled={!source}
              onClick={() => run(s, true)}
            >
              用上次响应重跑
            </Button>
            <Button
              size="compact-xs"
              variant="light"
              disabled={!current || busy}
              onClick={() => run(s, false, true)}
            >
              下一页
            </Button>
            <Button
              size="compact-xs"
              variant="light"
              disabled={!source}
              onClick={() => run(s, false, false, true)}
            >
              连续 ≤100
            </Button>
            <Button
              size="compact-xs"
              color="red"
              variant="light"
              disabled={!busy}
              onClick={() => {
                stop();
                log('用户取消 · 缓存已清空');
              }}
            >
              停止
            </Button>
          </Group>
        </div>
        <div className="summary">
          <b>响应结果</b>　{source ? status : 'JSON 无效 · 已阻止测试'}
          {total > 0 && ' · '}
          {total > 0 && (
            <>
              　原始 {total} · 唯一 {total - count}{' '}
              <button className="link" onClick={() => toggle(!unique)}>
                {unique ? '看原始' : '去重'}
              </button>
            </>
          )}
        </div>
        <Group
          justify="space-between"
          px="sm"
          style={{ borderBottom: '1px solid var(--line)' }}
          gap={4}
        >
          <Tabs
            value={view}
            onChange={(v) => {
              if (v) setView(v);
              if (preview.current) preview.current.scrollTop = 0;
            }}
          >
            <Tabs.List>
              {['可视化', '解析结果', '原始响应'].map((v) => (
                <Tabs.Tab key={v} value={v}>
                  {v}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs>
          {current && (
            <Text size="xs" c={current.error ? 'red' : 'green'}>
              {current.request.replay ? '回放' : '联网'} ·{' '}
              {current.request.transport || current.request.method || '—'} ·{' '}
              {current.request.status || '—'} · {current.ms} ms
            </Text>
          )}
        </Group>
        <div className="xscroll" ref={preview} style={{ flex: 1 }}>
          {current?.error && (
            <button
              className="notice error"
              onClick={() => {
                const t = current.traces.at(-1);
                if (t) field(t);
                else locate([action, ...path, 'requestInfo']);
              }}
            >
              {current.error}
            </button>
          )}
          {!pages.length && (
            <div className="muted">
              使用当前草稿测试。默认仅请求第一页，点选结果可继续调试。
              <br />
              连续测试会在整页重复、请求循环或规则末页暂停。
            </div>
          )}
          {view === '原始响应' ? (
            current && (
              <>
                {pages.length > 1 && (
                  <select
                    aria-label="响应页"
                    value={s.page}
                    onChange={(e) => select(Number(e.target.value))}
                  >
                    {pages.map((p, i) => (
                      <option key={i} value={i}>
                        第 {p.number} 页
                      </option>
                    ))}
                  </select>
                )}
                <pre style={{ whiteSpace: 'pre-wrap' }}>
                  {current.raw || '无响应内容'}
                </pre>
              </>
            )
          ) : !rows.length ? (
            current &&
            !current.error && (
              <Text c="dimmed">未解析到数据，请检查原始响应和字段追踪。</Text>
            )
          ) : view === '解析结果' ? (
            rows.map(({ row, p, i, pi }) => (
              <div key={pi + '-' + i}>
                {Object.entries(row).map(([key, value]) => {
                  const t = p.traces.find(
                    (x) => x.index === i && x.key === key,
                  );
                  const text =
                    typeof value === 'object'
                      ? JSON.stringify(value, mask, 2)
                      : String(mask(key, value) ?? '');
                  return (
                    <button
                      className="entry xs-field"
                      key={key}
                      title={t ? '查看字段追踪' : key}
                      onClick={() => {
                        select(pi);
                        if (t) field(t);
                      }}
                    >
                      <strong>
                        [{pages.length > 1 ? p.number + ' · ' : ''}
                        {i + 1}] {key}
                      </strong>{' '}
                      {sensitive.test(key) ? '***' : text || '空'}
                    </button>
                  );
                })}
              </div>
            ))
          ) : action === 'chapterContent' ? (
            <div className="novel">
              {rows
                .filter((x) => !x.p.duplicates[x.i])
                .map((x) => x.row.content)
                .join('\n\n')}
            </div>
          ) : (
            <>
              <Text size="sm" fw={600} p="xs">
                {{
                  searchBook: '搜索结果',
                  bookWorld: '发现结果',
                  bookDetail: '书籍详情',
                  chapterList: '章节目录',
                }[action] || '响应结果'}
                （{rows.length}）
              </Text>
              {rows.map(({ row, i, p, pi }) => (
                <div
                  className="result"
                  key={pi + '-' + i}
                  aria-current={s.selection === i && s.page === pi}
                >
                  <button className="entry" onClick={() => jump(row, i)}>
                    {['searchBook', 'bookWorld', 'bookDetail'].includes(
                      action,
                    ) && (
                      <Cover
                        key={String(row.cover)}
                        url={String(row.cover || '')}
                        offline={p.request.replay}
                      />
                    )}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <small>
                        第 {p.number} 页 · {i + 1}{' '}
                        {p.duplicates[i]
                          ? ' · 重复自第 ' + p.duplicates[i] + ' 页'
                          : ''}
                      </small>
                      <b>{label(row)}</b> {String(row.author || '')}
                      <small>
                        {redact(String(row.detailUrl || row.url || ''))}
                      </small>
                      {action === 'bookDetail' && (
                        <>
                          <p>{String(row.desc || '')}</p>
                          {String(row.lastChapterTitle || '')}　
                          <strong>查看目录 ›</strong>
                        </>
                      )}
                    </span>
                  </button>
                  <button
                    className="link"
                    onClick={() => {
                      select(pi);
                      const t =
                        p.traces.find((x) => x.index === i && x.warning) ||
                        p.traces.find((x) => x.index === i && x.key !== 'list');
                      if (t) field(t);
                    }}
                  >
                    字段追踪
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      {consoleNode &&
        createPortal(
          <div className="xcol">
            <Group className="xsbar" gap={4}>
              <b>调试日志</b>
              <Text c="brand" size="xs" mr="sm">
                香色
              </Text>
              {['分页', '日志', '请求', '响应', '字段', '原生'].map((x) => (
                <Button
                  key={x}
                  size="compact-xs"
                  variant={tab === x ? 'light' : 'subtle'}
                  onClick={() => show(x)}
                >
                  {x}
                </Button>
              ))}
              <button
                className="link"
                onClick={() => {
                  stop();
                  window.xsApi.stop();
                  log('已清空缓存及临时 Cookie');
                }}
              >
                清缓存
              </button>
              <button
                className="link"
                disabled={!pages.length}
                onClick={() =>
                  download(report(pages), '调试报告.json')
                    .then(log)
                    .catch((e) => log(String(e)))
                }
              >
                脱敏报告
              </button>
            </Group>
            <div className="xscroll" style={{ flex: 1 }}>
              {tab === '分页'
                ? pages.map((p, i) => (
                    <button
                      key={i}
                      className="entry"
                      aria-current={s.page === i}
                      onClick={() => select(i)}
                    >
                      <b>
                        第 {p.number} 页　{p.rows.length} 条　新增{' '}
                        {p.duplicates.filter((x) => !x).length}　重复{' '}
                        {p.duplicates.filter(Boolean).length}
                      </b>
                      <small>
                        {p.reason} {p.warning} · {p.ms} ms
                      </small>
                      <small>
                        {p.request.title} {p.request.status}
                      </small>
                      <small>
                        {p.request.method} {p.request.url} {p.request.params}
                      </small>
                      {p.request.final && p.request.final !== p.request.url && (
                        <small>最终地址 {p.request.final}</small>
                      )}
                      {p.duplicates.some(Boolean) && (
                        <small>
                          首次出现于第{' '}
                          {Array.from(
                            new Set(p.duplicates.filter(Boolean)),
                          ).join('、')}{' '}
                          页
                        </small>
                      )}
                      {p.rows.length > 0 && (
                        <small>
                          {label(p.rows[0])} → {label(p.rows.at(-1)!)}
                        </small>
                      )}
                    </button>
                  ))
                : current && (
                    <>
                      <select
                        value={s.page}
                        onChange={(e) => {
                          set({ ...s, page: +e.target.value });
                          inspect(undefined);
                        }}
                      >
                        {pages.map((p, i) => (
                          <option key={i} value={i}>
                            第 {p.number} 页
                          </option>
                        ))}
                      </select>
                      {tab === '日志' ? (
                        <div>
                          {pages.map((p, i) => {
                            const issues = p.traces.filter((t) => t.warning);
                            const counts = new Map<string, number>();
                            for (const t of p.traces)
                              counts.set(
                                t.key,
                                (counts.get(t.key) || 0) + t.count,
                              );
                            return (
                              <section key={i}>
                                <button
                                  className="entry"
                                  onClick={() => select(i)}
                                >
                                  <b>
                                    第 {p.number} 页 · {p.request.action} ·{' '}
                                    {p.request.replay ? '回放' : '联网'} ·{' '}
                                    {p.ms} ms
                                  </b>
                                  <small>
                                    {p.request.method} {p.request.url}{' '}
                                    {p.request.params}
                                  </small>
                                  {p.request.redirects?.map(
                                    (r: any, j: number) => (
                                      <small key={j}>
                                        {r.status} → {r.to}
                                      </small>
                                    ),
                                  )}
                                  <small>
                                    HTTP {p.request.status || '—'} ·{' '}
                                    {p.request.encoding} ·{' '}
                                    {p.request.length ?? 0} 字符 ·{' '}
                                    {p.request.title}
                                  </small>
                                  <small>
                                    {p.reason} · {p.rows.length} 条 ·{' '}
                                    {issues.length} 个字段警告
                                  </small>
                                </button>
                                {p.error && (
                                  <button
                                    className="notice error"
                                    onClick={() => {
                                      set({ ...s, page: i });
                                      show('响应');
                                    }}
                                  >
                                    {p.error}
                                  </button>
                                )}
                                {p.warning && <p>{p.warning}</p>}
                                {Array.from(counts, ([k, v]) => (
                                  <button
                                    className="link"
                                    key={k}
                                    onClick={() => {
                                      set({ ...s, page: i });
                                      field(p.traces.find((t) => t.key === k)!);
                                    }}
                                  >
                                    {k} × {v}
                                  </button>
                                ))}
                                {issues.map((t, j) => (
                                  <button
                                    key={j}
                                    className="entry"
                                    onClick={() => {
                                      set({ ...s, page: i });
                                      field(t);
                                    }}
                                  >
                                    ⚠ {redact(t.warning!)} · {t.method} · 命中{' '}
                                    {t.count}
                                  </button>
                                ))}
                              </section>
                            );
                          })}
                        </div>
                      ) : tab === '字段' ? (
                        <>
                          {trace && (
                            <pre>
                              {[alias, action, ...path, trace.key].join('.')}{' '}
                              {'\n'}
                              {JSON.stringify(
                                sensitive.test(trace.key)
                                  ? {
                                      ...trace,
                                      value: '***',
                                      node: '***',
                                      before: '***',
                                      rule: '***',
                                    }
                                  : trace,
                                mask,
                                2,
                              )}
                            </pre>
                          )}
                          {current.traces
                            .filter(
                              (t) =>
                                !trace ||
                                trace.index === t.index ||
                                t.key === 'list',
                            )
                            .slice(0, 500)
                            .map((t, i) => (
                              <button
                                className="entry"
                                key={i}
                                onClick={() => field(t)}
                              >
                                {t.index + 1} · {t.key}　命中 {t.count}{' '}
                                {t.warning || ''}
                              </button>
                            ))}
                          {trace && (
                            <button
                              className="link"
                              onClick={() => inspect(undefined)}
                            >
                              全部字段
                            </button>
                          )}
                        </>
                      ) : (
                        <pre>
                          {tab === '响应'
                            ? current.raw
                            : tab === '原生'
                              ? JSON.stringify(current.rows, mask, 2)
                              : JSON.stringify(
                                  {
                                    ...current.request,
                                    nextRaw: current.nextRaw,
                                    next: current.next,
                                    ids: current.ids,
                                    firstSeen: current.duplicates,
                                  },
                                  mask,
                                  2,
                                )}
                        </pre>
                      )}
                    </>
                  )}
              {!pages.length && (
                <Text size="xs" c="dimmed">
                  逐页记录请求、首尾条目、重复来源和结束原因。点页码查看详情。
                </Text>
              )}
            </div>
          </div>,
          consoleNode,
        )}
    </>
  );
}
