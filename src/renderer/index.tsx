import { createRoot } from 'react-dom/client';
import App from './App';
import { restoreSourceFiles } from './stores/bookSourceStore';

const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);
restoreSourceFiles()
  .catch(error => console.error('恢复书源文件失败', error))
  .finally(() => root.render(<App />));

// calling IPC exposed from preload script
window.electron?.ipcRenderer.once('ipc-example', (arg) => {
  // eslint-disable-next-line no-console
  console.log(arg);
});
window.electron?.ipcRenderer.sendMessage('ipc-example', ['ping']);
