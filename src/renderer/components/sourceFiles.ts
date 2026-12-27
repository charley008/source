import { Doc, pretty } from '../../shared/xiangse';
export const storage = 'xs.documents.1';
export async function download(data: any, name: string) {
  const api = window.fileApi!;
  const file = await api.selectSavePath(name);
  if (!file.success || !file.filePath) return '';
  const ext = name.split('.').pop()!;
  if (!file.filePath.toLowerCase().endsWith('.' + ext))
    throw Error('请选择 .' + ext + ' 文件');
  const r = await api.saveSourceToFile(file.filePath, pretty(data));
  if (!r.success) throw Error(r.error);
  return '已导出 ' + file.filePath;
}
export function load(): { docs: Doc[]; selected: string } {
  return JSON.parse(
    localStorage.getItem(storage) || '{"docs":[],"selected":""}',
  );
}
