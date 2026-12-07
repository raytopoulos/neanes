import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Plugin } from './pluginBackend';
import { PluginBackends } from './pluginBackends';

describe('plugin backend processes', () => {
  let root: string;
  let output: string;
  let exits: { code: number | null; error?: string }[];
  let exited: Promise<void>;
  let backends: PluginBackends;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'neanes-backends-'));
    output = '';
    exits = [];
    let resolveExit: () => void;
    exited = new Promise((resolve) => (resolveExit = resolve));
    backends = new PluginBackends(
      {
        data: (_pluginId, data) => (output += Buffer.from(data).toString()),
        exit: (_pluginId, code, error) => {
          exits.push({ code, error });
          resolveExit();
        },
      },
      500,
    );
  });
  afterEach(async () => {
    backends.stopAll();
    await fs.rm(root, { recursive: true, force: true });
  });

  function plugin(script: string): Plugin {
    return {
      root,
      manifest: {
        id: 'echo',
        backend: { command: process.execPath, args: ['-e', script] },
      },
    };
  }

  const echo =
    "process.stdin.on('data', (d) => process.stdout.write(d)); process.stdin.on('end', () => process.exit(3));";

  it('relays stdin and stdout, and stops by closing stdin', async () => {
    backends.start(plugin(echo));
    backends.start(plugin(echo)); // Already running: ignored.
    backends.write('echo', new TextEncoder().encode('hello'));
    await expect.poll(() => output).toBe('hello');

    backends.stop('echo');
    await exited;

    expect(exits).toEqual([{ code: 3, error: undefined }]);
    expect(backends.isRunning('echo')).toBe(false);
  });

  it('kills a backend that ignores the closed stdin', async () => {
    backends.start(plugin('setInterval(() => {}, 1000);'));
    backends.stop('echo');
    await exited;

    expect(exits).toHaveLength(1);
    expect(exits[0].code).not.toBe(0);
  });

  it('reports a backend that cannot be started', async () => {
    backends.start({
      root,
      manifest: {
        id: 'echo',
        backend: { command: 'missing-backend.exe', args: [] },
      },
    });
    await exited;

    expect(exits).toHaveLength(1);
    expect(exits[0].error).toMatch(/ENOENT/);
    expect(() => backends.write('echo', new Uint8Array())).toThrow(
      /not running/,
    );
  });
});
