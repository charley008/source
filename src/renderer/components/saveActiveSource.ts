import { notifications } from '@mantine/notifications';
import { useBookSourceStore } from '../stores/bookSourceStore';
export async function saveActiveSource() {
  try {
    if (await useBookSourceStore.getState().saveToFile())
      notifications.show({ message: '已保存当前书源', color: 'teal' });
  } catch (error) {
    notifications.show({
      title: '保存失败',
      message: String(error),
      color: 'red',
    });
  }
}
