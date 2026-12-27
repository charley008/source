export type Diagnosis = {
  level: 'success' | 'warning' | 'error';
  message: string;
};

type Issue = { field: string; error?: string };

export function diagnose(
  mode: string,
  body: string,
  items: unknown,
  issues: Issue[],
): Diagnosis {
  if (/<body[^>]*>\s*Access denied\.?\s*<\/body>/i.test(body)) {
    return { level: 'warning', message: '网站拒绝访问（Access denied），未返回预期内容。请检查请求日志和站点验证信息。' };
  }
  const failure = issues.find(issue => issue.error);
  if (failure) {
    const error = failure.error!;
    let title = '调试器内部解析异常';
    if (/unknown pseudo|unsupported|not supported|not implemented|unknown function|not yet implemented/i.test(error)) {
      title = '调试器尚未支持该语法，或名称拼写有误';
    } else if (/not valid JSON|in JSON|JSON at position|Unexpected end of JSON/i.test(error)) {
      return { level: 'warning', message: '🟡 响应不是有效的 JSON，请检查原始响应和规则类型。' };
    } else if (/syntax|invalid regular expression|unmatched|unclosed|unterminated|\bexpected\b|missing selector|did not terminate|empty sub-selector|attribute selector|successive traversals|xpath parse|规则为空/i.test(error)) {
      title = '书源规则语法错误';
    } else if (/JavaScript/i.test(error)) {
      title = '书源 JavaScript 执行失败';
    }
    return { level: 'error', message: '🔴 ' + title + ' · ' + failure.field + ' · ' + error.slice(0, 240) };
  }

  const entries = Array.isArray(items) ? items : [items];
  const count = entries.filter(item => item && (typeof item === 'object'
    ? Object.values(item).some(Boolean) : String(item).trim())).length;
  const fields = [...new Set(issues.map(issue => issue.field))];
  if (!count) {
    if (/<title[^>]*>\s*(loading\b|加载中|正在加载|just a moment)|enable javascript|请开启\s*JavaScript/i.test(body)) {
      return { level: 'warning', message: '🟡 请求成功，页面可能需要 JavaScript 渲染或验证。请检查 WebView 加载后的响应。' };
    }
    const target = fields.join('、') || ({ search: 'bookList', explore: 'bookList', toc: 'chapterList', detail: '详情字段', content: 'content' } as Record<string, string>)[mode];
    return { level: 'warning', message: '🟡 请求成功，未匹配到 ' + target + '。请核对原始响应、规则和当前页是否有数据。' };
  }
  if (fields.length) {
    return { level: 'warning', message: '🟡 已解析 ' + count + ' 条，部分记录未匹配到字段 ' + fields.join('、') + '。页面可能未提供这些值。' };
  }
  return { level: 'success', message: '🟢 请求成功，规则匹配正常，解析到 ' + count + ' 条数据。' };
}
