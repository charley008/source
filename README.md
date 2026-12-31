# 书源调试器（阅读 / 异次元 / 香色闺阁）

Windows 本地版增加独立的香色 JSON / XBS 调试工作区。请先看[香色闺阁书源规则说明](docs/香色闺阁书源规则说明.md)。下面保留上游项目说明，格式转换仅适用于原有格式。

一个用于调试和管理 Legado / 异次元 书源的桌面应用程序。

## 功能特性

- **多格式支持**：同时支持 Legado 书源和异次元图源
- **格式互转**：支持 Legado ↔ 异次元格式一键转换，转换后可在两种阅读器中使用
- **可视化编辑**：提供文本、表格、可视化三种编辑模式
- **规则调试**：支持搜索、发现、详情、目录、正文的完整调试流程
- **AI 辅助**：集成 AI 助手，帮助分析和修复书源规则
- **实时预览**：调试结果实时可视化展示

## 安装

```bash
# 克隆项目
git clone <repository-url>
cd source

# 安装依赖
pnpm install
```

## 开发

```bash
# 启动开发环境
pnpm start
```

## 打包

```bash
# 打包应用
pnpm run package
```

## 使用指南

### 1. 书源管理

**导入书源**
- 点击左侧边栏底部的 📂 按钮导入 JSON 格式的书源文件
- 支持单个书源或书源数组

**新建书源**
- 点击左侧边栏底部的 ➕ 按钮创建新书源
- 支持创建 Legado 书源或异次元图源

**保存书源**
- `Ctrl+S`：保存当前编辑的书源
- 阅读和异次元使用顶部保存按钮或 Ctrl+S 选择 JSON 保存位置，只写入当前书源。导入多源文件后请另选文件名，以免覆盖原包。
- 香色闺阁的保存按钮保存当前源到本机，可另行导出 JSON 或 XBS。

### 2. 图源格式转换

支持 Legado 书源和异次元图源之间的双向转换：

**使用方法**
- 点击工具栏的 🔄 转换按钮
- 自动检测当前格式并转换为另一种格式

**转换规则**
| Legado 字段 | 异次元字段 |
|------------|-----------|
| `searchUrl` | `ruleSearchUrl` |
| `ruleSearch.bookList` | `ruleSearchList` |
| `ruleSearch.name` | `ruleSearchName` |
| `ruleSearch.bookUrl` | `ruleSearchNoteUrl` |
| `ruleBookInfo.name` | `ruleBookInfoName` |
| `ruleToc.chapterList` | `ruleChapterList` |
| `ruleContent.content` | `ruleContentUrlContent` |

**特性**
- 转换是幂等的：多次转换结果一致
- 保留 `@Header:{}` 后缀等特殊语法
- 自动转换占位符：`{{key}}` ↔ `searchKey`

### 3. 编辑模式

**文本视图**
- 直接编辑书源 JSON 代码
- 支持 `Ctrl+B` 格式化代码
- 悬停字段名显示帮助文档

**表格视图**
- 表单化编辑书源字段
- 按分类组织：基本信息、搜索规则、发现规则、详情规则、目录规则、正文规则

**可视化视图**
- 流程图展示书源解析流程
- 规则树展示所有配置项及状态
- 快速查看规则类型（JS/JSON/XPath/CSS）

### 4. 规则测试器

**测试模式**
- **搜索**：输入关键词测试搜索功能
- **发现**：选择发现分类测试发现功能
- **详情**：输入书籍 URL 测试详情解析
- **目录**：输入目录 URL 测试章节列表解析
- **正文**：输入章节 URL 测试正文内容解析

**测试流程**
1. 选择测试模式
2. 输入测试参数（关键词或 URL）
3. 点击「测试」按钮
4. 查看结果：可视化 / 解析结果 / 原始响应

**快捷操作**
- 搜索结果点击书籍 → 自动跳转详情测试
- 详情页点击「查看目录」→ 自动跳转目录测试
- 目录点击章节 → 自动跳转正文测试

### 5. 调试控制台

- 查看请求日志、解析日志、错误信息
- 支持按类别过滤日志
- 支持清空日志

### 6. AI 助手

- 开启「AI」开关后，测试结果会附加到 AI 对话
- AI 可以帮助分析规则问题并提供修复建议
- 支持配置多个 AI 服务商（GitHub Copilot、DeepSeek、Kimi 等）
- 输入网址可自动分析页面结构生成规则

