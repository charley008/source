import { isWebLogin } from '../../shared/webLogin';
import type { Action, Dict } from '../../shared/xiangse';
export type XSHistoryItem = {
  action: Action;
  value: string;
  category?: string[];
  filters?: Dict;
};
import { diagnose } from '../lib/diagnosis';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  BookSource,
  DebugLog,
  TestMode,
  TestResult,
  LogCategory,
  ThemeMode,
  YiciyuanSource,
  LegacySource as AnySource,
} from '../types';
import { BookSourceType, SourceFormat, detectSourceFormat, getSourceFormatLabel } from '../types';
import { createDefaultYiciyuanSource } from '../lib/yiciyuanSourceEditConfig';

import {parseDraft,isPackage} from '../../shared/xiangse'
let runId=0
// 本地存储 key
const STORAGE_KEY = 'book-source-files-v1';
// Leave the previous library intact for users returning to an older build.
if (typeof localStorage !== 'undefined' && !localStorage.getItem(STORAGE_KEY)) {
  try {
    const old = JSON.parse(localStorage.getItem('book-source-store') || '{}').state;
    if (old) {
      const { sources, fileOrigins, ...settings } = old;
      const paths = fileOrigins?.map(([, origin]: [string, FileOrigin]) => origin.path) || [];
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { ...settings, paths }, version: 0 }));
    }
  } catch { /* Ignore unreadable legacy settings. */ }
}

// 生成唯一ID（用于日志等）
const generateId = () => Math.random().toString(36).substring(2, 15);

// 生成临时书源URL
const generateTempUrl = () => `temp://new-source-${Date.now()}`;

// 创建默认书源（符合Legado规范）
const createDefaultSource = (): BookSource => ({
  bookSourceUrl: generateTempUrl(),
  bookSourceName: '新建书源',
  bookSourceGroup: '',
  bookSourceType: BookSourceType.Text,
  bookSourceComment: '',
  enabled: true,
  enabledExplore: true,
  customOrder: 0,
  weight: 0,
  lastUpdateTime: Date.now(),
  respondTime: 180000,
  searchUrl: '',
  exploreUrl: '',
  ruleSearch: {
    bookList: '',
    name: '',
    author: '',
    intro: '',
    kind: '',
    lastChapter: '',
    updateTime: '',
    bookUrl: '',
    coverUrl: '',
    wordCount: '',
  },
  ruleExplore: {
    bookList: '',
    name: '',
    author: '',
    intro: '',
    kind: '',
    lastChapter: '',
    updateTime: '',
    bookUrl: '',
    coverUrl: '',
    wordCount: '',
  },
  ruleBookInfo: {
    init: '',
    name: '',
    author: '',
    intro: '',
    kind: '',
    lastChapter: '',
    updateTime: '',
    coverUrl: '',
    tocUrl: '',
    wordCount: '',
  },
  ruleToc: {
    chapterList: '',
    chapterName: '',
    chapterUrl: '',
    isVolume: '',
    updateTime: '',
    nextTocUrl: '',
  },
  ruleContent: {
    content: '',
    nextContentUrl: '',
    replaceRegex: '',
  },
});

// 声明全局 fileApi
declare global {
  interface Window {
    xsApi:import('../../main/preload').XSApi;
    fileApi?: {
      restoreSources: (file: string) => Promise<{ rows?: AnySource[]; missing?: boolean; invalid?: boolean }>;
      confirmDraft: () => Promise<number>;
      saveSourceToFile: (filePath: string, content: string, expected?: { index: number; source: string } | { alias: string | null; source: string }) => Promise<{ success: boolean; error?: string }>;
      selectSavePath: (defaultPath?: string) => Promise<{ success: boolean; filePath?: string; error?: string }>;
      openFile: () => Promise<{ success: boolean; canceled?: boolean; filePath?: string; content?: string; error?: string }>;
    };
  }
}

