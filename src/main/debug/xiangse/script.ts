import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-singlefile-cjs-release-sync';
import type { Dict } from '../../../shared/xiangse';

let modulePromise:
  | ReturnType<typeof newQuickJSWASMModuleFromVariant>
  | undefined;
export async function script(
  body: string,
  config: Dict,
  params: Dict,
  result?: any,
) {
  const engine = await (modulePromise ??=
    newQuickJSWASMModuleFromVariant(variant));
  const fn = /^\s*function\s+functionName\s*\(/.test(body)
    ? body.trim().replace(/;$/, '')
    : 'function functionName(config,params,result){\n' + body + '\n}';
  const args = JSON.stringify(
    result === undefined ? [config, params] : [config, params, result],
  );
  const deadline = Date.now() + 350;
  try {
    const out = engine.evalCode(
      'JSON.stringify((' +
        fn +
        ').apply(null, JSON.parse(' +
        JSON.stringify(args) +
        ')))',
      {
        memoryLimitBytes: 24 * 1024 * 1024,
        maxStackSizeBytes: 512 * 1024,
        shouldInterrupt: () => Date.now() > deadline,
      },
    );
    return out === undefined ? undefined : JSON.parse(String(out));
  } catch (e: any) {
    const message = e.message || String(e);
    throw Error(
      /interrupt/i.test(message)
        ? '脚本超时'
        : /nativeTool|WebView|fetch|XMLHttpRequest/i.test(message)
          ? '未支持脚本接口 · ' + message
          : '脚本错误 · ' + message,
    );
  }
}
