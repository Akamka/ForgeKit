"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("api", {
  pickDir: () => electron.ipcRenderer.invoke("pick-dir"),
  run: (cmd, args = [], cwd) => electron.ipcRenderer.invoke("run", { cmd, args, cwd }),
  runStream: (id, cmd, args = [], cwd, onData, onDone) => {
    electron.ipcRenderer.send("run-stream", { id, cmd, args, cwd });
    const dataCh = `run-stream:data:${id}`;
    const doneCh = `run-stream:done:${id}`;
    const dataHandler = (_, s) => onData == null ? void 0 : onData(s);
    const doneHandler = (_, code) => {
      electron.ipcRenderer.removeAllListeners(dataCh);
      electron.ipcRenderer.removeAllListeners(doneCh);
      onDone == null ? void 0 : onDone(code);
    };
    electron.ipcRenderer.on(dataCh, dataHandler);
    electron.ipcRenderer.on(doneCh, doneHandler);
  },
  writeTextFile: (filePath, content) => electron.ipcRenderer.invoke("write-text-file", { filePath, content }),
  readTextFile: (filePath) => electron.ipcRenderer.invoke("read-text-file", filePath),
  addHostsEntry: (host, ip) => electron.ipcRenderer.invoke("add-hosts-entry", { host, ip }),
  openExternal: (url) => electron.ipcRenderer.invoke("open-external", url)
});
