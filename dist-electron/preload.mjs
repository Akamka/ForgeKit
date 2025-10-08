"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("api", {
  // выбрать директорию
  pickDir: () => electron.ipcRenderer.invoke("pick-dir"),
  // разовый запуск команды (ждём завершения, получаем stdout/stderr)
  run: (cmd, args = [], cwd) => electron.ipcRenderer.invoke("run", { cmd, args, cwd }),
  // потоковые логи длительных процессов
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
  }
});
