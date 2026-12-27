import { XSFormat } from './XSVisual';
import { XSEditorBar, XSFields } from './XSFields';
import { flushSync } from 'react-dom';
import { useDebuggerLayout, rows } from './useDebuggerLayout';
import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Group,
  Modal,
  SegmentedControl,
  Text,
  TextInput,
} from '@mantine/core';
import { Allotment } from 'allotment';
import { findNodeAtLocation, parseTree } from 'jsonc-parser';
import {
  Dict,
  Doc,
  documentOf,
  withValidConfig,
  edited,
  isPackage,
  isSource,
  parseDraft,
  pretty,
} from '../../shared/xiangse';
import { XSPreview } from './XSPreview';
import { useBookSourceStore } from '../stores/bookSourceStore';
import { AIChatPanel } from './AIChatPanel';
import { IconSparkles } from '@tabler/icons-react';
import { SourceSidebar } from './SourceSidebar';
import { load, storage, download } from './sourceFiles';
import './xiangse.css';
const template = {
  sourceUrl: 'https://example.test',
  sourceType: 'text',
  enable: 1,
  weight: '9999',
  ...Object.fromEntries(
    Object.entries({
      searchBook: {
        requestInfo: '/search?q=%@keyWord&page=%@pageIndex',
        list: '//li',
        bookName: '//a/text()',
        detailUrl: '//a/@href',
      },
      bookDetail: { bookName: '//h1', desc: '//p' },
      chapterList: {
        list: "//div[@id='list']/dl/dd",
        title: '//a/text()',
        url: '//a/@href',
      },
      chapterContent: {
        content: "//div[@id='content']",
        nextPageUrl: "//a[text()='下一页']/@href",
      },
    }).map(([actionID, fields]) => [
      actionID,
      {
        actionID,
        parserID: 'DOM',
        responseFormatType: 'html',
        validConfig: '',
        ...fields,
      },
    ]),
  ),
};
export function Xiangse({
  initial,
  close,
}: {
  initial: Dict;
  close: () => void;
}) {
  const [consoleNode, mountConsole] = useState<HTMLDivElement | null>(null);
  const [ai, toggleAI] = useState(() => window.innerWidth >= 1320);
  const columns = useDebuggerLayout(ai);
  const [library, setLibrary] = useState(() => {
    const state = load();
    if (
      typeof initial.sidebarId === 'string' &&
      state.docs.some((d) => Object.values(d.ids).includes(initial.sidebarId))
    )
      state.selected = initial.sidebarId;
    return state;
  });
  const { docs, selected } = library;
  const doc = docs.find((d) => Object.values(d.ids).includes(selected));
  const alias =
    Object.keys(doc?.ids || {}).find((k) => doc?.ids[k] === selected) || '';
  const [draft, setDraft] = useState<string>();
  const code = draft ?? (doc ? pretty({ [alias]: doc.data[alias] }) : '');
  const [message, msg] = useState('');
  const [scope, setScope] = useState('当前源');
  const [pending, setPending] = useState<Dict>();
  const [rename, setRename] = useState('');
  const [filterVersion, resetFilter] = useState(0);
  const [testTarget, setTestTarget] = useState<{
    id: string;
    path: string[];
  }>();
  const [mode, switchTo] = useState('text');
  function changeCode(text: string) {
    if (text === code) return;
    sequence.current++;
    setDraft(text);
    msg('');
  }
  const editor = useRef<HTMLTextAreaElement>(null);
  const sequence = useRef(0);
  let updated: Doc | undefined, problem: any;
  try {
    if (doc) updated = edited(doc, alias, code);
  } catch (e) {
    problem = e;
  }
  const name =
    Object.keys(updated?.ids || {}).find((k) => updated?.ids[k] === selected) ||
    alias;
  function persist(list: Doc[], id: string, preserveDraft = false) {
    const next = { docs: list, selected: id };
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      setLibrary(next);
      if (!preserveDraft) setDraft(undefined);
      if (id !== selected) {
        requestVerification(0);
        setTestTarget(undefined);
      }
      msg('');
      return true;
    } catch {
      msg('本地存储已满，请先导出文件');
      return false;
    }
  }
  const safe = () =>
    draft === undefined || window.confirm('放弃尚未保存的修改？');
  function insert(data: Dict, choice?: string) {
    const conflict = Object.keys(data).find(
      (k) => isSource(data[k]) && docs.some((d) => Object.hasOwn(d.ids, k)),
    );
    if (conflict && !choice) {
      setPending(data);
      setRename(conflict + ' (2)');
      return;
    }
    const incoming = { ...data };
    const list = [...docs];
    let focus = '';
    for (const key of Object.keys(data)) {
      if (!isSource(data[key])) continue;
      const index = list.findIndex((d) => Object.hasOwn(d.ids, key));
      if (index < 0) continue;
      const old = list[index];
      if (choice === '改名') {
        let k = key === conflict ? rename.trim() : key + ' (2)';
        if (!k) {
          msg('请输入别名');
          return;
        }
        while (
          Object.hasOwn(incoming, k) ||
          list.some((d) => Object.hasOwn(d.ids, k))
        )
          k += ' (2)';
        Object.defineProperty(incoming, k, {
          value: data[key],
          enumerable: true,
          configurable: true,
        });
      } else if (choice === '覆盖') {
        list[index] = { ...old, data: { ...old.data, [key]: data[key] } };
        focus = old.ids[key];
      }
      delete incoming[key];
    }
    if (isPackage(incoming)) {
      const added = documentOf(incoming);
      list.push(added);
      focus = Object.values(added.ids)[0];
    }
    setPending(undefined);
    if (focus) {
      persist(list, focus);
      resetFilter((n) => n + 1);
      sequence.current++;
    } else msg('已跳过重名书源');
  }
  function create() {
    insert({ 新书源: template });
  }
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    if (isPackage(initial)) insert(initial);
    else if (initial.create || !docs.length) create();
  }, []);
  function locate(path: string[], pos?: number) {
    if (mode !== 'text') flushSync(() => switchTo('text'));
    const tree = parseTree(code);
    let n = tree && findNodeAtLocation(tree, [name, ...path]);
    for (let len = path.length - 1; !n && tree && len >= 0; len--)
      n = findNodeAtLocation(tree, [name, ...path.slice(0, len)]);
    const at = pos ?? n?.offset ?? 0;
    const el = editor.current!;
    el.focus();
    el.setSelectionRange(at, at + (pos != null ? 1 : n?.length || 1));
    el.scrollTop = Math.max(0, (code.slice(0, at).split('\n').length - 5) * 21);
  }
  async function open() {
    if (!safe()) return;
    try {
      const r = await window.fileApi!.openFile();
      if (r.canceled) return;
      if (!r.content) throw Error(r.error || '空文件');
      const data = parseDraft(r.content);
      if (isPackage(data)) insert(data);
      else if (
        isSource(data) &&
        confirm('检测到动作配置，缺少外层别名。按香色导入？')
      )
        insert({ [data.sourceName || '未命名']: data });
      else if (
        (Array.isArray(data) ? data[0] : data)?.bookSourceUrl &&
        confirm('检测到 bookSourceUrl，切换到阅读 / 异次元导入？')
      ) {
        const store = useBookSourceStore.getState();
        if (store.isModified && !confirm('放弃阅读编辑器的未保存修改？'))
          return;
        if (store.importSources(r.content, r.filePath)) close();
      } else msg('未识别格式 · 香色需要外层别名和动作配置，可新建后手动粘贴');
    } catch (e) {
      msg(String(e));
    }
  }
  function save() {
    if (!updated) {
      locate([], problem?.pos);
      return;
    }
    if (
      persist(
        docs.map((d) =>
          d === doc
            ? {
                ...updated!,
                data: {
                  ...updated!.data,
                  [name]: withValidConfig(updated!.data[name]),
                },
              }
            : d,
        ),
        selected,
      )
    )
      msg('已保存到本机 · ' + name);
  }
  async function output(ext: string) {
    if (!updated) return;
    try {
      msg(
        await download(
          scope === '整包'
            ? Object.fromEntries(
                Object.entries(updated.data).map(([k, v]) => [
                  k,
                  isSource(v) ? withValidConfig(v as Dict) : v,
                ]),
              )
            : { [name]: withValidConfig(updated.data[name]) },
          name.replace(/[\\/:*?"<>|]/g, '_') + '.' + ext,
        ),
      );
    } catch (e) {
      msg(String(e));
    }
  }
  const [verify, requestVerification] = useState(
    initial.sidebarVerify === true ? 1 : 0,
  );
  function remove(doc: Doc, alias: string) {
    if (!doc || !confirm('从本机删除「' + alias + '」？')) return;
    if (doc.ids[alias] === selected && !safe()) return;
    const copy = { ...doc, ids: { ...doc.ids }, data: { ...doc.data } };
    delete copy.data[alias];
    delete copy.ids[alias];
    const list = docs
      .map((d) => (d === doc ? copy : d))
      .filter((d) => Object.keys(d.ids).length);
    persist(
      list,
      doc.ids[alias] === selected
        ? Object.values(list[0]?.ids || {})[0] || ''
        : selected,
      doc.ids[alias] !== selected,
    );
  }
  return (
    <div className="xs">
      <div className="xsbar xs-toolbar">
        <Group gap={7}>
          <Button variant="subtle" onClick={() => safe() && close()}>
            ‹ 阅读 / 异次元
          </Button>

          <Button variant="light" onClick={() => safe() && create()}>
            新建
          </Button>
          <Button variant="light" onClick={open}>
            导入 JSON / XBS
          </Button>
          <Button onClick={save} disabled={!updated}>
            保存{draft !== undefined ? ' *' : ''}
          </Button>
        </Group>
        <Group className="xs-title" gap="xs" wrap="nowrap">
          <Text size="sm" fw={600}>
            书源调试器
          </Text>
          <Text size="sm" c="dimmed">
            -
          </Text>
          <Text size="sm" c="teal" fw={500}>
            [香色闺阁]
          </Text>
          {doc && (
            <Text
              size="sm"
              c="dimmed"
              truncate="end"
              title={name}
              style={{ minWidth: 0 }}
            >
              {name}
            </Text>
          )}
          {draft !== undefined && (
            <Text size="sm" c="teal" title="未保存">
              ●
            </Text>
          )}
        </Group>
        <Group gap={7} justify="flex-end">
          <SegmentedControl
            size="xs"
            value={scope}
            onChange={setScope}
            data={['当前源', '整包']}
          />
          {['json', 'xbs'].map((ext) => (
            <Button
              key={ext}
              variant="default"
              disabled={!updated}
              onClick={() => output(ext)}
            >
              导出 {ext.toUpperCase()}
            </Button>
          ))}
          <Button
            size="xs"
            variant={ai ? 'light' : 'default'}
            leftSection={<IconSparkles size={15} />}
            onClick={() => toggleAI(!ai)}
          >
            AI 助手
          </Button>
        </Group>
      </div>
      {message && (
        <button className="notice" onClick={() => msg('')}>
          {message} ×
        </button>
      )}
      <div style={{ flex: 1, minHeight: 0 }}>
        <Allotment vertical defaultSizes={rows}>
          <Allotment.Pane minSize={360}>
            <Allotment {...columns}>
              <Allotment.Pane preferredSize={215} minSize={180} maxSize={260}>
                <SourceSidebar
                  key={filterVersion}
                  xs={{
                    docs,
                    selected,
                    name,
                    data: updated?.data[name],
                    create: () => safe() && create(),
                    open,
                    remove,
                    msg,
                    leave: safe,
                    close,
                    select: (id, verify) => {
                      if (id !== selected && (!safe() || !persist(docs, id)))
                        return;
                      if (verify) requestVerification((n) => n + 1);
                    },
                  }}
                />
              </Allotment.Pane>
              <Allotment.Pane minSize={235} preferredSize="24.8%">
                <div
                  className="xcol xs-edit"
                  onKeyDown={(e) => {
                    if (e.ctrlKey && e.key === 's') {
                      e.preventDefault();
                      if (!(e.target as HTMLElement).closest('[role=dialog]'))
                        save();
                    }
                  }}
                >
                  <XSEditorBar
                    mode={updated ? mode : 'text'}
                    switchTo={switchTo}
                    format={
                      <XSFormat
                        key={selected}
                        code={code}
                        apply={(text) => {
                          changeCode(text);
                          switchTo('text');
                        }}
                        locate={locate}
                      />
                    }
                    valid={!!updated}
                  />
                  {mode !== 'text' && updated ? (
                    <XSFields
                      test={(path) => setTestTarget({ id: selected, path })}
                      key={selected + mode}
                      name={name}
                      source={updated.data[name]}
                      visual={mode === 'visual'}
                      apply={(text) => {
                        changeCode(text);
                        try {
                          edited(doc!, alias, text);
                        } catch {
                          switchTo('text');
                        }
                      }}
                      locate={locate}
                    />
                  ) : (
                    <>
                      <textarea
                        ref={editor}
                        className="xcode"
                        aria-label="香色源码"
                        spellCheck={false}
                        wrap="soft"
                        value={code}
                        disabled={!doc}
                        onChange={(e) => {
                          switchTo('text');
                          changeCode(e.target.value);
                        }}
                      />
                      {problem ? (
                        <button
                          className="notice error"
                          onClick={() => locate([], problem.pos)}
                        >
                          {problem.message}
                        </button>
                      ) : (
                        <div className="muted">
                          requestInfo 请求地址或 @js:　·　list
                          列表节点　·　子字段相对每行解析　·　nextPageUrl 下一页
                        </div>
                      )}
                    </>
                  )}
                </div>
              </Allotment.Pane>
              <Allotment.Pane preferredSize="46.5%" minSize={305}>
                {doc && (
                  <XSPreview
                    target={
                      testTarget?.id === selected ? testTarget.path : undefined
                    }
                    key={selected}
                    verify={verify}
                    id={selected}
                    alias={name}
                    source={updated?.data[name]}
                    code={code}
                    revision={sequence.current}
                    locate={locate}
                    consoleNode={consoleNode}
                  />
                )}
              </Allotment.Pane>
              <Allotment.Pane
                preferredSize={315}
                minSize={240}
                maxSize={460}
                visible={ai}
              >
                <AIChatPanel xiangse />
              </Allotment.Pane>
            </Allotment>
          </Allotment.Pane>
          <Allotment.Pane minSize={94} preferredSize="31%">
            <div style={{ height: '100%' }} ref={mountConsole} />
          </Allotment.Pane>
        </Allotment>
      </div>
      <Modal
        opened={!!pending}
        title="检测到重名书源"
        onClose={() => setPending(undefined)}
      >
        <Text size="sm">
          以下操作适用于本次导入的所有重名项。改名时自动为其余重名项加后缀。
        </Text>
        <TextInput
          label="首个重名项的新别名"
          value={rename}
          onChange={(e) => setRename(e.target.value)}
        />
        <Group mt="md">
          {['改名', '跳过', '覆盖'].map((x) => (
            <Button
              key={x}
              disabled={x === '改名' && !rename.trim()}
              onClick={() => insert(pending!, x)}
            >
              {x}
            </Button>
          ))}
        </Group>
      </Modal>
    </div>
  );
}
