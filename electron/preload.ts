import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  pickDir: () => ipcRenderer.invoke('pick-dir') as Promise<string | null>,

  run: (cmd: string, args: string[] = [], cwd?: string) =>
    ipcRenderer.invoke('run', { cmd, args, cwd }) as Promise<{ stdout: string; stderr: string; exitCode: number }>,

  runStream: (
    id: string,
    cmd: string,
    args: string[] = [],
    cwd?: string,
    onData?: (chunk: string) => void,
    onDone?: (code: number) => void
  ) => {
    ipcRenderer.send('run-stream', { id, cmd, args, cwd });
    const dataCh = `run-stream:data:${id}`;
    const doneCh = `run-stream:done:${id}`;
    const dataHandler = (_: unknown, s: string) => onData?.(s);
    const doneHandler = (_: unknown, code: number) => {
      ipcRenderer.removeAllListeners(dataCh);
      ipcRenderer.removeAllListeners(doneCh);
      onDone?.(code);
    };
    ipcRenderer.on(dataCh, dataHandler);
    ipcRenderer.on(doneCh, doneHandler);
  },

  writeTextFile: (filePath: string, content: string) => ipcRenderer.invoke('write-text-file', { filePath, content }),
  readTextFile: (filePath: string) => ipcRenderer.invoke('read-text-file', filePath),

  addHostsEntry: (host: string, ip?: string) => ipcRenderer.invoke('add-hosts-entry', { host, ip }),
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
});