interface BookSourceState {
  searchKeyword: string;
  xsKeyword: string;
  // 书源列表（支持 Legado 和 异次元 两种格式）
  sources: AnySource[];
  // 当前选中的书源ID
  activeSourceId: string | null;
  // 当前编辑的代码
  sourceCode: string;
  // 是否有未保存的修改
  isModified: boolean;
  // 导入的文件路径（用于同步保存）
  // 调试日志
  debugLogs: DebugLog[];
  // 日志过滤器
  logFilters: LogCategory[];
  // 测试模式
  testMode: TestMode;
  // 测试URL/关键词
  testInput: string;
  // 测试历史
  testHistory: string[];
  xsHistory: Record<string, XSHistoryItem[]>;
  // 是否正在加载
  isLoading: boolean;
  // 测试结果
  testResult: TestResult | null;
  // 章节列表（用于正文测试时切换章节）
  chapterList: Array<{ name: string; url: string }>;
  // 当前章节索引
  currentChapterIndex: number;
  // 编辑器视图模式
  editorViewMode: 'text' | 'visual' | 'table';
  // 主题模式
  themeMode: ThemeMode;
  // AI 分析开关（测试结果附加到 AI 对话）
  aiAnalysisEnabled: boolean;

  // Actions
  selectSource: (url: string) => void;
  createSource: (format?: SourceFormat) => AnySource;
  updateSourceCode: (code: string) => void;
  saveCurrentSource: () => boolean;
  saveToFile: (asCopy?: boolean) => Promise<boolean>;
  deleteSource: (url: string) => void;
  importSources: (jsonStr: string, filePath?: string) => number;
  exportSources: (urls?: string[]) => string;
  clearAllSources: () => void;
  addLog: (log: Omit<DebugLog, 'id' | 'timestamp'>) => void;
  clearLogs: () => void;
  runningRange: boolean;
  stopTest: () => void;
  runRange: (start: number, end: number, limit: number, onPage: (page: number) => void) => Promise<void>;
  runTest: (page?: number, limit?: number) => Promise<void>;
  runTestWithParams: (mode: TestMode, input: string) => Promise<void>;
  toggleSourceEnabled: (url: string) => void;
  setTestMode: (mode: TestMode) => void;
  setTestInput: (input: string) => void;
  setLogFilters: (filters: LogCategory[]) => void;
  setEditorViewMode: (mode: 'text' | 'visual' | 'table') => void;
  setThemeMode: (mode: ThemeMode) => void;
  setAiAnalysisEnabled: (enabled: boolean) => void;
  // 获取当前源的格式
  getCurrentSourceFormat: () => SourceFormat;
  // 获取指定源的格式
  getSourceFormat: (url: string) => SourceFormat;
}

// 格式化解析数据用于显示
function formatParsedData(
  items: unknown
): Array<{ key: string; value: string; matched: boolean }> {
  if (!items) return [];

  if (typeof items === 'string') {
    return [{ key: 'content', value: items, matched: true }];
  }

  if (Array.isArray(items)) {
    const result: Array<{ key: string; value: string; matched: boolean }> = [];
    items.forEach((item, index) => {
      if (typeof item === 'object' && item !== null) {
        Object.entries(item).forEach(([key, value]) => {
          if (value) {
            result.push({
              key: `[${index + 1}] ${key}`,
              value: String(value),
              matched: true,
            });
          }
        });
      } else {
        result.push({
          key: `[${index + 1}]`,
          value: String(item),
          matched: true,
        });
      }
    });
    return result;
  }

  if (typeof items === 'object' && items !== null) {
    return Object.entries(items).map(([key, value]) => ({
      key,
      value: String(value),
      matched: !!value,
    }));
  }

  return [];
}

