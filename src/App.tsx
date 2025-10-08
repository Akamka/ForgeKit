import { useEffect, useRef, useState } from 'react';

export default function App() {
  const [dir, setDir] = useState<string | null>(null);
  const [name, setName] = useState('my-next-app');
  const [creating, setCreating] = useState(false);
  const [withDocker, setWithDocker] = useState(false);
  const [log, setLog] = useState('');
  const logRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [log]);

  const append = (s: string) => setLog((p) => p + s.replace(/\r\n/g, '\n'));

  const choose = async () => setDir(await window.api.pickDir());

  const runStream = (id: string, cmd: string, args: string[], cwd?: string) =>
    new Promise<number>((resolve) => {
      window.api.runStream(
        id,
        cmd,
        args,
        cwd,
        (chunk) => append(chunk),
        (code) => resolve(code)
      );
    });

  const whichPM = async (): Promise<'pnpm' | 'npm'> => {
    const { exitCode } = await window.api.run('cmd', ['/c', 'pnpm', '-v']);
    return exitCode === 0 ? 'pnpm' : 'npm';
  };

  const createNext = async () => {
    if (!dir || !name) return;
    setCreating(true);
    setLog('');

    const target = `${dir}\\${name}`;
    const pm = await whichPM();
    append(`>> Using package manager: ${pm}\n`);

    // 1) create-next-app (НЕинтерактивно)
    const code1 = await runStream(
      'cna',
      'cmd',
      [
        '/c',
        'npx',
        'create-next-app@latest',
        name,
        '--ts',
        '--eslint',
        '--tailwind',
        '--app',
        '--yes',
        '--no-interactive',
        `--use-${pm}`,
        '--no-src-dir',
        '--import-alias',
        '@/*',
      ],
      dir
    );
    if (code1 !== 0) {
      append('\n❌ create-next-app failed\n');
      setCreating(false);
      return;
    }

    // 2) дополнительные пакеты
    const installCmd = pm;
    const installArgs =
      pm === 'pnpm'
        ? ['add', 'framer-motion', '@studio-freight/lenis', 'next-seo']
        : ['install', 'framer-motion', '@studio-freight/lenis', 'next-seo'];

    const code2 = await runStream('deps', installCmd, installArgs, target);
    if (code2 !== 0) {
      append('\n❌ deps install failed\n');
      setCreating(false);
      return;
    }

    // 3) Если выбрано Docker — создать файлы и запустить compose
    if (withDocker) {
      append('\n🐳 Добавляем Docker-файлы...\n');
      const dockerfile = `# Dockerfile (Next.js)
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/package*.json ./
EXPOSE 3000
CMD ["npm", "run", "start"]
`;

      const compose = `version: "3.9"
services:
  web:
    build: .
    ports:
      - "3000:3000"
    volumes:
      - .:/app
    environment:
      - NODE_ENV=production
`;

      const fs = require('fs');
      fs.writeFileSync(`${target}\\Dockerfile`, dockerfile);
      fs.writeFileSync(`${target}\\docker-compose.yml`, compose);
      append('✅ Dockerfile и docker-compose.yml созданы.\n');

      // Проверим наличие Docker
      const { exitCode: dockerOk } = await window.api.run('cmd', ['/c', 'docker', '-v']);
      if (dockerOk === 0) {
        append('🚀 Запускаем docker compose up -d...\n');
        await runStream('docker', 'cmd', ['/c', 'docker', 'compose', 'up', '-d'], target);
        append('✅ Docker контейнер запущен.\n');
      } else {
        append('⚠️ Docker не найден, пропускаем запуск.\n');
      }
    }

    append('\n✅ Проект создан!\n');
    append(`Папка: ${target}\n`);
    append(`Дальше: cd "${target}" && ${pm} dev\n`);
    if (withDocker) append(`или docker compose up -d\n`);
    setCreating(false);
  };

  return (
    <main style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 12 }}>ForgeKit — генератор</h1>

      <div style={{ display: 'grid', gap: 12, maxWidth: 640 }}>
        <div>
          <button onClick={choose}>Выбрать папку назначения…</button>
          <div style={{ marginTop: 6, opacity: 0.8 }}>{dir ?? 'Папка не выбрана'}</div>
        </div>

        <label>
          Имя проекта:
          <input
            value={name}
            onChange={(e) => setName(e.target.value.replace(/[^\w-]/g, ''))}
            style={{ marginLeft: 8, padding: '6px 8px' }}
          />
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input type="checkbox" checked={withDocker} onChange={(e) => setWithDocker(e.target.checked)} />
          Создать с Docker
        </label>

        <button disabled={!dir || creating || !name} onClick={createNext}>
          {creating ? 'Создаю…' : 'Создать Next.js (TS + Tailwind + анимации)'}
        </button>
      </div>

      <pre
        ref={logRef}
        style={{
          marginTop: 16,
          background: '#0b0b0b',
          color: '#c0ffc0',
          padding: 12,
          borderRadius: 8,
          maxHeight: 380,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
        }}
      >
        {log || 'Логи появятся здесь…'}
      </pre>
    </main>
  );
}
