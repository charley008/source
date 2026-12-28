import { notifications } from '@mantine/notifications';
import { useBookSourceStore } from '../stores/bookSourceStore';
export async function saveActiveSource(asCopy = false) {
  try {
    if (!(await useBookSourceStore.getState().saveToFile(asCopy))) return false;
    notifications.show({ message: '已保存当前书源', color: 'teal' });
    return true;
  } catch (error) {
    notifications.show({
      title: '保存失败',
      message: String(error),
      color: 'red',
    });
    return false;
  }
}

export async function canLeaveDraft() {
  if (!useBookSourceStore.getState().isModified) return true;
  const choice = await window.fileApi?.confirmDraft();
  if (choice === 1) return true;
  return (
    choice === 0 &&
    (await saveActiveSource()) &&
    !useBookSourceStore.getState().isModified
  );
}
