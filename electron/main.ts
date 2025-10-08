import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execa } from 'execa';
import { spawn } from 'node:child_process';
import fsExtra from 'fs-extra';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Пути сборки/рендера (как в electron-vite)
process.env.APP_ROOT = path.join(__dirname, '..');
export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL'];
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron');
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist');
process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST;

let win: BrowserWindow | null = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 720,
    icon: path.join(process.env.VITE_PUBLIC!, 'electron-vite.svg'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'));
  }

  win.webContents.on('did-finish-load', () => {
    win?.webContents.send('main-process-message', new Date().toLocaleString());
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
    win = null;
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

/* ---------- IPC handlers ---------- */

// 1) Диалог выбора папки
ipcMain.handle('pick-dir', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
    properties: ['openDirectory', 'createDirectory'],
  });
  return canceled ? null : filePaths[0];
});

// 2) Разовый запуск команды
ipcMain.handle(
  'run',
  async (_e, payload: { cmd: string; args?: string[]; cwd?: string }) => {
    const { cmd, args = [], cwd } = payload;
    const res = await execa(cmd, args, {
      cwd,
      stdout: 'pipe',
      stderr: 'pipe',
      shell: process.platform === 'win32',
    });
    return { stdout: res.stdout, stderr: res.stderr, exitCode: res.exitCode ?? 0 };
  }
);

// 3) Потоковые логи длительных процессов
ipcMain.on(
  'run-stream',
  (e, payload: { id: string; cmd: string; args?: string[]; cwd?: string }) => {
    const { id, cmd, args = [], cwd } = payload;
    const child = spawn(cmd, args, {
      cwd,
      shell: process.platform === 'win32',
    });
    child.stdout.on('data', (d) =>
      e.sender.send(`run-stream:data:${id}`, d.toString())
    );
    child.stderr.on('data', (d) =>
      e.sender.send(`run-stream:data:${id}`, d.toString())
    );
    child.on('close', (code) =>
      e.sender.send(`run-stream:done:${id}`, code ?? 0)
    );
  }
);

// 4) Запись текстового файла (безопасно из main)
ipcMain.handle(
  'write-text-file',
  async (_e, payload: { filePath: string; content: string }) => {
    const { filePath, content } = payload;
    await fsExtra.ensureDir(path.dirname(filePath));
    await fsExtra.writeFile(filePath, content, 'utf8');
    return true;
  }
);
