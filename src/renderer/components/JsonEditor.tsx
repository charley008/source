import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useMantineColorScheme } from '@mantine/core';
import { basicSetup } from 'codemirror';
import { json } from '@codemirror/lang-json';
import { EditorView, hoverTooltip, keymap } from '@codemirror/view';
import { Compartment, Prec } from '@codemirror/state';
import {
  indentWithTab,
  undo,
  redo,
  undoDepth,
  redoDepth,
  selectAll,
} from '@codemirror/commands';
import {
  HighlightStyle,
  syntaxHighlighting,
  unfoldAll,
} from '@codemirror/language';
import { linter, type Diagnostic } from '@codemirror/lint';
import { tags } from '@lezer/highlight';
import {
  getLocation,
  parse,
  printParseErrorCode,
  type ParseError,
} from 'jsonc-parser';
import type { FieldDoc } from '../lib/bookSourceSchema';
import './JsonEditor.css';

const reasons: Record<string, string> = {
  InvalidSymbol: '无效符号，请检查引号或拼写',
  InvalidNumberFormat: '数字格式错误',
  PropertyNameExpected: '字段名需要双引号，请检查多余的逗号',
  ValueExpected: '缺少值或多余的逗号',
  ColonExpected: '字段名后缺少冒号 :',
  CommaExpected: '缺少逗号 ,',
  CloseBraceExpected: '缺少右花括号 }',
  CloseBracketExpected: '缺少右方括号 ]',
  EndOfFileExpected: 'JSON 结束后有多余内容',
  InvalidCommentToken: 'JSON 不支持注释',
  UnexpectedEndOfComment: '注释未结束',
  UnexpectedEndOfString: '字符串缺少结束引号',
  UnexpectedEndOfNumber: '数字不完整',
  InvalidUnicode: 'Unicode 转义无效',
  InvalidEscapeCharacter: '无效转义，请检查反斜杠',
  InvalidCharacter: '字符串含非法字符',
};

function palette(dark: boolean) {
  return [
    EditorView.theme({}, { dark }),
    syntaxHighlighting(
      HighlightStyle.define([
        { tag: tags.propertyName, color: dark ? '#65d7c6' : '#005e82' },
        { tag: tags.string, color: dark ? '#efa581' : '#923c20' },
        { tag: tags.number, color: dark ? '#aed8b0' : '#16633c' },
        { tag: [tags.bool, tags.null], color: dark ? '#71baff' : '#6545a6' },
        { tag: tags.punctuation, color: dark ? '#cbd1da' : '#495563' },
      ]),
    ),
  ];
}