// Keep only file coordinates alongside the persisted source list.
type FileOrigin = { path: string; index: number };
let pathOrder: string[] = [];
const unavailable = new Set<string>();
// IDs stay outside the book source, so export and HTTP requests keep the original URL.
// An opaque per-entry key avoids sending local paths to book-source scripts.
const debugSessions = new WeakMap<AnySource, string>();
const ids = new WeakMap<AnySource, string>();
const pathKey = (path: string) => path.replace(/\\/g, '/').toLowerCase();
export function sourceId(source: AnySource): string {
  let id = ids.get(source);
  if (!id) {
    id = crypto.randomUUID();
    ids.set(source, id);
  }
  return id;
}
function bindFile(source: AnySource, path: string, index: number) {
  const id = JSON.stringify([pathKey(path), index]);
  ids.set(source, id);
  origins.set(id, {path, index});
  return id;
}
export function sourceLocation(source: AnySource) {
  return origins.get(sourceId(source));
}

function rememberPath(path: string) {
  pathOrder = [...pathOrder.filter(item => pathKey(item) !== pathKey(path)), path];
}
function openPaths() {
  const used = new Set([...origins.values()].map(o => o.path));
  return pathOrder.filter(path => used.has(path) || unavailable.has(path));
}
const origins = new Map<string, FileOrigin>();
export const sourcePath = (id: string | null) => id ? origins.get(id)?.path : undefined;

