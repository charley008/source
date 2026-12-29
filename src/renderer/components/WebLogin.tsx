import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  PasswordInput,
  Stack,
  Text,
} from '@mantine/core';

export function WebLogin({ source }: { source: any }) {
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [data, setData] = useState<{
    cookies: Electron.Cookie[];
    status: string;
  }>({ cookies: [], status: '登录' });
  async function run(action: string, index?: number, value?: string) {
    setBusy(true);
    setMessage('');
    try {
      if (!window.electron) throw Error('请使用桌面程序');
      const result = await window.electron.ipcRenderer.invoke(
        'debug:account',
        {
          ...source,
          expectedCookie:
            index === undefined
              ? undefined
              : JSON.stringify(data.cookies[index]),
        },
        action,
        index,
        value,
      );
      if (result) {
        setData(result);
        setMessage(
          result.warning ||
            (result.status === '登录失效'
              ? '书源验证未通过，请重新登录。'
              : result.status === '已同步'
                ? 'Cookie 已自动保存，可直接关闭窗口继续测试。'
                : action === 'sync' && !result.cookies.length
                  ? '当前书源地址没有可用 Cookie'
                  : ''),
        );
      }
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run('status');
  }, []);
  return (
    <>
      <Button
        size="compact-xs"
        color={
          data.status === '登录失效'
            ? 'red'
            : data.status === '已登录'
              ? 'green'
              : undefined
        }
        variant="light"
        disabled={busy}
        onClick={() => {
          setOpened(true);
          void run('list');
        }}
      >
        {data.status}
      </Button>
      <Modal
        opened={opened}
        onClose={() => {
          setOpened(false);
          setData({ ...data, cookies: [] });
        }}
        title={'书源登录 · ' + source.bookSourceName}
      >
        <Stack>
          <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
            {source.loginUrl}
          </Text>
          <Text size="sm">
            在独立窗口中手动登录，完成后返回此处同步。仅在信任该书源时登录，复制诊断可能包含
            Cookie。
          </Text>
          <Group>
            <Button disabled={busy} onClick={() => void run('open')}>
              打开登录页
            </Button>
            <Button
              disabled={busy}
              variant="light"
              onClick={() => void run('sync')}
            >
              同步并继续
            </Button>
          </Group>
          {message && <Alert>{message}</Alert>}
          <Group justify="space-between">
            <Text size="sm">书源地址 Cookie ({data.cookies.length})</Text>
            <Button
              disabled={busy}
              variant="subtle"
              color="red"
              onClick={() => void run('logout')}
            >
              清除本地登录
            </Button>
          </Group>
          {data.cookies.map((c, i) => (
            <form
              key={JSON.stringify(c)}
              onSubmit={(e) => {
                e.preventDefault();
                void run(
                  'edit',
                  i,
                  String(new FormData(e.currentTarget).get('value')),
                );
              }}
            >
              <PasswordInput
                name="value"
                autoComplete="off"
                label={c.name}
                description={c.domain! + c.path}
                defaultValue={c.value}
              />
              <Group mt="xs">
                <Button disabled={busy} size="compact-xs" type="submit">
                  保存
                </Button>
                <Button
                  disabled={busy}
                  size="compact-xs"
                  color="red"
                  variant="subtle"
                  onClick={() => void run('delete', i)}
                >
                  删除
                </Button>
              </Group>
            </form>
          ))}
        </Stack>
      </Modal>
    </>
  );
}