export type JsonEditorHandle = { locate: (at: number, length: number) => void };
type Props = {
  value: string;
  onChange: (value: string) => void;
  label: string;
  fieldDoc?: (key: string, parent?: string) => FieldDoc | null;
};
export const JsonEditor = forwardRef<JsonEditorHandle, Props>(
  function JsonEditor(props, ref) {
    const host = useRef<HTMLDivElement>(null);
    const editor = useRef<EditorView | null>(null);
    const latest = useRef(props);
    latest.current = props;
    const colors = useRef(new Compartment());
    const { colorScheme } = useMantineColorScheme();
    const [cursor, setCursor] = useState('1:1');
    const [problem, setProblem] = useState<{
      message: string;
      at: number;
      length: number;
    }>();
    function locate(at: number, length: number) {
      const view = editor.current;
      if (!view) return;
      unfoldAll(view);
      const anchor = Math.min(at, view.state.doc.length);
      view.dispatch({
        selection: {
          anchor,
          head: Math.min(anchor + length, view.state.doc.length),
        },
        effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
      });
      view.focus();
    }
    useImperativeHandle(ref, () => ({ locate }));
    useLayoutEffect(() => {
      const view = new EditorView({
        parent: host.current!,
        doc: latest.current.value,
        extensions: [
          basicSetup,
          json(),
          colors.current.of(palette(colorScheme === 'dark')),
          EditorView.contentAttributes.of({
            'aria-label': props.label,
            spellcheck: 'false',
          }),
          Prec.high(
            keymap.of([indentWithTab, { key: 'Ctrl-Shift-z', run: redo }]),
          ),
          EditorView.domEventHandlers({
            contextmenu(event, view) {
              event.preventDefault();
              view.focus();
              const state = view.state;
              void window.electron.ipcRenderer
                .invoke('editor:menu', {
                  undo: undoDepth(state) > 0,
                  redo: redoDepth(state) > 0,
                  selected: state.selection.ranges.some(
                    (range) => !range.empty,
                  ),
                })
                .then((action) => {
                  if (editor.current !== view) return;
                  if (action === 'undo') undo(view);
                  if (action === 'redo') redo(view);
                  if (action === 'all') selectAll(view);
                  if (action === 'delete')
                    view.dispatch(state.replaceSelection(''));
                });
              return true;
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged || update.selectionSet) {
              const pos = update.state.selection.main.head;
              const line = update.state.doc.lineAt(pos);
              setCursor(line.number + ':' + (pos - line.from + 1));
            }
            if (update.docChanged) {
              const text = update.state.doc.toString();
              if (text !== latest.current.value) latest.current.onChange(text);
            }
          }),
          hoverTooltip((v, pos) => {
            const doc = latest.current.fieldDoc;
            if (!doc) return null;
            const loc = getLocation(v.state.doc.toString(), pos);
            if (!loc.isAtPropertyKey) return null;
            const info = doc(
              String(loc.path.at(-1)),
              loc.path.at(-2)?.toString(),
            );
            if (!info) return null;
            return {
              pos,
              above: true,
              create: () => {
                const dom = document.createElement('div');
                dom.className = 'json-field-help';
                dom.textContent = [
                  info.name,
                  info.description,
                  info.example,
                  info.tips,
                ]
                  .filter(Boolean)
                  .join('\n');
                return { dom };
              },
            };
          }),
          linter(
            (v) => {
              const errors: ParseError[] = [];
              const doc = v.state.doc;
              parse(doc.toString(), errors, {
                allowTrailingComma: false,
                disallowComments: true,
              });
              const marks: Diagnostic[] = errors.slice(0, 50).map((e) => {
                const from = Math.min(e.offset, doc.length);
                const line = doc.lineAt(from);
                const message =
                  '第 ' +
                  line.number +
                  ' 行，第 ' +
                  (from - line.from + 1) +
                  ' 列 · ' +
                  reasons[printParseErrorCode(e.error)];
                return {
                  from,
                  to: Math.min(doc.length, from + Math.max(1, e.length)),
                  severity: 'error',
                  message,
                };
              });
              const first = marks[0];
              setProblem(
                first
                  ? {
                      message: first.message,
                      at: first.from,
                      length: first.to - first.from,
                    }
                  : undefined,
              );
              return marks;
            },
            { delay: 180 },
          ),
        ],
      });
      editor.current = view;
      return () => {
        editor.current = null;
        view.destroy();
      };
    }, []);
    useLayoutEffect(() => {
      editor.current?.dispatch({
        effects: colors.current.reconfigure(palette(colorScheme === 'dark')),
      });
    }, [colorScheme]);
    useLayoutEffect(() => {
      const view = editor.current;
      if (!view || view.state.doc.toString() === props.value) return;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: props.value },
      });
    }, [props.value]);
    return (
      <div className="json-editor">
        <div className="json-host" ref={host} />
        <div className="json-status">
          {problem ? (
            <button
              type="button"
              title={problem.message}
              onClick={() => locate(problem.at, problem.length)}
            >
              {problem.message}
            </button>
          ) : (
            <span>JSON</span>
          )}
          <span>{cursor}</span>
        </div>
      </div>
    );
  },
);
