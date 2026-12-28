import { renderElectronWebView } from '../debug/electron-webview';

// 页面内容结构
export interface PageContent {
  url: string;
  title: string;
  // 完整的 body HTML（压缩后）
  bodyHtml: string;
  // 关键区域的完整 HTML
  sections: {
    name: string;
    selector: string;
    html: string;
  }[];
  // 页面特征
  features: {
    hasPagination: boolean;
    usesLazyLoad: boolean;
    dynamicLoading: boolean;
    hasLogin: boolean;
    isEncrypted: boolean;
    charset: string;
  };
  // 示例数据
  samples: {
    bookTitles: string[];
    chapterTitles: string[];
    sampleText: string;
  };
}

// 简化后的内容（用于发送给 AI）
export interface SimplifiedContent {
  url: string;
  title: string;
  // 完整页面 HTML（压缩后，限制长度）
  html: string;
  // 关键区域
  sections: {
    name: string;
    selector: string;
    html: string;
  }[];
  features: PageContent['features'];
  samples: PageContent['samples'];
}

export class PageExtractionService {
  async extractPageContent(url: string): Promise<PageContent> {
    const response = await renderElectronWebView({
      url,
      sourceKey: 'page-extraction:' + new URL(url).origin,
      javaScript: `JSON.stringify((${extractStructure.toString()})())`,
      timeout: 30000,
    });
    if (!response.success || !response.body) {
      throw new Error(response.error || '网页提取失败');
    }
    return JSON.parse(response.body);
  }

  /**
   * 智能截取文本内容
   * 如果内容过长，截取开头、中间、尾部三段
   * @param text 原始文本
   * @param maxLength 最大长度
   * @param sectionRatio 各段比例 [开头, 中间, 尾部]，默认 [0.4, 0.3, 0.3]
   */
  private smartTruncate(
    text: string,
    maxLength: number,
    sectionRatio: [number, number, number] = [0.4, 0.3, 0.3]
  ): string {
    if (text.length <= maxLength) {
      return text;
    }

    const [headRatio, midRatio, tailRatio] = sectionRatio;
    const headLen = Math.floor(maxLength * headRatio);
    const midLen = Math.floor(maxLength * midRatio);
    const tailLen = Math.floor(maxLength * tailRatio);

    // 开头部分
    const head = text.slice(0, headLen);

    // 中间部分（从文本中间位置开始）
    const midStart = Math.floor((text.length - midLen) / 2);
    const mid = text.slice(midStart, midStart + midLen);

    // 尾部部分
    const tail = text.slice(-tailLen);

    // 用分隔符连接，便于 AI 理解
    return `${head}\n\n... [省略 ${text.length - maxLength} 字符，以下为中间部分] ...\n\n${mid}\n\n... [以下为尾部] ...\n\n${tail}`;
  }

  /**
   * 简化内容，用于发送给 AI
   * @param maxHtmlLength 完整HTML的最大长度（默认30000字符）
   * @param smartTruncateEnabled 是否启用智能截取（默认true）
   */
  simplifyContent(
    content: PageContent,
    maxHtmlLength = 30000,
    smartTruncateEnabled = true
  ): SimplifiedContent {
    // 处理完整页面 HTML
    let html: string;
    if (smartTruncateEnabled && content.bodyHtml.length > maxHtmlLength) {
      html = this.smartTruncate(content.bodyHtml, maxHtmlLength);
    } else {
      html = content.bodyHtml.slice(0, maxHtmlLength);
    }

    // 处理各区域 HTML
    const maxSectionLength = 5000;
    const sections = content.sections.map(s => ({
      name: s.name,
      selector: s.selector,
      html: smartTruncateEnabled && s.html.length > maxSectionLength
        ? this.smartTruncate(s.html, maxSectionLength, [0.5, 0.2, 0.3])
        : s.html.slice(0, maxSectionLength)
    }));

    // 处理示例文本
    const maxSampleLength = 500;
    const samples = {
      ...content.samples,
      sampleText: smartTruncateEnabled && content.samples.sampleText.length > maxSampleLength
        ? this.smartTruncate(content.samples.sampleText, maxSampleLength, [0.5, 0.2, 0.3])
        : content.samples.sampleText.slice(0, maxSampleLength)
    };

    return {
      url: content.url,
      title: content.title,
      html,
      sections,
      features: content.features,
      samples,
    };
  }

}

