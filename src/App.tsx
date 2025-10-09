import { useEffect, useRef, useState } from 'react';
import './styles/forgekit.css';
type LvMode = 'multi' | 'single';
type Profile = 'dev' | 'prod' | 'demo';

export default function App() {
  // ===== Общие =====
  const [dir, setDir] = useState<string | null>(null);
  const [log, setLog] = useState('');
  const [profile, setProfile] = useState<Profile>('dev');
  const [creatingNext, setCreatingNext] = useState(false);
  const [creatingLaravel, setCreatingLaravel] = useState(false);
  const logRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [log]);

  const append = (s: string) => setLog((p) => p + s.replace(/\r\n/g, '\n'));
  const choose = async () => setDir(await window.api.pickDir());

  const runStream = (id: string, cmd: string, args: string[], cwd?: string) =>
    new Promise<number>((resolve) => {
      window.api.runStream(id, cmd, args, cwd, (chunk) => append(chunk), (code) => resolve(code));
    });

  //* пакетный менеджер — через cmd, иначе pnpm.cmd не найдётся при shell:false
  const whichPM = async (): Promise<'pnpm' | 'npm'> => {
    const { exitCode } = await window.api.run('cmd', ['/c', 'pnpm', '-v']);
    return exitCode === 0 ? 'pnpm' : 'npm';
  };

  //* запись в hosts + flush + проверка (не фатально, если ping не прошёл)
  const ensureHosts = async (host: string) => {
    const r4 = await window.api.addHostsEntry(host, '127.0.0.1');
    const r6 = await window.api.addHostsEntry(host, '::1');
    await window.api.run('ipconfig', ['/flushdns']);
    const ping = await window.api.run('ping', ['-n', '1', host]);
    const ok = r4.ok || r6.ok || ping.exitCode === 0;
    append(
      ok
        ? `📝 hosts: привязал ${host} → 127.0.0.1/::1\n`
        : `⚠️ Не удалось обновить hosts для ${host} (запусти от Админа / отключи Secure DNS)\n`
    );
    return ok;
  };

  //* безопасное открытие ссылки
  const openSafe = async (url: string) => {
    try {
      await window.api.openExternal(url);
    } catch (e) {
      append(`⚠️ Не удалось открыть ${url}: ${String(e)}\n`);
    }
  };

  //* ===== Next.js =====
  const [nxName, setNxName] = useState('my-next-app');
  const [nxContainer, setNxContainer] = useState('next_web');
  const [nxHost, setNxHost] = useState('app.local');
  const [nxPort, setNxPort] = useState(3000);
  const [nxWithDocker, setNxWithDocker] = useState(false);
  const [nxWriteHosts, setNxWriteHosts] = useState(true);
  const [nxApiUrl, setNxApiUrl] = useState('http://api.local:8080');

  //* ===== Laravel =====
  const [lvName, setLvName] = useState('my-laravel-app');
  const [lvContainer, setLvContainer] = useState('laravel_app');
  const [lvHost, setLvHost] = useState('api.local');
  const [lvPort, setLvPort] = useState(8080);
  const [lvDbPort, setLvDbPort] = useState(3307);
  const [lvWriteHosts, setLvWriteHosts] = useState(true);
  const [lvMode, setLvMode] = useState<LvMode>('multi');
  const [lvEmbedDb, setLvEmbedDb] = useState(false);

  //* Профили
  const applyProfile = (p: Profile) => {
    setProfile(p);
    if (p === 'dev') {
      setNxWithDocker(false);
      setLvMode('multi');
      setLvEmbedDb(false);
    } else if (p === 'prod') {
      setNxWithDocker(true);
      setLvMode('multi');
      setLvEmbedDb(false);
    } else {
      setNxWithDocker(false);
      setLvMode('single');
      setLvEmbedDb(true);
    }
  };

  //! ===== Создание Next =====
  const createNext = async () => {
    if (!dir || !nxName) return;
    setCreatingNext(true);
    setLog('');
    try {
      const target = `${dir}\\${nxName}`;
      const pm = await whichPM();
      append(`>> Using package manager: ${pm}\n`);

      // scaffold — ВАЖНО: через cmd /c npx …
      const code1 = await runStream(
        'cna',
        'cmd',
        [
          '/c',
          'npx',
          'create-next-app@latest',
          nxName,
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
        setCreatingNext(false);
        return;
      }

      // deps — тоже через cmd /c <pm> …
      const installArgs =
        pm === 'pnpm'
          ? ['add', 'framer-motion', 'lenis', 'next-seo']
          : ['install', 'framer-motion', 'lenis', 'next-seo'];
      const code2 = await runStream('deps', 'cmd', ['/c', pm, ...installArgs], target);
      if (code2 !== 0) {
        append('\n❌ deps install failed\n');
        setCreatingNext(false);
        return;
      }

      // .env.local
      await window.api.writeTextFile(`${target}\\.env.local`, `NEXT_PUBLIC_API_URL=${nxApiUrl}\n`);
      append('📝 .env.local записан (NEXT_PUBLIC_API_URL).\n');

      // фиксируем порт
      try {
        const pkgPath = `${target}\\package.json`;
        const r = await window.api.readTextFile(pkgPath);
        if (r.ok && r.content) {
          const pkg = JSON.parse(r.content);
          const currentDev = String(pkg.scripts?.dev ?? 'next dev');
          const hasPort = /\s(-p|--port)\s+\d+/.test(currentDev);
          const newDev = hasPort ? currentDev.replace(/\s(-p|--port)\s+\d+/, ` -p ${nxPort}`) : `${currentDev} -p ${nxPort}`;
          pkg.scripts = { ...pkg.scripts, dev: newDev };
          await window.api.writeTextFile(pkgPath, JSON.stringify(pkg, null, 2));
          append(`📝 package.json: scripts.dev = "${newDev}"\n`);
        }
      } catch (e) {
        append(`⚠️ Ошибка правки package.json: ${String(e)}\n`);
      }

      // Dev без Docker — запускаем в новом окне (через cmd)
      append('▶️ Запускаю Next dev-сервер в отдельном окне…\n');
      const runner = (await whichPM()) === 'pnpm' ? ['pnpm', 'run', 'dev'] : ['npm', 'run', 'dev'];
      await window.api.run('cmd', ['/c', 'start', '', 'cmd', '/k', runner.join(' ')], target);

      if (nxWriteHosts) await ensureHosts(nxHost);

      append('\n✅ Next-проект создан!\n');
      await openSafe(`http://${nxHost}:${nxPort}`);
      await openSafe(`http://localhost:${nxPort}`);
    } catch (e) {
      append(`\n❌ Ошибка createNext: ${String(e)}\n`);
    } finally {
      setCreatingNext(false);
    }
  };

  //! ===== Создание Laravel =====
  const createLaravel = async () => {
    if (!dir || !lvName) return;
    setCreatingLaravel(true);
    setLog('');
    try {
      const target = `${dir}\\${lvName}`;
      append('>> Создаю Laravel через Docker (composer:2)…\n');

      // scaffold во временном контейнере
      const cid = `forgekit_laravel_${Date.now()}`;
      const cCreate = await runStream(
        'lv-c-create',
        'docker',
        ['create', '--name', cid, 'composer:2', 'sh', '-lc', 'composer create-project laravel/laravel /app'],
        dir
      );
      if (cCreate !== 0) {
        append('\n❌ Не удалось создать временный контейнер composer\n');
        return;
      }
      const cStart = await runStream('lv-c-start', 'docker', ['start', '-a', cid], dir);
      if (cStart !== 0) {
        append('\n❌ composer create-project завершился с ошибкой\n');
        await runStream('lv-c-rm', 'docker', ['rm', '-f', cid], dir);
        return;
      }

      const targetPs = target.replace(/\\/g, '/');

      // Создаём папку назначения PowerShell'ем
      await runStream(
        'mkdir-target',
        'powershell',
        ['-NoProfile', '-Command', `New-Item -ItemType Directory -Force -Path "${targetPs}" | Out-Null`],
        dir
      );

      // Копируем из контейнера
      const cCp = await runStream('lv-c-cp', 'docker', ['cp', `${cid}:/app/.`, target], dir);
      await runStream('lv-c-rm', 'docker', ['rm', '-f', cid], dir);
      if (cCp !== 0) {
        append('\n❌ Не удалось скопировать файлы Laravel из контейнера\n');
        return;
      }
      append('✅ Каркас Laravel развернут и скопирован на диск.\n');

      // Docker файлы
      append(`\n🐳 Генерирую Docker-файлы для Laravel (${lvMode === 'multi' ? 'Multi' : `Single${lvEmbedDb ? '+DB' : ''}`})…\n`);
      if (lvMode === 'multi') {
        const phpDockerfile = `FROM php:8.3-fpm-alpine
RUN apk add --no-cache bash icu-dev libxml2-dev oniguruma-dev $PHPIZE_DEPS
RUN docker-php-ext-install pdo pdo_mysql mbstring xml bcmath
WORKDIR /var/www/html
`;
        const nginxConf = `server {
  listen 80;
  server_name _;
  root /var/www/html/public;
  index index.php index.html;
  location / { try_files $uri $uri/ /index.php?$query_string; }
  location ~ \\.php$ {
    fastcgi_pass app:9000;
    fastcgi_index index.php;
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
  }
}
`;
        const compose = `name: ${lvContainer}
services:
  app:
    container_name: ${lvContainer}-app
    build: ./docker/php
    volumes:
      - ./:/var/www/html
    depends_on: [db]
  web:
    container_name: ${lvContainer}-web
    image: nginx:1.25-alpine
    ports:
      - "${lvPort}:80"
    volumes:
      - ./:/var/www/html
      - ./docker/nginx/default.conf:/etc/nginx/conf.d/default.conf
    depends_on: [app]
  db:
    container_name: ${lvContainer}-db
    image: mysql:8
    environment:
      MYSQL_DATABASE: app
      MYSQL_USER: app
      MYSQL_PASSWORD: app
      MYSQL_ROOT_PASSWORD: root
    ports:
      - "${lvDbPort}:3306"
    volumes:
      - db_data:/var/lib/mysql
volumes:
  db_data:
`;
        const dockerignore = `# Generated by ForgeKit
.git
node_modules
vendor
storage/logs
storage/framework/*
.env
docker-compose.yml
.vscode
`;
        await window.api.writeTextFile(`${target}\\docker\\php\\Dockerfile`, phpDockerfile);
        await window.api.writeTextFile(`${target}\\docker\\nginx\\default.conf`, nginxConf);
        await window.api.writeTextFile(`${target}\\docker-compose.yml`, compose);
        await window.api.writeTextFile(`${target}\\.dockerignore`, dockerignore);
      } else {
        const dockerfileSingle = `FROM alpine:3.20
RUN apk add --no-cache php83 php83-fpm php83-pdo php83-pdo_mysql php83-mbstring php83-xml php83-openssl php83-curl php83-tokenizer php83-ctype php83-fileinfo \\
    nginx supervisor bash curl
${lvEmbedDb ? 'RUN apk add --no-cache mariadb mariadb-client && mkdir -p /run/mysqld /var/lib/mysql && chown -R mysql:mysql /var/lib/mysql /run/mysqld' : ''}
WORKDIR /var/www/html
COPY docker/nginx/default.conf /etc/nginx/http.d/default.conf
COPY docker/supervisord.conf /etc/supervisord.conf
RUN adduser -D -u 1000 app && chown -R app:app /var/www/html
USER app
EXPOSE 80 ${lvEmbedDb ? '3306' : ''}
CMD ["supervisord","-c","/etc/supervisord.conf"]
`;
        const nginxSingle = `server {
  listen 80;
  server_name _;
  root /var/www/html/public;
  index index.php index.html;
  location / { try_files $uri $uri/ /index.php?$query_string; }
  location ~ \\.php$ {
    fastcgi_pass unix:/run/php-fpm.sock;
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
  }
}
`;
        const supervisor = `[supervisord]
nodaemon=true
[program:php-fpm]
command=php-fpm83 -F -y /etc/php83/php-fpm.conf
stdout_logfile=/dev/stdout
stderr_logfile=/dev/stderr
autorestart=true
[program:nginx]
command=nginx -g "daemon off;"
stdout_logfile=/dev/stdout
stderr_logfile=/dev/stderr
autorestart=true
${lvEmbedDb ? `
[program:mariadb]
command=/usr/bin/mariadbd --user=mysql --datadir=/var/lib/mysql --socket=/run/mysqld/mysqld.sock
stdout_logfile=/dev/stdout
stderr_logfile=/dev/stderr
autorestart=true
` : ''}`.trim() + '\n';
        const composeSingle = `name: ${lvContainer}
services:
  web:
    container_name: ${lvContainer}-one
    build: .
    ports:
      - "${lvPort}:80"
    volumes:
      - ./:/var/www/html
`;
        const dockerignoreSingle = `# Generated by ForgeKit (single)
.git
node_modules
vendor
storage/logs
storage/framework/*
.env
docker-compose.yml
.vscode
`;
        await window.api.writeTextFile(`${target}\\docker\\nginx\\default.conf`, nginxSingle);
        await window.api.writeTextFile(`${target}\\docker\\supervisord.conf`, supervisor);
        await window.api.writeTextFile(`${target}\\Dockerfile`, dockerfileSingle);
        await window.api.writeTextFile(`${target}\\docker-compose.yml`, composeSingle);
        await window.api.writeTextFile(`${target}\\.dockerignore`, dockerignoreSingle);
      }

      append('✅ Docker файлы записаны.\n');

      // .env — гарантированно создаём/обновляем
      const envPath = `${target}\\.env`;
      const envExamplePath = `${target}\\.env.example`;
      const envRes = await window.api.readTextFile(envPath);
      let envContent: string;

      if (envRes.ok && envRes.content) {
        envContent = envRes.content;
      } else {
        const envExample = await window.api.readTextFile(envExamplePath);
        if (envExample.ok && envExample.content) {
          envContent = envExample.content;
          append('ℹ️ .env не найден — берём .env.example как основу.\n');
        } else {
          envContent = '';
          append('⚠️ .env и .env.example не найдены — создаю пустой .env.\n');
        }
      }

      const setOrAdd = (src: string, key: string, val: string) => {
        const re = new RegExp(`^${key}=.*$`, 'm');
        if (re.test(src)) return src.replace(re, `${key}=${val}`);
        return (src.trimEnd() + `\n${key}=${val}\n`);
      };

      let env = envContent;
      env = setOrAdd(env, 'APP_URL', `http://${lvHost}:${lvPort}`);

      if (lvMode === 'multi') {
        env = setOrAdd(env, 'DB_CONNECTION', 'mysql');
        env = setOrAdd(env, 'DB_HOST', 'db');
        env = setOrAdd(env, 'DB_PORT', '3306');
        env = setOrAdd(env, 'DB_DATABASE', 'app');
        env = setOrAdd(env, 'DB_USERNAME', 'app');
        env = setOrAdd(env, 'DB_PASSWORD', 'app');
      } else if (lvEmbedDb) {
        env = setOrAdd(env, 'DB_CONNECTION', 'mysql');
        env = setOrAdd(env, 'DB_HOST', '127.0.0.1');
        env = setOrAdd(env, 'DB_PORT', '3306');
        env = setOrAdd(env, 'DB_DATABASE', 'app');
        env = setOrAdd(env, 'DB_USERNAME', 'app');
        env = setOrAdd(env, 'DB_PASSWORD', 'app');
      }

      // ВАЖНО: сессии в файл, чтобы не требовалась таблица sessions
      env = setOrAdd(env, 'SESSION_DRIVER', 'file');

      await window.api.writeTextFile(envPath, env);
      append('📝 .env создан/обновлён.\n');

      // hosts (не фатально, если не получилось)
      if (lvWriteHosts) await ensureHosts(lvHost);

      // docker compose up + ключ + миграции
      const { exitCode: dockerOk } = await window.api.run('docker', ['-v']);
      if (dockerOk === 0) {
        append('🚀 docker compose up -d --build…\n');
        const codeUp = await runStream('lv-up', 'docker', ['compose', 'up', '-d', '--build'], target);
        if (codeUp !== 0) {
          append('❌ Ошибка docker compose up (Laravel)\n');
          return;
        }
        const svc = lvMode === 'multi' ? 'app' : 'web';
        append('🔑 php artisan key:generate…\n');
        await runStream('lv-key', 'docker', ['compose', 'exec', '-T', svc, 'php', 'artisan', 'key:generate'], target);

        // миграции
        append('🗄️ php artisan migrate --force…\n');
        await runStream('lv-migrate', 'docker', ['compose', 'exec', '-T', svc, 'php', 'artisan', 'migrate', '--force'], target);

        append('✅ Laravel поднят.\n');
      } else {
        append('⚠️ Docker недоступен в PATH — пропускаю запуск контейнеров.\n');
      }

      append('\n✅ Laravel-проект создан!\n');
      await openSafe(`http://${lvHost}:${lvPort}`);
      await openSafe(`http://localhost:${lvPort}`);
    } catch (e) {
      append(`\n❌ Ошибка createLaravel: ${String(e)}\n`);
    } finally {
      setCreatingLaravel(false);
    }
  };

  // ===== Быстрые действия над существующей папкой =====
  const composeUp = async () => {
    if (!dir) return;
    setLog('');
    append('🚀 docker compose up -d…\n');
    await runStream('up', 'docker', ['compose', 'up', '-d'], dir);
  };
  const composeDown = async () => {
    if (!dir) return;
    setLog('');
    append('🛑 docker compose down…\n');
    await runStream('down', 'docker', ['compose', 'down', '--remove-orphans'], dir);
  };

  return (
    <main style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>ForgeKit — генератор</h1>

      <div style={{ display: 'grid', gap: 12, maxWidth: 860 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <button onClick={choose}>Выбрать папку назначения…</button>
          <span style={{ opacity: 0.8 }}>{dir ?? 'Папка не выбрана'}</span>
          <label>
            Профиль:&nbsp;
            <select value={profile} onChange={(e) => applyProfile(e.target.value as Profile)}>
              <option value="dev">Dev: Next локально, Laravel+DB в Docker</option>
              <option value="prod">Prod: всё в Docker (раздельно)</option>
              <option value="demo">Demo: Laravel single(+DB), Next локально</option>
            </select>
          </label>
          <button onClick={composeUp} disabled={!dir}>
            Compose Up
          </button>
          <button onClick={composeDown} disabled={!dir}>
            Compose Down
          </button>
        </div>

        {/* NEXT */}
        <section style={{ padding: 12, border: '1px solid #333', borderRadius: 10 }}>
          <h2 style={{ margin: '0 0 8px 0' }}>Next.js</h2>
          <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
            <label>
              Имя проекта:
              <input value={nxName} onChange={(e) => setNxName(e.target.value.replace(/[^\w-]/g, ''))} />
            </label>
            <label>
              Container:
              <input value={nxContainer} onChange={(e) => setNxContainer(e.target.value.replace(/[^\w-]/g, ''))} />
            </label>
            <label>
              Host:
              <input value={nxHost} onChange={(e) => setNxHost(e.target.value.trim())} />
            </label>
            <label>
              Port:
              <input type="number" value={nxPort} onChange={(e) => setNxPort(parseInt(e.target.value || '3000', 10))} />
            </label>
            <label>
              API URL (.env.local):
              <input value={nxApiUrl} onChange={(e) => setNxApiUrl(e.target.value)} />
            </label>
            <label>
              <input type="checkbox" checked={nxWithDocker} onChange={(e) => setNxWithDocker(e.target.checked)} /> Docker
            </label>
            <label>
              <input type="checkbox" checked={nxWriteHosts} onChange={(e) => setNxWriteHosts(e.target.checked)} /> Запись в hosts
            </label>
          </div>
          <button disabled={!dir || creatingNext || !nxName} onClick={createNext} style={{ marginTop: 10 }}>
            {creatingNext ? 'Создаю…' : 'Создать Next.js'}
          </button>
        </section>

        {/* LARAVEL */}
        <section style={{ padding: 12, border: '1px solid #333', borderRadius: 10 }}>
          <h2 style={{ margin: '0 0 8px 0' }}>Laravel</h2>
          <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
            <label>
              Имя проекта:
              <input value={lvName} onChange={(e) => setLvName(e.target.value.replace(/[^\w-]/g, ''))} />
            </label>
            <label>
              Container base:
              <input value={lvContainer} onChange={(e) => setLvContainer(e.target.value.replace(/[^\w-]/g, ''))} />
            </label>
            <label>
              Host:
              <input value={lvHost} onChange={(e) => setLvHost(e.target.value.trim())} />
            </label>
            <label>
              Web порт:
              <input type="number" value={lvPort} onChange={(e) => setLvPort(parseInt(e.target.value || '8080', 10))} />
            </label>

            <div>
              <div><b>Режим:</b></div>
              <label style={{ marginRight: 12 }}>
                <input type="radio" checked={lvMode === 'multi'} onChange={() => setLvMode('multi')} /> Multi-container
              </label>
              <label>
                <input type="radio" checked={lvMode === 'single'} onChange={() => setLvMode('single')} /> Single-container
              </label>
            </div>

            {lvMode === 'multi' ? (
              <label>
                DB порт:
                <input
                  type="number"
                  value={lvDbPort}
                  onChange={(e) => setLvDbPort(parseInt(e.target.value || '3307', 10))}
                />
              </label>
            ) : (
              <label>
                <input type="checkbox" checked={lvEmbedDb} onChange={(e) => setLvEmbedDb(e.target.checked)} /> Встроить БД в контейнер (dev)
              </label>
            )}

            <label>
              <input type="checkbox" checked={lvWriteHosts} onChange={(e) => setLvWriteHosts(e.target.checked)} /> Запись в hosts
            </label>
          </div>
          <button disabled={!dir || creatingLaravel || !lvName} onClick={createLaravel} style={{ marginTop: 10 }}>
            {creatingLaravel ? 'Создаю…' : 'Создать Laravel'}
          </button>
        </section>
      </div>

      <pre
        ref={logRef}
        style={{
          marginTop: 16,
          background: '#0b0b0b',
          color: '#c0ffc0',
          padding: 12,
          borderRadius: 8,
          maxHeight: 420,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
        }}
      >
        {log || 'Логи появятся здесь…'}
      </pre>
    </main>
  );
}
