export {};

declare global {
  interface Window {
    api: {
      pickDir: () => Promise<string | null>;
      run: (cmd: string, args?: string[], cwd?: string) => Promise<{ stdout: string; stderr: string; exitCode: number }>;
      runStream: (
        id: string,
        cmd: string,
        args?: string[],
        cwd?: string,
        onData?: (chunk: string) => void,
        onDone?: (code: number) => void
      ) => void;
      writeTextFile: (filePath: string, content: string) => Promise<boolean>;
      readTextFile: (filePath: string) => Promise<{ ok: boolean; content?: string; error?: string }>;
      addHostsEntry: (host: string, ip?: string) => Promise<{ ok: boolean; error?: string }>;
      openExternal: (url: string) => Promise<boolean>;
    };
  }
}