function extractStructure(): PageContent {
  /**
   * 压缩 HTML，移除无用内容但保留完整结构
   */
  const compressHtml = (html: string): string => {
    return html
      // 移除 script 和 style 标签及内容
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
      // 移除注释
      .replace(/<!--[\s\S]*?-->/g, '')
      // 移除 SVG 内容（保留标签）
      .replace(/<svg[\s\S]*?<\/svg>/gi, '<svg/>')
      // 压缩空白
      .replace(/\s+/g, ' ')
      .replace(/>\s+</g, '><')
      // 移除空属性
      .replace(/\s+(?:onclick|onload|onerror|onmouseover)="[^"]*"/gi, '')
      .trim();
  };

  /**
   * 获取元素的完整 HTML（压缩后）
   */
  const getElementHtml = (el: Element | null, maxLength = 5000): string => {
    if (!el) return '';
    const html = el.outerHTML || '';
    const compressed = compressHtml(html);
    return compressed.slice(0, maxLength);
  };

  /**
   * 获取选择器路径
   */
  const getSelectorPath = (el: Element): string => {
    const parts: string[] = [];
    let current: Element | null = el;
    let depth = 0;

    while (current && current !== document.body && depth < 5) {
      const tag = current.tagName.toLowerCase();
      const id = current.id;
      const classes = Array.from(current.classList)
        .filter(c => c && !c.match(/^(clearfix|cf|row|col-|container|wrapper|\d+|ng-|js-|is-|has-|active|show|hide)/))
        .slice(0, 3);

      if (id && !id.match(/^\d/)) {
        parts.unshift(`#${id}`);
        break;
      } else if (classes.length) {
        parts.unshift(`.${classes.join('.')}`);
      } else {
        parts.unshift(tag);
      }

      current = current.parentElement;
      depth++;
    }

    return parts.join(' ');
  };

  // 关键区域选择器配置
  const sectionSelectors = [
    { name: 'searchResult', selectors: ['.search-result', '.search-list', '#search-result', '.result-list', '[class*="search-item"]', '.modern-search-results'] },
    { name: 'bookList', selectors: ['.book-list', '.novel-list', '.book-card', '[class*="book-item"]', '.rank-list', '.list-content'] },
    { name: 'bookInfo', selectors: ['.book-info', '.book-detail', '.detail-info', '#bookinfo', '[class*="detail"]', '.info-section'] },
    { name: 'chapterList', selectors: ['.chapter-list', '#chapter-list', '.catalog', '#catalog', '[class*="chapter-item"]', '.modern-chapters-grid'] },
    { name: 'content', selectors: ['#content', '.content', '.chapter-content', '#chaptercontent', '.read-content', '.article-content'] },
    { name: 'pagination', selectors: ['.pagination', '.page-nav', '.pager', '[class*="page-"]'] },
  ];

  // 提取关键区域
  const sections: { name: string; selector: string; html: string }[] = [];
  for (const { name, selectors } of sectionSelectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        sections.push({
          name,
          selector: getSelectorPath(el),
          html: getElementHtml(el, 8000) // 每个区域最多8000字符
        });
        break;
      }
    }
  }

  // 获取完整 body HTML（压缩后）
  const bodyHtml = compressHtml(document.body.innerHTML).slice(0, 50000); // 最多50000字符

  // 提取页面特征
  const features = {
    hasPagination: !!(
      document.querySelector('.next, .pagination, .page-next, [class*="page"]') ||
      document.querySelector('a[href*="page="], a[href*="_2.html"]')
    ),
    usesLazyLoad: !!(
      document.querySelector('[data-src], [data-original], [data-lazy], .lazy')
    ),
    dynamicLoading: !!(
      document.querySelector('.load-more, .ajax-load, [data-ajax], .infinite-scroll')
    ),
    hasLogin: !!(
      document.querySelector('.login, #login, [class*="login"], input[type="password"]')
    ),
    isEncrypted: !!(
      document.querySelector('[class*="encrypt"], [id*="encrypt"]') ||
      document.body.innerHTML.includes('decrypt') ||
      document.body.innerHTML.includes('加密')
    ),
    charset: document.characterSet
  };

  // 提取示例数据
  const bookTitles: string[] = [];
  const chapterTitles: string[] = [];

  // 尝试提取书名
  document.querySelectorAll('a[href*="book"], a[href*="novel"], .book-name, .book-title, h3 a, h2 a').forEach((el, i) => {
    if (i < 10 && el.textContent?.trim()) {
      const text = el.textContent.trim();
      if (text.length > 2 && text.length < 100 && !bookTitles.includes(text)) {
        bookTitles.push(text);
      }
    }
  });

  // 尝试提取章节名
  document.querySelectorAll('a[href*="chapter"], a[href*="read"], .chapter-name, .chapter-title').forEach((el, i) => {
    if (i < 10 && el.textContent?.trim()) {
      const text = el.textContent.trim();
      if (text.length > 2 && text.length < 100 && !chapterTitles.includes(text)) {
        chapterTitles.push(text);
      }
    }
  });

  // 提取正文示例
  let sampleText = '';
  const contentEl = document.querySelector('#content, .content, .chapter-content, .read-content, #chaptercontent');
  if (contentEl) {
    sampleText = contentEl.textContent?.trim().slice(0, 500) || '';
  }

  return {
    url: window.location.href,
    title: document.title,
    bodyHtml,
    sections,
    features,
    samples: {
      bookTitles: bookTitles.slice(0, 10),
      chapterTitles: chapterTitles.slice(0, 10),
      sampleText
    }
  };

}
