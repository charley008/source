import { sourceDomain, matchesDomain } from '../../shared/networkDomain';
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Allotment } from 'allotment';
import {
  IconX,
  IconMaximize,
  IconMinimize,
  IconTrash,
  IconEye,
  IconEyeOff,
  IconCopy,
  IconSparkles,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import type { Flow, Update } from '../../shared/traffic';
import {
  report,
  privateKey,
  mask,
  headerLines,
  cleanBody,
} from '../../shared/trafficReport';
import './network-panel.css';

type Row = Flow & { no: number };
let rows: Row[] = [],
  seq = 0;
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function notify() {
  listeners.forEach((fn) => fn());
}
function receive(update: Update) {
  const index = rows.findIndex((r) => r.id === update.id);
  if (index < 0 && !update.start) return;
  const next = rows.slice();
  if (index < 0) next.push({ ...update, no: ++seq } as Row);
  else next[index] = { ...next[index], ...update };
  let total = 0;
  for (let i = next.length - 1; i >= 0; i--) {
    total +=
      (next[i].rendered?.length || 0) +
      (next[i].body?.length || 0) +
      (next[i].payload?.length || 0);
    if ((total > 24_000_000 && i < next.length - 1) || next.length - i > 500) {
      next.splice(0, i + 1);
      break;
    }
  }
  rows = next;
  notify();
}
window.debugApi?.onTraffic?.(receive);
const size = (n?: number) =>
  n === undefined ? '—' : n < 1024 ? n + ' B' : (n / 1024).toFixed(1) + ' KB';
const time = (f: Flow) => (f.ms === undefined ? '等待中' : f.ms + ' ms');
const bad = (f: Flow) =>
  !!f.error ||
  (f.status || 0) >= 400 ||
  !!f.response['x-challenge'] ||
  /超时|失败/.test(f.note || '');
const state = (f: Flow) =>
  f.error
    ? '失败'
    : f.ms === undefined
      ? '请求中'
      : f.status === undefined
        ? '已结束'
        : f.status >= 400
          ? 'HTTP 错误'
          : '已完成';
const filters = ['全部', '文档', 'Fetch/XHR', 'HTTP', '异常', '4xx', '5xx'];
function matches(f: Row, k: string) {
  if (k === '全部') return true;
  if (k === '异常') return bad(f);
  if (k === 'Fetch/XHR') return ['Fetch', 'XHR'].includes(f.kind);
  if (k === '文档') return f.kind === 'Document';
  if (k.endsWith('xx')) return String(f.status).startsWith(k[0]);
  return f.kind === k;
}
function pairs(values: [string, string][]) {
  return values.length ? (
    <dl>
      {values.map(([name, v], i) => (
        <div key={i}>
          <dt>{name}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  ) : (
    <p>无数据</p>
  );
}
function Tabs({
  tabs,
  value,
  select,
}: {
  tabs: string[];
  value: number;
  select: (n: number) => void;
}) {
  return (
    <div className="net-tabs">
      {tabs.map((t, i) => (
        <button key={i} aria-pressed={value === i} onClick={() => select(i)}>
          {t}
        </button>
      ))}
    </div>
  );
}
function Details({
  f,
  reveal,
  close,
}: {
  f: Row;
  reveal: boolean;
  close: () => void;
}) {
  const [req, request] = useState(0),
    [res, response] = useState(0);
  const url = reveal ? f.url : mask(f.url);
  const headers = (obj: Record<string, string>) =>
    Object.entries(obj).map(([k, v]): [string, string] => [
      k,
      reveal ? v : privateKey(k) ? '***' : mask(v),
    ]);
  const params: Array<[string, string]> = [];
  try {
    new URL(url).searchParams.forEach((v, k) =>
      params.push([k, !reveal && privateKey(k) ? '***' : v]),
    );
  } catch {}
  const cookies = (f.request.cookie || '')
    .split(/;\s*/)
    .filter(Boolean)
    .map((s): [string, string] => [
      s.split('=')[0],
      reveal ? s.slice(s.indexOf('=') + 1) : '***',
    ]);
  const raw = (body?: string) =>
    body === undefined ? '' : reveal ? body : mask(body);
  const text = (v?: string) =>
    v === undefined ? '未捕获' : !v ? '（空）' : reveal ? v : cleanBody(v);
  const status = [f.protocol, f.status].filter(Boolean).join(' ');
  return (
    <div className="net-details">
      <section>
        <header>
          <button title="关闭详情" onClick={close}>
            <IconX size={15} />
          </button>
          <Tabs
            tabs={[
              '总览',
              '原始',
              '参数 (' + params.length + ')',
              '请求头 (' + Object.keys(f.request).length + ')',
              '请求体',
              'Cookies (' + cookies.length + ')',
            ]}
            value={req}
            select={request}
          />
        </header>
        <article key={f.id + req}>
          {req === 0 ? (
            <>
              <strong>{f.method}</strong> {url}
              {pairs([
                ['状态', state(f) + ' · ' + (f.status ?? '—')],
                [
                  '开始时间',
                  new Date(f.start).toLocaleTimeString('zh-CN', {
                    hour12: false,
                  }) +
                    '.' +
                    String(f.start % 1000).padStart(3, '0'),
                ],
                ['来源', f.source + ' · ' + f.kind],
                ...(f.timing
                  ? [['WebView', f.timing] as [string, string]]
                  : []),
                ['耗时 / 大小', time(f) + ' / ' + size(f.size)],
                ['代理', f.proxy || '—'],
                ['协议', f.protocol || '—'],
                [
                  '服务器地址',
                  f.ip ? f.ip + (f.port ? ':' + f.port : '') : '—',
                ],
                ['Content-Type', f.response['content-type'] || '—'],
              ])}
            </>
          ) : req === 1 ? (
            <pre>
              {[
                f.method + ' ' + url,
                headerLines(f.request, reveal),
                '',
                raw(f.payload),
              ].join('\n')}
            </pre>
          ) : req === 2 ? (
            pairs(params)
          ) : req === 3 ? (
            pairs(headers(f.request))
          ) : req === 4 ? (
            <pre>{text(f.payload)}</pre>
          ) : (
            pairs(cookies)
          )}
        </article>
      </section>
      <section>
        <header>
          <Tabs
            tabs={[
              '原始',
              '响应头 (' + Object.keys(f.response).length + ')',
              '响应体',
            ]}
            value={res}
            select={response}
          />
          <strong className={bad(f) ? 'net-error' : ''}>{status}</strong>
        </header>
        <article key={f.id + res}>
          {(f.error || f.note || f.response['x-challenge']) && (
            <div className="net-warning">
              {[
                f.error,
                f.note,
                f.response['x-challenge'] &&
                  'x-challenge = ' + f.response['x-challenge'],
              ]
                .filter(Boolean)
                .map((v) => raw(v))
                .join(' · ')}
            </div>
          )}
          {res === 0 ? (
            <pre>
              {[status, headerLines(f.response, reveal), '', raw(f.body)].join(
                '\n',
              )}
            </pre>
          ) : res === 1 ? (
            pairs(headers(f.response))
          ) : (
            <pre>{text(f.body ?? f.rendered)}</pre>
          )}
        </article>
      </section>
    </div>
  );
}
export function NetworkPanel({
  children,
  sourceUrl,
}: {
  children: ReactNode;
  sourceUrl: string;
}) {
  const domain = sourceDomain(sourceUrl);
  const [allHosts, setAllHosts] = useState(false);
  const data = useSyncExternalStore(subscribe, () => rows);
  const [mode, setMode] = useState(0),
    [key, filter] = useState('全部'),
    [query, search] = useState(''),
    [selected, pick] = useState(''),
    [large, expand] = useState(false),
    [visible, reveal] = useState(true);
  useEffect(() => {
    setAllHosts(false);
    search('');
    pick('');
  }, [domain]);
  useEffect(() => {
    const logs = () => setMode(1);
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') expand(false);
    };
    window.addEventListener('show-rule-logs', logs);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('show-rule-logs', logs);
      window.removeEventListener('keydown', esc);
    };
  }, []);
  const list = data.filter(
    (f) =>
      matches(f, key) &&
      (allHosts || matchesDomain(f.url, domain)) &&
      [
        f.method,
        f.url,
        f.status,
        f.source,
        f.kind,
        f.error,
        f.ip,
        f.protocol,
        f.response['content-type'],
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const f = list.find((r) => r.id === selected);
  function copy(assistant: boolean) {
    if (!f) return;
    const detail = report(f);
    if (assistant) {
      expand(false);
      window.dispatchEvent(new CustomEvent('traffic-to-assistant', { detail }));
      notifications.show({
        message:
          '已原样追加到助手输入框，包含已捕获的 Cookie 和授权信息，尚未发送',
      });
    } else
      navigator.clipboard
        .writeText(detail)
        .then(() =>
          notifications.show({
            message: '已复制完整诊断，可能含 Cookie 和授权信息',
          }),
        )
        .catch(() =>
          notifications.show({ message: '无法写入剪贴板', color: 'red' }),
        );
  }
  const table = (
    <div className="net-scroll">
      <table>
        <thead>
          <tr>
            {[
              'ID',
              '方法',
              '网址',
              '状态',
              '类型',
              '来源',
              '远程地址',
              '耗时',
              '大小',
              '协议',
              '开始时间',
              '内容类型',
              '代理',
              '诊断',
            ].map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((r) => {
            const remote = r.ip
              ? (r.ip.includes(':') ? '[' + r.ip + ']' : r.ip) +
                (r.port ? ':' + r.port : '')
              : '—';
            const mime = r.response['content-type']?.split(';')[0] || '—';
            const diag =
              r.error ||
              r.note ||
              r.response['x-challenge'] ||
              (r.status && r.status >= 400 ? 'HTTP ' + r.status : r.timing) ||
              '';
            const summary = visible ? diag : mask(diag);
            const url = visible ? r.url : mask(r.url);
            return (
              <tr
                key={r.id}
                tabIndex={0}
                aria-selected={r === f}
                className={bad(r) ? 'net-error' : ''}
                onClick={() => pick(r.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') pick(r.id);
                }}
              >
                <td>{r.no}</td>
                <td>{r.method}</td>
                <td title={url}>{url}</td>
                <td>{r.status ?? (r.error ? '失败' : '…')}</td>
                <td>{r.kind}</td>
                <td>{r.source}</td>
                <td title={remote}>{remote}</td>
                <td>{time(r)}</td>
                <td>{size(r.size)}</td>
                <td>{r.protocol || '—'}</td>
                <td>
                  {new Date(r.start).toTimeString().slice(0, 8) +
                    '.' +
                    String(r.start % 1000).padStart(3, '0')}
                </td>
                <td title={mime}>{mime}</td>
                <td title={r.proxy}>{r.proxy || '—'}</td>
                <td title={summary}>{summary || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!list.length && (
        <p>
          {data.length
            ? '没有符合条件的请求'
            : '运行书源测试后，点击请求查看详情'}
        </p>
      )}
    </div>
  );
  return (
    <div className={'net-panel' + (large ? ' net-large' : '')}>
      <div className="net-bar">
        <Tabs
          tabs={['网络 (' + list.length + '/' + data.length + ')', '解析日志']}
          value={mode}
          select={setMode}
        />
        {!mode && (
          <>
            <button
              title="清空网络记录"
              onClick={() => {
                rows = [];
                notify();
                pick('');
                reveal(true);
              }}
            >
              <IconTrash size={15} />
            </button>
            {domain && (
              <button
                className="net-domain"
                aria-pressed={!allHosts}
                title={
                  allHosts
                    ? '只看 ' + domain + ' 及其子域名'
                    : '当前只看 ' + domain + ' 及其子域名，点击显示所有域名'
                }
                onClick={() => setAllHosts(!allHosts)}
              >
                {allHosts ? '所有域名' : domain} {allHosts ? '▾' : '×'}
              </button>
            )}
            <input
              type="search"
              placeholder="过滤网址、方法、状态…"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {filters.map((k) => (
              <button
                key={k}
                aria-pressed={key === k}
                onClick={() => filter(k)}
              >
                {k}
              </button>
            ))}
            <span style={{ flex: 1 }} />
            <button
              title={visible ? '隐藏敏感信息' : '显示敏感信息（仅本地查看）'}
              onClick={() => reveal(!visible)}
            >
              {visible ? <IconEye size={16} /> : <IconEyeOff size={16} />}
            </button>
            <button
              title="包含原始 Cookie 和授权信息"
              disabled={!f}
              onClick={() => copy(false)}
            >
              <IconCopy size={14} />
              复制诊断
            </button>
            <button
              title="原样填入助手，包含 Cookie 和授权信息"
              className="net-ai"
              disabled={!f}
              onClick={() => copy(true)}
            >
              <IconSparkles size={15} />
              复制给助手
            </button>
          </>
        )}
        <button
          title={large ? '还原' : '展开调试区'}
          onClick={() => expand(!large)}
        >
          {large ? <IconMinimize size={16} /> : <IconMaximize size={16} />}
        </button>
      </div>
      <div className="net-work" hidden={!!mode}>
        <Allotment>
          <Allotment.Pane minSize={210}>{table}</Allotment.Pane>
          <Allotment.Pane visible={!!f} preferredSize="54%" minSize={350}>
            {f && <Details f={f} reveal={visible} close={() => pick('')} />}
          </Allotment.Pane>
        </Allotment>
      </div>
      <div className="net-work" hidden={!mode}>
        {children}
      </div>
    </div>
  );
}
