import { once } from 'node:events';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  debugManifestFileName,
  manifestFileName,
  readPlugin,
  readPlugins,
  resolveBridgeFile,
  resolvePluginFile,
  spawnPluginBackend,
} from './pluginBackend';

describe('plugin files', () => {
  const root = path.resolve('plugin-root');

  it('maps URL paths to files inside the plugin folder', () => {
    expect(resolvePluginFile(root, '/ui/index.html')).toBe(
      path.join(root, 'ui', 'index.html'),
    );
    expect(resolvePluginFile(root, '/ui/hello%20world.js')).toBe(
      path.join(root, 'ui', 'hello world.js'),
    );
  });

  it('refuses paths outside the plugin folder', () => {
    for (const urlPath of [
      '/',
      '/../secret.txt',
      '/ui/../../secret.txt',
      '/%2e%2e/secret.txt',
      '/..%2fsecret.txt',
      '/..%5csecret.txt',
      '/%E0%A4%A',
    ]) {
      expect(resolvePluginFile(root, urlPath), urlPath).toBeNull();
    }
  });
});

describe('bridge files', () => {
  const bridge = path.resolve('bridge');
  const icons = path.resolve('icons');
  const phosphor = path.resolve('phosphor');
  const mounts = [
    { prefix: '/__neanes/icons/', dir: icons },
    { prefix: '/__neanes/phosphor/', dir: phosphor },
    { prefix: '/__neanes/', dir: bridge },
  ];

  it('serves each prefix from its folder', () => {
    expect(resolveBridgeFile(mounts, '/__neanes/bridge.js')).toBe(
      path.join(bridge, 'bridge.js'),
    );
    expect(resolveBridgeFile(mounts, '/__neanes/icons/martyria.svg')).toBe(
      path.join(icons, 'martyria.svg'),
    );
    expect(
      resolveBridgeFile(mounts, '/__neanes/phosphor/bold/eraser-bold.svg'),
    ).toBe(path.join(phosphor, 'bold', 'eraser-bold.svg'));
  });

  it('refuses paths outside the mount they start in', () => {
    for (const urlPath of [
      '/other.js',
      '/__neanes/icons/../bridge.js',
      '/__neanes/icons/%2e%2e/%2e%2e/secret.txt',
      '/__neanes/phosphor/..%2fsecret.txt',
    ]) {
      expect(resolveBridgeFile(mounts, urlPath), urlPath).toBeNull();
    }
  });
});

describe('plugin backends', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'neanes-plugins-'));
  });
  afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true });
  });

  async function writePlugin(
    dir: string,
    manifest: unknown,
    debugManifest?: unknown,
  ) {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, manifestFileName),
      JSON.stringify(manifest),
    );
    if (debugManifest !== undefined) {
      await fs.writeFile(
        path.join(dir, debugManifestFileName),
        JSON.stringify(debugManifest),
      );
    }
  }

  const release = {
    id: 'ocr',
    name: 'OCR',
    backend: { command: 'ocr.exe', args: ['--headless'] },
  };
  const debug = {
    backend: {
      command: '../.venv/Scripts/python.exe',
      args: ['app.py', '--headless'],
    },
  };

  it('uses the debug manifest only when debugging', async () => {
    const dir = path.join(directory, 'ocr');
    await writePlugin(dir, release, debug);

    expect((await readPlugin(dir, { debug: false })).manifest).toEqual(release);
    expect((await readPlugin(dir, { debug: true })).manifest).toEqual({
      ...release,
      backend: debug.backend,
    });
  });

  it('uses the release manifest when there is no debug manifest', async () => {
    const dir = path.join(directory, 'ocr');
    await writePlugin(dir, release);

    expect((await readPlugin(dir, { debug: true })).manifest).toEqual(release);
  });

  it('reports a broken debug manifest instead of ignoring it', async () => {
    const dir = path.join(directory, 'ocr');
    await writePlugin(dir, release);
    await fs.writeFile(path.join(dir, debugManifestFileName), '{ nope');

    await expect(readPlugin(dir, { debug: true })).rejects.toThrow(SyntaxError);
  });

  it('rejects ids that cannot be a URL host name', async () => {
    for (const id of ['', 'OCR', 'my plugin', 'a/b', '-ocr']) {
      const dir = path.join(directory, 'bad');
      await writePlugin(dir, { id });
      await expect(readPlugin(dir, { debug: false }), id).rejects.toThrow(
        /"id" must be/,
      );
    }
  });

  it('reads the page path', async () => {
    const dir = path.join(directory, 'ocr');
    await writePlugin(dir, { id: 'ocr', ui: 'ui/index.html' });

    expect((await readPlugin(dir, { debug: false })).manifest.ui).toBe(
      'ui/index.html',
    );
  });

  it('rejects a backend without a command', async () => {
    const dir = path.join(directory, 'ocr');
    await writePlugin(dir, { id: 'ocr', backend: { args: [] } });

    await expect(readPlugin(dir, { debug: false })).rejects.toThrow(
      /"backend" must be/,
    );
  });

  it('resolves a linked plugin to the folder the link points to', async () => {
    const repo = path.join(directory, 'repo');
    const source = path.join(repo, 'src');
    const plugins = path.join(directory, 'plugins');
    await writePlugin(source, release, debug);
    await fs.mkdir(plugins);
    await fs.symlink(source, path.join(plugins, 'ocr'), 'junction');

    const { plugins: found, errors } = await readPlugins(plugins, {
      debug: true,
    });

    expect(errors).toEqual([]);
    expect(found).toHaveLength(1);
    expect(found[0].root).toBe(await fs.realpath(source));
    // "../" in the debug command leads into the repo, not the plugins folder.
    expect(
      path.resolve(found[0].root, found[0].manifest.backend!.command),
    ).toBe(
      path.join(await fs.realpath(repo), '.venv', 'Scripts', 'python.exe'),
    );
  });

  it('skips broken plugins and keeps the others', async () => {
    const plugins = path.join(directory, 'plugins');
    await writePlugin(path.join(plugins, 'good'), release);
    await writePlugin(path.join(plugins, 'bad'), { name: 'No id' });
    await fs.writeFile(path.join(plugins, 'readme.txt'), 'not a plugin');

    const { plugins: found, errors } = await readPlugins(plugins, {
      debug: false,
    });

    expect(found.map((plugin) => plugin.manifest.id)).toEqual(['ocr']);
    expect(errors.map((error) => path.basename(error.dir))).toEqual(['bad']);
  });

  it('runs the backend without a shell, in the plugin folder', async () => {
    const dir = path.join(directory, 'echo');
    const script = [
      "process.stdout.write(process.cwd() + '\\n' + process.argv.slice(1).join('|') + '\\n');",
      "process.stdin.on('data', (data) => process.stdout.write(data));",
    ].join('');
    await writePlugin(dir, {
      id: 'echo',
      backend: {
        command: process.execPath,
        args: ['-e', script, 'arg with spaces', '--headless'],
      },
    });

    const child = spawnPluginBackend(await readPlugin(dir, { debug: false }));
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stdin.end('ping\n');
    // 'close' waits for stdout to end, unlike 'exit'.
    const [code] = await once(child, 'close');

    expect(code).toBe(0);
    expect(output.split('\n')).toEqual([
      await fs.realpath(dir),
      'arg with spaces|--headless',
      'ping',
      '',
    ]);
  });
});
