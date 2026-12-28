import {NetworkPanel} from './NetworkPanel';
import { JsonEditor, type JsonEditorHandle } from './JsonEditor';
import { XSFormat } from './XSVisual';
import { XSEditorBar, XSFields } from './XSFields';
import { flushSync } from 'react-dom';
import type { DebuggerLayout } from './useDebuggerLayout';
import { useEffect, useRef, useState } from 'react';
import { Button, Group, Modal, Text, TextInput } from '@mantine/core';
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
import { TopToolbar } from './TopToolbar';
import { SourceSidebar } from './SourceSidebar';
import { load, storage, download } from './sourceFiles';
import './xiangse.css';
import { template } from '../../shared/xiangseAI';
export function Xiangse({
  layout,
  initial,
  close,
}: {
  layout: DebuggerLayout;
  initial: Dict;
  close: () => void;
}) {
  const [consoleNode, mountConsole] = useState<HTMLDivElement | null>(null);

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
  const [pending, setPending] = useState<{
    data: Dict;
    path?: string;
    bare: boolean;
  }>();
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
  const editor = useRef<JsonEditorHandle>(null);
  const summary = useRef<(() => string) | null>(null);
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
  function insert(data: Dict, path?: string, bare = false, choice?: string) {
    const origin = (key: string) =>
      path ? { path, alias: bare ? null : key } : null;
    const original = new Map<string, string>();
    const conflict = Object.keys(data).find(
      (k) => isSource(data[k]) && docs.some((d) => Object.hasOwn(d.ids, k)),
    );
    if (conflict && !choice) {
      setPending({ data, path, bare });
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
        original.set(k, key);
        Object.defineProperty(incoming, k, {
          value: data[key],
          enumerable: true,
          configurable: true,
        });
      } else if (choice === '覆盖') {
        list[index] = {
          ...old,
          files: { ...old.files, [old.ids[key]]: origin(key) },
          data: { ...old.data, [key]: data[key] },
        };
        focus = old.ids[key];
      }
      delete incoming[key];
    }
    if (isPackage(incoming)) {
      const added = documentOf(incoming);
      added.files = Object.fromEntries(
        Object.entries(added.ids).map(([k, id]) => [
          id,
          origin(original.get(k) ?? k),
        ]),
      );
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
    if (isPackage(initial.importedPackage))
      insert(initial.importedPackage, initial.filePath);
    else if (isPackage(initial)) insert(initial);
    else if (initial.create === true) create();
  }, []);
  function locate(path: string[], pos?: number) {
    if (mode !== 'text') flushSync(() => switchTo('text'));
    const tree = parseTree(code);
    let n = tree && findNodeAtLocation(tree, [name, ...path]);
    for (let len = path.length - 1; !n && tree && len >= 0; len--)
      n = findNodeAtLocation(tree, [name, ...path.slice(0, len)]);
    const at = pos ?? n?.offset ?? 0;
    editor.current?.locate(at, pos != null ? 1 : n?.length || 1);
  }
  async function open() {
    if (!safe()) return;
    try {
      const r = await window.fileApi!.openFile();
      if (r.canceled) return;
      if (!r.content) throw Error(r.error || '空文件');
      const data = parseDraft(r.content);
      if (isPackage(data)) insert(data, r.filePath);
      else if (
        isSource(data) &&
        confirm('检测到动作配置，缺少外层别名。按香色导入？')
      )
        insert({ [data.sourceName || '未命名']: data }, r.filePath, true);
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
  const saving = useRef(false);
  async function save(asCopy = false) {
    if (!doc || !updated || saving.current) return;
    saving.current = true;
    try {
      const api = window.fileApi!;
      const origin = asCopy ? null : doc.files?.[selected];
      let path = origin?.path;
      if (!path) {
        const result = await api.selectSavePath(
          name.replace(/[\\/:*?"<>|]/g, '_') + '.json',
        );
        if (result.error) throw Error(result.error);
        if (!result.success || !result.filePath) return;
        path = result.filePath;
        if (!/\.json$/i.test(path)) throw Error('请选择 JSON 文件');
        if (
          docs.some((d) =>
            Object.values(d.files || {}).some(
              (f) => f?.path.toLowerCase() === path!.toLowerCase(),
            ),
          )
        )
          throw Error('该文件已打开，请选择其他文件名');
      }
      const value = withValidConfig(updated.data[name]);
      const result = await api.saveSourceToFile(
        path,
        pretty({ [name]: value }),
        origin
          ? { alias: origin.alias, source: JSON.stringify(doc.data[alias]) }
          : undefined,
      );
      if (!result.success) throw Error(result.error || '保存失败');
      const saved = {
        ...updated,
        data: { ...updated.data, [name]: value },
        files: {
          ...updated.files,
          [selected]: { path, alias: origin?.alias === null ? null : name },
        },
      };
      if (
        persist(
          docs.map((d) => (d === doc ? saved : d)),
          selected,
        )
      )
        msg('已保存 · ' + path);
    } catch (error) {
      msg(String(error));
    } finally {
      saving.current = false;
    }
  }
  async function output(ext: string, scope: string) {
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
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        !event.ctrlKey ||
        event.altKey ||
        event.defaultPrevented ||
        document.querySelector('[role="dialog"]')
      )
        return;
      const key = event.key.toLowerCase();
      if (key !== 's' && key !== 'o') return;
      event.preventDefault();
      if (event.repeat) return;
      if (key === 'o') void open();
      else if (updated && event.shiftKey) void save(true);
      else if (updated) save();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });
  function remove(doc: Doc, alias: string) {
    if (!doc || !confirm('确定关闭「' + alias + '」？关闭后会移除本机副本，原文件不受影响。')) return;
    if (doc.ids[alias] === selected && !safe()) return;
    const copy = { ...doc, ids: { ...doc.ids }, data: { ...doc.data } };
    copy.files = { ...doc.files };
    delete copy.files[doc.ids[alias]];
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
      <TopToolbar
        xs={{
          name: doc ? name : undefined,
          modified: draft !== undefined,
          leave: () => safe() && close(),
        }}
        {...layout.toolbar}
      />
      {message && (
        <button className="notice" onClick={() => msg('')}>
          {message} ×
        </button>
      )}
      <div style={{ flex: 1, minHeight: 0 }}>
        <Allotment {...layout.rows}>
          <Allotment.Pane {...layout.workspace}>
            <Allotment {...layout.columns}>
              <Allotment.Pane {...layout.sidebar}>
                <SourceSidebar
                  key={filterVersion}
                  xs={{
                    docs,
                    selected,
                    name,
                    data: updated?.data[name],
                    create: () => safe() && create(),
                    open,
                    save,
                    output,
                    valid: !!updated,
                    modified: draft !== undefined,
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
              <Allotment.Pane {...layout.editor}>
                {!doc ? (
                  <Group h="100%" justify="center" p="lg">
                    <Text c="dimmed" size="sm" ta="center">
                      请从左侧选择香色书源，或在左下角新建、打开 JSON / XBS 文件
                    </Text>
                  </Group>
                ) : (
                  <div className="xcol xs-edit">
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
                        <JsonEditor
                          key={selected}
                          ref={editor}
                          label="香色源码"
                          value={code}
                          onChange={(text) => {
                            switchTo('text');
                            changeCode(text);
                          }}
                        />
                        {problem && problem.pos == null ? (
                          <button
                            className="notice error"
                            onClick={() => locate([], problem.pos)}
                          >
                            {problem.message}
                          </button>
                        ) : (
                          <div className="muted">
                            requestInfo 请求地址或 @js:　·　list
                            列表节点　·　子字段相对每行解析　·　nextPageUrl
                            下一页
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </Allotment.Pane>
              <Allotment.Pane {...layout.tester}>
                {doc && (
                  <XSPreview
                    summary={summary}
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
              <Allotment.Pane {...layout.assistant}>
                <AIChatPanel
                  xiangse
                  getSummary={() => summary.current?.() || ''}
                  onCreate={(data) => {
                    if (safe()) insert(data);
                  }}
                />
              </Allotment.Pane>
            </Allotment>
          </Allotment.Pane>
          <Allotment.Pane {...layout.console}>
            <NetworkPanel sourceUrl={String(updated?.data[name]?.sourceUrl || doc?.data[alias]?.sourceUrl || "")}><div style={{ height: '100%' }} ref={mountConsole} /></NetworkPanel>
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
              onClick={() =>
                pending && insert(pending.data, pending.path, pending.bare, x)
              }
            >
              {x}
            </Button>
          ))}
        </Group>
      </Modal>
    </div>
  );
}
