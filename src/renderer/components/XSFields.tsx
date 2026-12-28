import { XSVisual } from './XSVisual';
import { FieldHint } from './FieldHint';
import { FilterEditor } from './FilterEditor';
import { useState } from 'react';
import {
  Badge,
  Button,
  Group,
  Modal,
  NativeSelect,
  SegmentedControl,
  Textarea,
  TextInput,
} from '@mantine/core';
import {
  IconCode,
  IconTable,
  IconGitBranch,
  IconChevronRight,
} from '@tabler/icons-react';
import {
  Dict,
  object,
  pretty,
  filterBinding,
  writeFilters,
} from '../../shared/xiangse';

const base: Dict = {
  sourceName: '名称',
  sourceUrl: 'host',
  weight: '权重',
  sourceType: '类型',
  desc: '备注',
  loginUrl: '登录 URL',
  httpHeaders: 'httpHeaders',
};
const common: Dict = {
  searchBook: '书籍搜索',
  bookDetail: '书籍详情',
  chapterList: '章节列表',
  chapterContent: '章节内容',
  bookWorld: '书籍分类',
};
const extra: Dict = {
  searchShudan: '书单搜索',
  shudanList: '书单分组',
  shudanDetail: '书单详情',
  bookComment: '书本评论',
};
const types: Dict = {
  text: '文本 / 小说',
  comic: '漫画',
  audio: '音频',
  video: '视频',
};
const labels: Dict = {
  ...common,
  ...extra,
  host: '站点地址',
  parserID: '解析器',
  responseFormatType: '响应格式',
  requestInfo: '请求信息',
  category: '类别',
  requestParamsEncode: '请求参数编码方式',
  responseEncode: '响应编码方式',
  responseEncoding: '响应编码方式',
  success: 'success 规则',
  JSParser: 'JS 手动解析',
  jsParser: 'JS 手动解析',
  chapterListUrl: '目录地址',
  requestFilters: '筛选条件',
  list: '列表',
  bookName: '书名',
  author: '作者',
  cover: '图标',
  detailUrl: '书本详情页地址',
  desc: '简介',
  title: '章节名',
  url: '章节地址',
  content: '正文',
  nextPageUrl: '下一页',
  moreKeys: '扩展配置',
  enable: '启用',
  validConfig: '有效性配置',
  lastChapterTitle: '最后一章标题',
  wordCount: '字数',
  status: '状态',
  cat: '类别',
};
const books =
  'bookName author cover desc cat status wordCount lastChapterTitle detailUrl';
const fields: Dict = {
  searchBook: 'list ' + books,
  bookWorld: 'list ' + books,
  bookDetail: books + ' chapterListUrl',
  chapterList: 'list title url',
  chapterContent: 'content',
};
const encodings = ['utf-8', 'gbk', 'gb18030', 'big5'];
const choices: Record<string, string[]> = {
  parserID: ['DOM', 'JSON', 'XPath', 'JSONPath', 'WebView'],
  responseFormatType: ['html', 'json'],
  requestParamsEncode: encodings,
  responseEncode: encodings,
  responseEncoding: encodings,
};
const modes = [
  ['text', '文本', IconCode],
  ['table', '表格', IconTable],
  ['visual', '可视化', IconGitBranch],
] as const;
export function XSEditorBar({
  mode,
  switchTo,
  format,
  valid,
}: {
  mode: string;
  switchTo: (v: string) => void;
  format: React.ReactNode;
  valid: boolean;
}) {
  return (
    <div className="xs-editbar">
      <SegmentedControl
        fullWidth
        size="sm"
        value={mode}
        onChange={switchTo}
        data={modes.map(([value, title, Icon]) => ({
          value,
          disabled: !valid && value !== 'text',
          label: (
            <Group justify="center" wrap="nowrap" gap={6}>
              <Icon size={16} />
              {title}
            </Group>
          ),
        }))}
      />
      {format}
    </div>
  );
}