## 支持的规则语法

### Legado 书源

| 规则类型 | 语法示例 |
|---------|---------|
| JSONPath | `$.data.list[*]` |
| CSS 选择器 | `div.book-item` |
| XPath | `//div[@class='item']` |
| 正则表达式 | `:regex:pattern` |
| JavaScript | `@js:code` 或 `<js>code</js>` |
| 模板变量 | `{{key}}`, `{{page}}` |

### 异次元图源

| 规则类型 | 语法示例 |
|---------|---------|
| JSONPath | `$.data[*]` |
| CSS/JSoup | `div.item@text` |
| 正则 | `regex:pattern` |
| JavaScript | `js:code` |

## 项目结构

```
src/
├── main/                 # Electron 主进程
│   ├── debug/           # 书源调试核心
│   │   ├── source-debugger.ts    # Legado 调试器
│   │   ├── yiciyuan-debugger.ts  # 异次元调试器
│   │   ├── rule-parser.ts        # 规则解析器
│   │   ├── analyze-url.ts        # URL 分析器
│   │   ├── http-client.ts        # HTTP 请求客户端
│   │   ├── cache-manager.ts      # 缓存管理
│   │   └── cookie-manager.ts     # Cookie 管理
│   ├── ai/              # AI 服务集成
│   └── services/        # 服务层
│       └── page-extraction.ts  # Electron 网页提取服务
├── renderer/            # React 渲染进程
│   ├── components/      # UI 组件
│   ├── stores/          # 状态管理
│   ├── utils/           # 工具函数
│   │   └── sourceConverter.ts    # 图源格式转换器
│   └── types/           # 类型定义
```

## 快捷键

| 快捷键 | 功能 |
|-------|------|
| `Ctrl+S` | 保存当前书源 |
| `Ctrl+B` | 格式化 JSON |
| `Ctrl+O` | 打开文件 |
| `Enter` | 执行测试（在输入框中） |

## 技术栈

- **框架**：Electron + React + TypeScript
- **UI 库**：Mantine UI
- **状态管理**：Zustand
- **解析库**：Cheerio, JSONPath-Plus

## 开源声明

本项目为**完全开源项目**，遵循 MIT 许可证。

- 源代码完全公开，可自由查看、修改和分发
- 欢迎提交 Issue 和 Pull Request
- 可用于个人学习、商业项目等任何用途

## License

MIT

## charley008 分支 · v0.2.4

本分支基于 [Tthfyth/source](https://github.com/Tthfyth/source)，主要用于编写和调试书源。

- **香色闺阁** 支持 JSON / XBS 导入导出、表格编辑、规则流程图、分类过滤器和字段提示。
- **调试结果** 可切换可视化、解析结果与原始响应，按页查看请求和字段追踪。
- **阅读书源** 改进 XPath 列表、正则替换与 JS 解析。搜索和发现支持指定页码、连续测试、重复页检测及调整解析上限。
- **阅读书源录制** 可采集搜索、详情、目录、正文及发现页，按阶段使用整合后的 Legado 知识库生成草稿。发现配置也可单独应用到当前书源。
- **网页登录** 配置登录网址后，可在独立窗口登录并同步 Cookie。普通 HTTP 与 WebView 共用该书源的会话。分享诊断前请检查其中的登录凭据。
- **目录与正文** 阅读书源可将详情页用作目录，按书源规则合并同源分页。
- **网络面板** 可筛选请求、调整列宽、查看请求与响应、TLS 信息和代理路径。
- **错误排查** 保留 HTTP 失败响应，并提示重定向导致 POST 请求体丢失的情况。

从 [v0.2.4 发布页](https://github.com/charley008/source/releases/tag/v0.2.4) 下载 Windows x64 免安装版。完整解压 ZIP 后运行 `SourceDebug.exe`，请保留同目录的资源文件。本分支仅发布 Windows x64 免安装包，macOS 和 Linux 用户可自行从源码构建。

[香色闺阁书源规则说明](docs/香色闺阁书源规则说明.md) · [Legado 书源知识库](docs/Legado书源知识库.md) · [本分支提交记录](https://github.com/charley008/source/commits/main/)
