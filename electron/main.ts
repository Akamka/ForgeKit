import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execa } from 'execa';
import { spawn } from 'node:child_process';
import fsExtra from 'fs-extra';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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
    height: 740,
    icon: path.join(process.env.VITE_PUBLIC!, 'electron-vite.svg'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (VITE_DEV_SERVER_URL) win.loadURL(VITE_DEV_SERVER_URL);
  else win.loadFile(path.join(RENDERER_DIST, 'index.html'));

  win.webContents.on('did-finish-load', () => {
    win?.webContents.send('main-process-message', new Date().toLocaleString());
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') { app.quit(); win = null; } });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

/* ---------- IPC ---------- */

// выбрать папку
ipcMain.handle('pick-dir', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] });
  return canceled ? null : filePaths[0];
});

// одноразовый запуск (без оболочки, не бросаем исключение на exitCode!=0)
ipcMain.handle('run', async (_e, payload: { cmd: string; args?: string[]; cwd?: string }) => {
  const { cmd, args = [], cwd } = payload;
  const res = await execa(cmd, args, {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    shell: false,
    reject: false, // <-- важно
  });
  return { stdout: res.stdout, stderr: res.stderr, exitCode: res.exitCode ?? 0 };
});

// потоковые логи (без оболочки)
ipcMain.on('run-stream', (e, payload: { id: string; cmd: string; args?: string[]; cwd?: string }) => {
  const { id, cmd, args = [], cwd } = payload;
  const child = spawn(cmd, args, { cwd, shell: false });
  child.stdout.on('data', (d) => e.sender.send(`run-stream:data:${id}`, d.toString()));
  child.stderr.on('data', (d) => e.sender.send(`run-stream:data:${id}`, d.toString()));
  child.on('close', (code) => e.sender.send(`run-stream:done:${id}`, code ?? 0));
});

// запись/чтение файлов
ipcMain.handle('write-text-file', async (_e, payload: { filePath: string; content: string }) => {
  const { filePath, content } = payload;
  await fsExtra.ensureDir(path.dirname(filePath));
  await fsExtra.writeFile(filePath, content, 'utf8');
  return true;
});
ipcMain.handle('read-text-file', async (_e, filePath: string) => {
  try {
    const content = await fsExtra.readFile(filePath, 'utf8');
    return { ok: true, content };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

// добавить запись в hosts (Windows, UAC)
ipcMain.handle('add-hosts-entry', async (_e, payload: { host: string; ip?: string }) => {
  const ip = payload.ip || '127.0.0.1';
  const host = payload.host;
  const script = `
$hosts = "$env:SystemRoot\\System32\\drivers\\etc\\hosts"
$entry = "${ip} ${host}"
if (-not (Test-Path $hosts)) { exit 1 }
$exists = Select-String -Path $hosts -Pattern "^\\s*${ip}\\s+${host}\\s*$" -Quiet
if (-not $exists) { Add-Content -Path $hosts -Value $entry }
`;
  const cmd = [
    'Start-Process','PowerShell','-Verb','RunAs','-ArgumentList',
    `'-NoProfile','-Command',"${script.replace(/\n/g,';').replace(/"/g,'\\"')}"`,
  ].join(' ');
  try {
    await execa('powershell', ['-NoProfile', '-Command', cmd], { shell: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

// открыть URL в браузере
ipcMain.handle('open-external', async (_e, url: string) => {
  await shell.openExternal(url);
  return true;
});