export const useBookSourceStore = create<BookSourceState>()(
  persist(
    (set, get) => ({
  sources: [],
  activeSourceId: null,
  sourceCode: '',
  isModified: false,
  debugLogs: [],
  logFilters: ['request', 'parse', 'field', 'error'],
  testMode: 'search',
  testInput: '仙侠',
  searchKeyword: '仙侠',
  xsKeyword: '仙侠',
  testHistory: [],
  xsHistory: {},
  isLoading: false,
  testResult: null,
  chapterList: [],
  currentChapterIndex: -1,
  editorViewMode: 'text',
  themeMode: 'light',
  aiAnalysisEnabled: true,

  selectSource: (url: string) => {
    const source = get().sources.find((s) => sourceId(s) === url);
    set({
      activeSourceId: url,
      sourceCode: source ? JSON.stringify(source, null, 2) : '',
      isModified: false,
      // 切换书源时重置测试器状态
      testMode: 'search',
      testInput: get().searchKeyword,
      testResult: null,
      debugLogs: [],
      chapterList: [],
      currentChapterIndex: -1,
    });
  },

  createSource: (format: SourceFormat = SourceFormat.Legado) => {
    const newSource = format === SourceFormat.Yiciyuan 
      ? createDefaultYiciyuanSource() as YiciyuanSource
      : createDefaultSource();
    set((state) => ({
      sources: [...state.sources, newSource],
      activeSourceId: sourceId(newSource),
      testMode: 'search', testInput: state.searchKeyword,
      sourceCode: JSON.stringify(newSource, null, 2),
      isModified: false,
    }));
    return newSource;
  },

  updateSourceCode: (code: string) => {
    set({ sourceCode: code, isModified: true,testResult:null,isLoading:false });
  },

  saveCurrentSource: () => {
    const state = get();
    if (!state.activeSourceId) return false;

    try {
      const parsed = parseDraft(state.sourceCode) as BookSource;
      if(!parsed.bookSourceUrl||isPackage(parsed))return false;
      const sources = [...state.sources];

      const index = sources.findIndex(s => sourceId(s) === state.activeSourceId);
      if (index < 0) return false;
      ids.set(parsed, state.activeSourceId);
      const session = debugSessions.get(sources[index]);
      if (session) debugSessions.set(parsed, session);
      sources[index] = parsed;
      set({ sources, isModified: false });
      return true;
    } catch {
      return false;
    }
  },

  deleteSource: (url: string) => {
    origins.delete(url);
    const state = get();
    const sources = state.sources.filter((s) => sourceId(s) !== url);
    let newActiveId = state.activeSourceId;
    let newSourceCode = state.sourceCode;

    if (state.activeSourceId === url) {
      newActiveId = sources.length ? sourceId(sources[0]) : null;
      const newSource = sources.find((s) => sourceId(s) === newActiveId);
      newSourceCode = newSource ? JSON.stringify(newSource, null, 2) : '';
    }

    set({
      sources,
      activeSourceId: newActiveId,
      sourceCode: newSourceCode,
      isModified: state.activeSourceId !== url && state.isModified,
    });
  },

  saveToFile: async (asCopy = false) => {
    const {activeSourceId,sourceCode}=get();
    if(!activeSourceId||!window.fileApi)return false;
    const source=parseDraft(sourceCode);
    if(!source?.bookSourceUrl||isPackage(source))throw Error('请检查书源 URL 和 JSON 格式');
    const name=String(source.bookSourceName||'booksource').replace(/[\\/:*?"<>|]/g,'_');
    const old = origins.get(activeSourceId);
    const current = !asCopy && old;
    let path: string;
    const original = get().sources.find(item => sourceId(item) === activeSourceId);
    if (current) {
      if (!original) throw Error('找不到原书源，请重新打开文件');
      path = current.path;
    } else {
      const chosen = await window.fileApi.selectSavePath(old?.path || name + '.json');
      if (chosen.error) throw Error(chosen.error);
      if (!chosen.success || !chosen.filePath) return false;
      path = chosen.filePath;
      if (!/\.json$/i.test(path)) throw Error('请选择 JSON 文件');
      if ([...origins.values()].some(x => pathKey(x.path) === pathKey(path)))
        throw Error('该文件已打开，请使用保存或选择其他文件名');
    }
    const result = await window.fileApi.saveSourceToFile(
      path, JSON.stringify([source], null, 2),
      current ? { index: current.index, source: JSON.stringify(original) } : undefined,
    );
    if (!result.success) throw Error(result.error || '文件保存失败');
    if (original && get().sources.includes(original) && origins.get(activeSourceId) === old) {
      if (!current) rememberPath(path);
      origins.delete(activeSourceId);
      const id = bindFile(source, path, current ? current.index : 0);
      const session = debugSessions.get(original);
      if (session) debugSessions.set(source, session);
      set(state => ({
        sources: state.sources.map(item => item === original ? source : item),
        ...(state.activeSourceId === activeSourceId ? {
          activeSourceId: id, isModified: state.sourceCode !== sourceCode,
        } : {}),
      }));
    }
    return true;
  },

  importSources: (jsonStr: string, filePath?: string) => {
    try {
      // 尝试解析 JSON，处理可能的双重转义
      let data;
      try {
        data = JSON.parse(jsonStr);
      } catch {
        // 如果解析失败，尝试去除多余的转义
        const cleaned = jsonStr.replace(/\\\\/g, '\\');
        data = JSON.parse(cleaned);
      }

      if(isPackage(data)){window.dispatchEvent(new CustomEvent('open-xs',{detail:{importedPackage:data,filePath}}));return 1}
      const newSources: BookSource[] = Array.isArray(data) ? data : [data];
      if(!newSources.length||newSources.some(s=>!s?.bookSourceUrl||isPackage(s)))return 0;
      const state = get();
      const file = filePath && /\.json$/i.test(filePath) ? filePath : null;
      const sources = state.sources.filter(item => {
        const location = sourceLocation(item);
        if (!file || !location || pathKey(location.path) !== pathKey(file)) return true;
        origins.delete(sourceId(item));
        return false;
      });
      if (file) {
        rememberPath(file);
        unavailable.delete(file);
        newSources.forEach((source,index) => bindFile(source,file,index));
      }
      sources.push(...newSources);

      // 总是选中第一个导入的书源
      const firstSource = newSources[0];
      set({
        sources,
        activeSourceId: sourceId(firstSource),
        testMode: 'search', testInput: get().searchKeyword,
        sourceCode: JSON.stringify(firstSource, null, 2),
        isModified: false,
      });

      return newSources.length;
    } catch (e) {
      console.error('导入书源失败', e);
      return 0;
    }
  },

  exportSources: (urls?: string[]) => {
    const state = get();
    const toExport = urls
      ? state.sources.filter((s) => urls.includes(sourceId(s)))
      : state.sources;
    return JSON.stringify(toExport, null, 2);
  },

  clearAllSources: () => {
    origins.clear();
    unavailable.clear();
    pathOrder = [];
    set({
      sources: [],
      activeSourceId: null,
      sourceCode: '',
      isModified: false,
    });
  },

  addLog: (log: Omit<DebugLog, 'id' | 'timestamp'>) => {
    set((state) => {
      let logs = [
        ...state.debugLogs,
        { ...log, id: generateId(), timestamp: new Date() },
      ];
      if (logs.length > 1000) {
        logs = logs.slice(-500);
      }
      return { debugLogs: logs };
    });
  },

  clearLogs: () => {
    set({ debugLogs: [] });
  },

  runningRange: false,
  stopTest: () => {
    runId++;
    set({ runningRange: false, isLoading: false });
    get().addLog({level:'warning',category:'request',message:'已停止测试，忽略在途请求的结果'});
  },
  runRange: async (start, end, limit, onPage) => {
    if (get().runningRange || get().isLoading || !get().testInput.trim() ||
        !Number.isInteger(start) || !Number.isInteger(end) || start < 1 ||
        end < start || end - start >= 100 || end > 999999) return;
    const seen = new Map<string, number>();
    const finish = (message: string) => get().addLog({level:'info',category:'parse',message});
    set({runningRange:true});
    let token = runId;
    try {
      for (let n = start; n <= end; n++) {
        if (runId !== token || !get().runningRange) return;
        onPage(n);
        const task = get().runTest(n, limit);
        token = runId;
        await task;
        if (token !== runId || !get().runningRange) return;
        const result = get().testResult;
        if (!result?.success) return finish('请求或解析失败，停止连续测试');
        const items = result.rawParsedItems;
        if (!items?.length) return finish('第 ' + n + ' 页无解析结果，停止连续测试');
        const key = JSON.stringify(items.map(b => b.bookUrl || [b.name,b.author]).map(x=>JSON.stringify(x)).sort());
        const previous = seen.get(key);
        if (previous) return finish('第 ' + n + ' 页与第 ' + previous + ' 页的已解析条目重复，停止连续测试');
        seen.set(key,n);
        if (n < end) await new Promise(resolve => setTimeout(resolve,500));
      }
      finish('已完成第 ' + start + ' 至 ' + end + ' 页');
    } finally {
      if (token === runId) set({runningRange:false});
    }
  },
  runTest: async (page = 1, limit = 100) => {
    const state = get();
    if (!state.testInput.trim()) return;
    const token=++runId;

    const activeSource = state.sources.find(
      (s) => sourceId(s) === state.activeSourceId
    );
    if (!activeSource) {
      get().addLog({
        level: 'error',
        category: 'error',
        message: '请先选择一个书源',
      });
      return;
    }

    set({ isLoading: true, testResult: null });

    // 添加到历史
    const history = [state.testInput, ...state.testHistory.filter(item => item !== state.testInput)].slice(0, 20);
    set({ testHistory: history });

    const modeNames: Record<string, string> = {
      search: '搜索',
      explore: '发现',
      detail: '详情',
      toc: '目录',
      content: '正文',
    };

    get().addLog({
      level: 'info',
      category: 'request',
      message: `开始${modeNames[state.testMode]}测试: ${state.testInput}`,
    });

    try {
      if (!window.debugApi) {
        throw new Error('调试API不可用，请在Electron环境中运行');
      }

      const currentSource = parseDraft(state.sourceCode);
      if(!currentSource?.bookSourceUrl||isPackage(currentSource)) throw Error('格式不匹配，请选择对应调试器');
      if(detectSourceFormat(currentSource)===SourceFormat.Unknown){
        const format=sessionStorage.getItem('legacy-format:'+state.activeSourceId)
        if(!format)throw Error('阅读与异次元特征数量相同，请在顶部选择格式')
        currentSource.__debugFormat=format
      }

      const pageArgs: [number, number] | [] =
        (currentSource.__debugFormat || detectSourceFormat(currentSource)) === SourceFormat.Legado
          ? [page, limit] : [];

      const entry = state.sources.find(s => sourceId(s) === state.activeSourceId);
      if (entry && (currentSource.__debugFormat || detectSourceFormat(currentSource)) === SourceFormat.Legado) {
        let key = debugSessions.get(entry);
        if (!key) {
          key = crypto.randomUUID();
          debugSessions.set(entry, key);
        }
        currentSource.__debugSession = isWebLogin(currentSource.loginUrl) ? state.activeSourceId : key;
      } else {
        delete currentSource.__debugSession;
      }

      type DebugResult = {
        success: boolean;
        logs?: Array<{
          issue?: { field: string; error?: string };
          level: 'info' | 'success' | 'warning' | 'error';
          category: LogCategory;
          message: string;
          details?: string;
        }>;
        requestResult?: { networkBody?: string; statusCode?: number; responseTime?: number; body?: string };
        matchedCount?: number;
        parsedItems?: unknown;
        imageUrls?: string[];  // 图片书源的图片URL列表
        error?: string;
      };

      let result: DebugResult;

      switch (state.testMode) {
        case 'search':
          result = (await window.debugApi.search(currentSource, state.testInput, ...pageArgs)) as DebugResult;
          break;
        case 'explore':
          result = (await window.debugApi.explore(currentSource, state.testInput, ...pageArgs)) as DebugResult;
          break;
        case 'detail':
          result = (await window.debugApi.bookInfo(currentSource, state.testInput)) as DebugResult;
          break;
        case 'toc':
          result = (await window.debugApi.toc(currentSource, state.testInput)) as DebugResult;
          break;
        case 'content':
          result = (await window.debugApi.content(currentSource, state.testInput, state.chapterList.map(chapter => chapter.url))) as DebugResult;
          break;
        default:
          throw new Error(`未知的测试模式: ${state.testMode}`);
      }

      if(token!==runId)return;
      if (result.logs && Array.isArray(result.logs)) {
        for (const log of result.logs) {
          get().addLog({
            level: log.level,
            category: log.category,
            message: log.message,
            details: log.details,
          });
        }
      }

      if (result.success) {
        const testResultData: TestResult = {
          success: true,
          statusCode: result.requestResult?.statusCode,
          responseTime: result.requestResult?.responseTime,
          networkBody: result.requestResult?.networkBody,
          rawResponse: result.requestResult?.body,
          parsedData: formatParsedData(result.parsedItems),
          page,
          matchedCount: result.matchedCount ?? 0,
          rawParsedItems: result.parsedItems as unknown[],
        };

        // 图片书源添加图片URL列表
        if (result.imageUrls && result.imageUrls.length > 0) {
          testResultData.imageUrls = result.imageUrls;
        }

        // 目录测试成功后保存章节列表
        if (state.testMode === 'toc' && Array.isArray(result.parsedItems)) {
          const chapters = result.parsedItems
            .map((item: any) => ({
              name: item.name || item.chapterName || item.title || '',
              url: item.url || item.chapterUrl || item.href || '',
            }))
            .filter((ch: { name: string; url: string }) => ch.name && ch.url);
          set({ chapterList: chapters, currentChapterIndex: -1 });
        }

        // 正文测试时更新当前章节索引
        if (state.testMode === 'content') {
          const chapterList = get().chapterList;
          const currentIndex = chapterList.findIndex(ch => ch.url === state.testInput);
          if (currentIndex !== -1) {
            set({ currentChapterIndex: currentIndex });
          }
        }

        if (pageArgs.length) {
          testResultData.diagnosis = diagnose(
            state.testMode,
            result.requestResult?.body || '',
            result.imageUrls?.length ? result.imageUrls : result.parsedItems,
            result.logs?.flatMap(log => log.issue ? [log.issue] : []) || [],
          );
        }
        set({ testResult: testResultData });

        const itemCount = result.imageUrls?.length || 
          (Array.isArray(result.parsedItems) ? result.parsedItems.length : 1);
        const itemType = result.imageUrls?.length ? '张图片' : '条数据';

        get().addLog({
          level: testResultData.diagnosis?.level || 'success',
          category: 'parse',
          message: testResultData.diagnosis?.message || `测试完成，解析到 ${itemCount} ${itemType}`,
        });
      } else {
        const response = result.requestResult;
        const reason = result.error || (response?.statusCode ? 'HTTP ' + response.statusCode : '未返回具体错误信息');
        set({ testResult: {
          success: false,
          error: reason,
          statusCode: response?.statusCode,
          responseTime: response?.responseTime,
          networkBody: response?.networkBody,
          rawResponse: response?.body,
        } });
        get().addLog({
          level: 'error',
          category: 'error',
          message: `测试失败: ${reason}`,
        });
      }
    } catch (error) {
      if(token!==runId)return;
      set({ testResult: { success: false, error: String(error) } });
      get().addLog({
        level: 'error',
        category: 'error',
        message: `测试异常: ${error}`,
      });
    } finally {
      if(token===runId)set({ isLoading: false });
    }
  },

  // 使用指定参数运行测试（用于点击跳转）
  runTestWithParams: async (mode: TestMode, input: string) => {
    // 先更新状态
    set({ testMode: mode, testInput: input, runningRange:false });
    // 然后执行测试
    await get().runTest();
  },

  toggleSourceEnabled: (url: string) => {
    set((state) => ({
      sources: state.sources.map((s) => {
        if (sourceId(s) !== url) return s;
        // 根据源格式切换不同的启用字段
        const format = detectSourceFormat(s);
        const changed = format === SourceFormat.Yiciyuan
          ? { ...s, enable: !(s as YiciyuanSource).enable }
          : { ...s, enabled: !(s as BookSource).enabled };
        ids.set(changed, url);
        return changed;
      }),
    }));
  },

  setTestMode: (mode: TestMode) => {
    if (mode === get().testMode) return;
    runId++;
    const {testMode, testInput, searchKeyword} = get();
    set({
      testMode: mode,
      testInput: mode === 'search' ? searchKeyword : testMode === 'search' ? '' : testInput,
      testResult: null, isLoading: false, runningRange: false,
    });
  },

  setTestInput: (input: string) => {
    if (input !== get().testInput) { runId++; set({ testInput: input,
      ...(get().testMode === 'search' && input.trim() ? {searchKeyword:input} : {}),
      testResult: null, isLoading: false, runningRange:false }); }
  },

  setLogFilters: (filters: LogCategory[]) => {
    set({ logFilters: filters });
  },

  setEditorViewMode: (mode: 'text' | 'visual' | 'table') => {
    set({ editorViewMode: mode });
  },

  setThemeMode: (mode: ThemeMode) => {
    set({ themeMode: mode });
    if (mode === 'dark') {
      document.documentElement.classList.add('dark');
    } else if (mode === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      const prefersDark = window.matchMedia(
        '(prefers-color-scheme: dark)'
      ).matches;
      if (prefersDark) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    }
  },

  setAiAnalysisEnabled: (enabled: boolean) => {
    set({ aiAnalysisEnabled: enabled });
  },

  // 获取当前源的格式
  getCurrentSourceFormat: () => {
    const state = get();
    if (!state.activeSourceId) return SourceFormat.Legado;
    const source = state.sources.find(s => sourceId(s) === state.activeSourceId);
    return source ? detectSourceFormat(source) : SourceFormat.Legado;
  },

  // 获取指定源的格式
  getSourceFormat: (url: string) => {
    const source = get().sources.find(s => sourceId(s) === url);
    return source ? detectSourceFormat(source) : SourceFormat.Legado;
  },
}),
    {
      name: STORAGE_KEY,
      merge: (saved, state) => {
        const { paths, ...settings } = (saved ?? {}) as Partial<BookSourceState> & { paths?: string[] };
        pathOrder = Array.isArray(paths) ? paths : [];
        return { ...state, ...settings, sources: [] };
      },
      partialize: (state) => ({
        paths: openPaths(),
        testHistory: state.testHistory,
        xsHistory: state.xsHistory,
        editorViewMode: state.editorViewMode,
        themeMode: state.themeMode,
        aiAnalysisEnabled: state.aiAnalysisEnabled,
      }),
    }
  )
);

export async function restoreSourceFiles() {
  if (!window.fileApi?.restoreSources) return;
  const sources = new Map<string, AnySource>();
  for (const path of new Set(pathOrder)) {
    const result = await window.fileApi.restoreSources(path);
    if (result.invalid) unavailable.add(path);
    result.rows?.forEach((source, index) => {
      sources.set(bindFile(source, path, index), source);
    });
  }
  useBookSourceStore.setState({ sources: [...sources.values()] });
}

useBookSourceStore.subscribe((state,old)=>{
 if(state.sourceCode!==old.sourceCode||state.activeSourceId!==old.activeSourceId){
  runId++
  if(state.runningRange||state.testResult||state.isLoading||state.chapterList.length)useBookSourceStore.setState({runningRange:false,testResult:null,isLoading:false,chapterList:[],currentChapterIndex:-1})
 }
})
// 声明 window.debugApi 类型
declare global {
  interface Window {
    debugApi?: {
      onTraffic?: (cb: (data: import('../../shared/traffic').Update) => void) => () => void;
      search: (source: AnySource, keyword: string, page?: number, limit?: number) => Promise<unknown>;
      explore: (source: AnySource, exploreUrl: string, page?: number, limit?: number) => Promise<unknown>;
      parseExploreCategories: (source: AnySource) => Promise<{
        success: boolean;
        categories?: Array<{ title: string; url: string; group: string; style?: any }>;
        error?: string;
      }>;
      bookInfo: (source: AnySource, bookUrl: string) => Promise<unknown>;
      toc: (source: AnySource, tocUrl: string) => Promise<unknown>;
      content: (source: AnySource, contentUrl: string, chapterUrls?: string[]) => Promise<unknown>;
      // 登录相关
      parseLoginUi: (loginUi: string) => Promise<{
        success: boolean;
        items?: Array<{ name: string; type: string; action?: string }>;
        error?: string;
      }>;
      checkLoginStatus: (source: AnySource) => Promise<{
        success: boolean;
        hasLoginUrl?: boolean;
        hasLoginUi?: boolean;
        isLoggedIn?: boolean;
        loginInfo?: Record<string, string>;
        error?: string;
      }>;
      executeLogin: (source: AnySource, loginData: Record<string, string>) => Promise<{
        success: boolean;
        message?: string;
        loginHeader?: Record<string, string>;
      }>;
      executeButtonAction: (source: AnySource, action: string, loginData: Record<string, string>) => Promise<{
        success: boolean;
        message?: string;
        result?: any;
      }>;
      getLoginInfo: (sourceKey: string) => Promise<{
        success: boolean;
        info?: Record<string, string>;
        error?: string;
      }>;
      removeLoginInfo: (sourceKey: string) => Promise<{ success: boolean; error?: string }>;
      getLoginHeader: (sourceKey: string) => Promise<{
        success: boolean;
        header?: Record<string, string>;
        error?: string;
      }>;
      removeLoginHeader: (sourceKey: string) => Promise<{ success: boolean; error?: string }>;
    };
  }
}