export function XSFields({
  source,
  name,
  visual,
  test,
  apply,
  locate,
}: {
  source: Dict;
  name: string;
  visual: boolean;
  test: (path: string[]) => void;
  apply: (text: string) => void;
  locate: (path: string[]) => void;
}) {
  const [filtersOpen, showFilters] = useState(false);
  const [path, go] = useState<string[]>([]);
  const [other, setOther] = useState(false);
  const tabs: Dict = {
    basic: '基本',
    searchBook: '搜索',
    bookWorld: '发现',
    bookDetail: '详情',
    chapterList: '目录',
    chapterContent: '正文',
    other: '其他',
  };
  const active = path[0] || (other ? 'other' : 'basic');
  const [editing, edit] = useState<{
    key: string;
    add?: boolean;
  } | null>(null);
  const [value, input] = useState(''),
    [error, fail] = useState(''),
    [key, setKey] = useState('');
  const current = path.reduce((o, k) => o[k], source);
  const root = !path.length;
  const world =
    path[0] === 'bookWorld' &&
    !current.actionID &&
    !current.list &&
    !current.requestInfo;
  const action = path[0];
  const rule =
    !world &&
    Object.hasOwn(fields, action) &&
    (path.length === 1 ||
      (action === 'bookWorld' &&
        !!(current.actionID || current.requestInfo || current.list)));
  const response = rule
    ? fields[action]
        .split(' ')
        .map((k: string) =>
          k === 'cat' && 'category' in current && !('cat' in current)
            ? 'category'
            : k,
        )
    : [];
  const more = [
    'requestParamsEncode',
    'responseEncoding' in current && !('responseEncode' in current)
      ? 'responseEncoding'
      : 'responseEncode',
    'parserID',
    'responseFormatType',
    'success',
    'jsParser' in current ? 'jsParser' : 'JSParser',
    'moreKeys',
    'nextPageUrl',
    'host',
    'httpHeaders',
    'validConfig',
  ];
  const request =
    action === 'bookWorld'
      ? ['requestInfo', 'requestFilters']
      : ['requestInfo'];
  function selectField(k: string) {
    const fallback =
      k === 'parserID'
        ? 'DOM'
        : k === 'responseFormatType'
          ? /json/i.test(current.parserID)
            ? 'json'
            : 'html'
          : 'utf-8';
    const value = current[k] || fallback;
    return (
      <label key={k} className="xs-option">
        <span>
          {labels[k]}
          <FieldHint field={k} section={action} />
          <small>{k}</small>
        </span>
        <select
          aria-label={labels[k]}
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            const next = structuredClone(source);
            const target = path.reduce((o, k) => o[k], next);
            target.actionID = action;
            target[k] = v;
            if (k === 'parserID')
              target.responseFormatType = /json/i.test(v) ? 'json' : 'html';
            if (
              k === 'responseFormatType' &&
              current.parserID !== 'WebView' &&
              /json/i.test(current.parserID) !== (v === 'json')
            )
              target.parserID = v === 'json' ? 'JSON' : 'DOM';
            apply(pretty({ [name]: next }));
          }}
        >
          {Array.from(new Set([...choices[k], value])).map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </label>
    );
  }
  let binding: ReturnType<typeof filterBinding> | undefined,
    filterError = '';
  if (rule)
    try {
      binding = filterBinding(current);
    } catch (e) {
      filterError = String(e);
    }
  const read = (k: string) =>
    rule && k === 'requestFilters' ? binding?.value : current[k];
  const old = editing && !editing.add ? read(editing.key) : undefined;
  const json =
    old !== undefined
      ? typeof old !== 'string'
      : editing?.add ||
        (root && Object.hasOwn(common, key)) ||
        key === 'httpHeaders';
  function open(k: string, add = false) {
    if (root && !add && Object.hasOwn(common, k) && current[k] === undefined) {
      const config =
        k === 'bookWorld'
          ? {}
          : {
              actionID: k,
              parserID: 'DOM',
              responseFormatType: 'html',
              validConfig: '',
            };
      apply(pretty({ [name]: { ...source, [k]: config } }));
      go([k]);
      return;
    }
    if (rule && k === 'requestFilters' && filterError) {
      open('moreKeys');
      return;
    }
    if (rule && k === 'requestFilters' && !add) {
      showFilters(true);
      return;
    }
    const v = add ? undefined : read(k);
    const initial = add
      ? world
        ? pretty({
            actionID: 'bookWorld',
            validConfig: '',
            parserID: 'DOM',
            requestInfo: '',
            list: '',
          })
        : ''
      : root && k === 'sourceType'
        ? 'text'
        : root && Object.hasOwn(common, k)
          ? pretty(
              k === 'bookWorld'
                ? {}
                : { actionID: k, parserID: 'DOM', responseFormatType: 'html' },
            )
          : k === 'httpHeaders'
            ? '{}'
            : '';
    setKey(k);
    input(v === undefined ? initial : typeof v === 'string' ? v : pretty(v));
    fail('');
    edit({ key: k, add });
  }
  function commit() {
    try {
      if (!key.trim()) throw Error('请填写字段名');
      if (editing?.add && Object.hasOwn(current, key))
        throw Error('字段已存在');
      if (
        editing?.add &&
        (key === 'actionID' || (rule && Object.hasOwn(choices, key)))
      )
        throw Error('请使用预设配置项');
      const next = structuredClone(source);
      const target = path.reduce((o, k) => o[k], next);
      {
        const v = json ? JSON.parse(value) : value;
        if (world && editing?.add && !object(v))
          throw Error('分类需要 JSON 对象');
        if (root && Object.hasOwn(common, key) && !object(v))
          throw Error('动作配置需要 JSON 对象');
        if (
          key === 'httpHeaders' &&
          value.trim() &&
          !value.trim().startsWith('@js:') &&
          !object(typeof v === 'string' ? JSON.parse(v) : v)
        )
          throw Error('请求头需要 JSON 对象');
        if (rule && key === 'requestFilters') {
          if (editing?.add && binding?.value !== undefined)
            throw Error('筛选条件已存在，请从筛选条件行编辑');
          const filters =
            typeof v === 'string' &&
            old === undefined &&
            /^[{\[]/.test(v.trim())
              ? JSON.parse(v)
              : v;
          if (
            typeof filters !== 'string' &&
            !object(filters) &&
            !Array.isArray(filters)
          )
            throw Error('筛选条件应为文本、对象或数组');
          writeFilters(target, filters);
          apply(pretty({ [name]: next }));
          edit(null);
          return;
        }
        if (rule) target.actionID = action;
        if (root && Object.hasOwn(common, key) && key !== 'bookWorld')
          v.actionID = key;
        if (
          (world || (root && key === 'bookWorld')) &&
          object(v) &&
          (v.actionID || v.list || v.requestInfo)
        )
          v.actionID = 'bookWorld';
        if (
          key === 'moreKeys' &&
          value.trim() &&
          !object(typeof v === 'string' ? JSON.parse(v) : v)
        )
          throw Error('moreKeys 需要 JSON 对象');
        Object.defineProperty(target, key, {
          value: v,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      apply(pretty({ [name]: next }));
      edit(null);
    } catch (e) {
      fail(String(e));
    }
  }
  function row(k: string) {
    if (k === 'actionID') return null;
    if (rule && Object.hasOwn(choices, k)) return selectField(k);
    const v = read(k),
      group = root && (Object.hasOwn(common, k) || Object.hasOwn(extra, k));
    const title =
      root && Object.hasOwn(base, k)
        ? base[k]
        : Object.hasOwn(labels, k)
          ? labels[k]
          : k;
    const display = group
      ? object(v) && Object.keys(v).length
        ? '已配置'
        : '未配置'
      : object(v)
        ? Object.keys(v).length + ' 项'
        : Array.isArray(v)
          ? v.length + ' 项'
          : root && k === 'sourceType'
            ? types[v] || v
            : String(v ?? '');
    return (
      <button
        type="button"
        className="xs-field"
        data-key={k}
        data-child={
          rule && response.includes(k) && response[0] === 'list' && k !== 'list'
        }
        key={k}
        onClick={() =>
          object(v) &&
          ![
            'httpHeaders',
            'moreKeys',
            'requestInfo',
            'requestFilters',
          ].includes(k)
            ? go([...path, k])
            : open(k)
        }
        title={k + ' · ' + display}
      >
        <span>
          <span>{title}</span>
          <FieldHint
            field={k}
            section={
              root ? 'basic' : world ? 'category' : rule ? action : 'extra'
            }
          />
          {title !== k && (
            <small>
              {k === 'requestFilters' && binding?.nested
                ? 'moreKeys.requestFilters'
                : k}
            </small>
          )}
        </span>
        <span>
          {group ? (
            <Badge
              color={display === '已配置' ? 'brand' : 'gray'}
              variant="light"
            >
              {display}
            </Badge>
          ) : (
            (k === 'validConfig' && v === ''
              ? '空'
              : k === 'validConfig' && v === undefined
                ? '缺失 · 保存时补空'
                : k === 'requestFilters' && filterError
                  ? 'moreKeys 格式错误'
                  : display) ||
            (['success', 'JSParser', 'jsParser'].includes(k)
              ? '默认不使用'
              : k === 'desc' && root
                ? '20 个字符以内'
                : '未填写')
          )}
        </span>
        <IconChevronRight size={15} />
      </button>
    );
  }
  const others = Object.keys(source).filter(
    (k) => ![base, common, extra].some((g) => Object.hasOwn(g, k)),
  );

  return (
    <>
      {!visual && (
        <>
          <Group px="sm" py={7} wrap="nowrap">
            <Badge variant="light" style={{ flexShrink: 0 }}>
              香色书源
            </Badge>
            <span
              style={{
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                color: 'var(--mantine-color-dimmed)',
              }}
            >
              {name}
            </span>
          </Group>
          <div className="xs-tabs">
            {Object.entries(tabs).map(([k, t]) => (
              <button
                key={k}
                aria-pressed={active === k}
                onClick={() => {
                  if (k === 'basic' || k === 'other') {
                    go([]);
                    setOther(k === 'other');
                  } else if (object(source[k])) {
                    setOther(false);
                    go([k]);
                  } else open(k);
                }}
              >
                {t}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="xs-fields" key={active + JSON.stringify(path)}>
        {root ? (
          visual ? (
            <XSVisual
              source={source}
              name={name}
              open={(k) => (object(source[k]) ? go([k]) : open(k))}
              apply={apply}
              locate={locate}
            />
          ) : (
            <>
              {!other && (
                <>
                  <h4>基础信息</h4>
                  {Object.keys(base).map((k) => row(k))}
                </>
              )}
              {other && (
                <>
                  <h4>更多配置</h4>
                  {Object.keys(extra)
                    .filter((k) => Object.hasOwn(source, k))
                    .map((k) => row(k))}
                  {others.map((k) => row(k))}
                  <small>
                    书单、评论等扩展规则按原始字段保留。可添加自定义 JSON 字段。
                  </small>
                </>
              )}
            </>
          )
        ) : (
          <>
            <Group justify="space-between">
              <Button
                size="xs"
                variant="subtle"
                onClick={() => go(path.slice(0, -1))}
              >
                ‹ 返回
              </Button>
              <Button variant="subtle" size="xs" onClick={() => locate(path)}>
                定位源码
              </Button>
            </Group>
            {(!rule || action === 'bookWorld') && (
              <h4>
                {[common[path[0]] || path[0], ...path.slice(1)].join(' / ')}
              </h4>
            )}
            {rule ? (
              <>
                {action === 'bookWorld' && <h4>请求信息</h4>}
                {request.map((k) => row(k))}
                <h4>响应规则</h4>
                <small>多条规则可用双竖线连接，例如 A || B</small>
                {response.map((k: string) => row(k))}
                <h4>更多配置</h4>
                {more.map((k) => row(k))}
                {Object.keys(current)
                  .filter(
                    (k) =>
                      !['actionID', ...request, ...response, ...more].includes(
                        k,
                      ),
                  )
                  .map((k) => row(k))}
                <small>
                  success 和 JS 手动解析仅保留配置，桌面端不执行旧回调。
                </small>
                <h4>测试</h4>
                <Button size="xs" variant="light" onClick={() => test(path)}>
                  测试请求响应
                </Button>{' '}
                <RegexTest />
              </>
            ) : (
              Object.keys(current).map((k) => row(k))
            )}
          </>
        )}
        {!(visual && root) && (
          <Button
            mt="sm"
            size="xs"
            variant="light"
            onClick={() => open('', true)}
          >
            ＋ {world ? '添加分类' : '添加字段'}
          </Button>
        )}
        {filtersOpen && binding && (
          <FilterEditor
            binding={binding}
            close={() => showFilters(false)}
            apply={(v) => {
              const next = structuredClone(source);
              writeFilters(
                path.reduce((o, k) => o[k], next),
                v,
              );
              apply(pretty({ [name]: next }));
              showFilters(false);
            }}
          />
        )}
        <Modal
          opened={!!editing}
          onClose={() => edit(null)}
          title={editing?.add ? '添加字段' : key}
          size="lg"
        >
          {key === 'httpHeaders' && (
            <>
              <small>
                {root
                  ? '全局请求头，所有动作可通过 config.httpHeaders 读取。'
                  : '当前动作继承全局请求头，同名项优先使用这里的值。'}
              </small>
              <Button
                size="xs"
                variant="light"
                my="xs"
                onClick={() => {
                  try {
                    const obj = value.trim() ? JSON.parse(value) : {};
                    if (!object(obj)) throw Error('请填写 JSON 对象');
                    const example: Dict = {
                      'User-Agent':
                        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15',
                      Referer: 'https://www.baidu.com',
                    };
                    for (const [k, v] of Object.entries(example))
                      if (
                        !Object.keys(obj).some(
                          (n) => n.toLowerCase() === k.toLowerCase(),
                        )
                      )
                        obj[k] = v;
                    input(pretty(obj));
                    fail('');
                  } catch (e) {
                    fail(String(e));
                  }
                }}
              >
                补入示例请求头
              </Button>
            </>
          )}
          {key === 'validConfig' && (
            <small>留空后应用将写入空字符串，保留 validConfig 字段。</small>
          )}
          {key === 'moreKeys' && filterError && (
            <div role="alert">{filterError}</div>
          )}
          {editing?.add && (
            <TextInput
              label={world ? '分类名' : '字段名'}
              value={key}
              onChange={(e) => setKey(e.currentTarget.value)}
            />
          )}
          {root && key === 'sourceType' && !editing?.add ? (
            <NativeSelect
              label="类型"
              value={value || 'text'}
              data={Object.entries(types).map(([value, label]) => ({
                value,
                label,
              }))}
              onChange={(e) => input(e.currentTarget.value)}
            />
          ) : (
            <Textarea
              label={json ? 'JSON 值' : '字段值'}
              autosize
              minRows={3}
              maxRows={16}
              maxLength={root && key === 'desc' ? 20 : undefined}
              value={value}
              onChange={(e) => input(e.currentTarget.value)}
              styles={{ input: { fontFamily: 'Consolas, monospace' } }}
            />
          )}
          {error && (
            <div role="alert" className="error">
              {error}
            </div>
          )}
          <Group justify="flex-end" mt="md">
            <Button variant="default" onClick={() => edit(null)}>
              取消
            </Button>
            <Button onClick={commit}>应用</Button>
          </Group>
        </Modal>
      </div>
    </>
  );
}

function RegexTest() {
  const [opened, toggle] = useState(false),
    [pattern, setPattern] = useState(''),
    [sample, setSample] = useState(''),
    [out, result] = useState('');
  function run() {
    const url = URL.createObjectURL(
      new Blob(
        [
          `onmessage=({data:[pattern,sample]})=>{
try{const m=new RegExp(pattern).exec(sample);postMessage(m?JSON.stringify(m,null,2):'未匹配')}catch(e){postMessage(String(e))}}`,
        ],
        { type: 'text/javascript' },
      ),
    );
    let worker: Worker;
    try {
      worker = new Worker(url);
    } catch (e) {
      URL.revokeObjectURL(url);
      result(String(e));
      return;
    }
    URL.revokeObjectURL(url);
    const finish = (v: string) => {
      worker.terminate();
      clearTimeout(timer);
      result(v);
    };
    const timer = setTimeout(() => finish('正则匹配超时'), 1200);
    worker.onmessage = (e) => finish(e.data);
    worker.onerror = (e) => finish(e.message);
    worker.postMessage([pattern, sample]);
  }
  return (
    <>
      <Button size="xs" variant="light" onClick={() => toggle(true)}>
        测试正则表达式
      </Button>
      <Modal
        opened={opened}
        onClose={() => toggle(false)}
        title="测试正则表达式"
      >
        <TextInput
          label="正则表达式"
          value={pattern}
          onChange={(e) => setPattern(e.currentTarget.value)}
        />
        <Textarea
          label="测试文本"
          minRows={5}
          value={sample}
          onChange={(e) => setSample(e.currentTarget.value)}
        />
        <Button mt="sm" onClick={run}>
          匹配
        </Button>
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {out}
        </pre>
      </Modal>
    </>
  );
}
