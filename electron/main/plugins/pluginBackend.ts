import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export const manifestFileName = 'manifest.json';
export const debugManifestFileName = 'manifest.debug.json';

export interface PluginBackend {
  /** Executable path, relative to the plugin root or absolute. */
  command: string;
  args: string[];
}

export interface PluginManifest {
  id: string;
  name?: string;
  /** The plugin's sidebar page, relative to the plugin root. */
  ui?: string;
  backend?: PluginBackend;
}

export interface Plugin {
  /** The real folder the plugin lives in, with links (junctions) resolved. */
  root: string;
  manifest: PluginManifest;
}

function isErrorCode(error: unknown, code: string) {
  return (error as NodeJS.ErrnoException).code === code;
}

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function parseBackend(value: unknown, file: string): PluginBackend {
  const backend = value as Partial<PluginBackend> | null;
  if (
    typeof backend !== 'object' ||
    backend === null ||
    typeof backend.command !== 'string' ||
    backend.command === '' ||
    (backend.args !== undefined &&
      (!Array.isArray(backend.args) ||
        !backend.args.every((arg) => typeof arg === 'string')))
  ) {
    throw new Error(
      `${file}: "backend" must be { "command": string, "args"?: string[] }`,
    );
  }

  return { command: backend.command, args: backend.args ?? [] };
}

/**
 * Reads a plugin's manifest.json. When `debug` is true (an unpackaged app),
 * the fields of an optional manifest.debug.json replace the matching ones, so
 * a plugin can run from source while developing without a separate build.
 */
export async function readPlugin(
  pluginDir: string,
  { debug }: { debug: boolean },
): Promise<Plugin> {
  // Resolve links first: a "../" in a command must be relative to the real
  // folder a junction points to, not to the plugins folder holding the link.
  const root = await fs.realpath(pluginDir);
  const manifestFile = path.join(root, manifestFileName);
  const raw = (await readJson(manifestFile)) as Record<string, unknown>;

  if (debug) {
    const debugFile = path.join(root, debugManifestFileName);
    try {
      Object.assign(raw, await readJson(debugFile));
    } catch (error) {
      if (!isErrorCode(error, 'ENOENT')) {
        throw error;
      }
    }
  }

  // The id is also the host name of the plugin's URLs, so it is restricted to
  // characters that survive URL parsing unchanged.
  if (typeof raw.id !== 'string' || !pluginIdPattern.test(raw.id)) {
    throw new Error(
      `${manifestFile}: "id" must be lowercase letters, digits and dashes`,
    );
  }

  if (raw.ui !== undefined && (typeof raw.ui !== 'string' || raw.ui === '')) {
    throw new Error(`${manifestFile}: "ui" must be a path to an HTML file`);
  }

  return {
    root,
    manifest: {
      id: raw.id,
      name: typeof raw.name === 'string' ? raw.name : undefined,
      ui: raw.ui,
      backend:
        raw.backend === undefined
          ? undefined
          : parseBackend(raw.backend, manifestFile),
    },
  };
}

const pluginIdPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Maps a URL path to a file inside the plugin's folder, or null when the
 * path would leave it.
 */
export function resolvePluginFile(root: string, urlPath: string) {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const file = path.resolve(root, `.${decoded}`);
  const relative = path.relative(root, file);
  if (
    relative === '' ||
    relative.startsWith('..') ||
    path.isAbsolute(relative)
  ) {
    return null;
  }
  return file;
}

/** A URL path prefix, ending in '/', and the folder it serves. */
export interface BridgeMount {
  prefix: string;
  dir: string;
}

/**
 * Maps a URL path to a file of the first mount whose prefix it starts with,
 * or null when there is none or the path would leave that mount's folder.
 */
export function resolveBridgeFile(mounts: BridgeMount[], urlPath: string) {
  const mount = mounts.find((candidate) =>
    urlPath.startsWith(candidate.prefix),
  );
  return mount
    ? resolvePluginFile(mount.dir, urlPath.slice(mount.prefix.length - 1))
    : null;
}

/**
 * Reads every plugin folder in `pluginsDir`. A folder whose manifest cannot
 * be read is reported in `errors` and skipped, so one broken plugin does not
 * hide the others.
 */
export async function readPlugins(
  pluginsDir: string,
  options: { debug: boolean },
) {
  const plugins: Plugin[] = [];
  const errors: { dir: string; error: unknown }[] = [];

  for (const entry of await fs.readdir(pluginsDir, { withFileTypes: true })) {
    // A junction or symlink to a folder reports as a symbolic link.
    if (!entry.isDirectory() && !entry.isSymbolicLink()) {
      continue;
    }

    const dir = path.join(pluginsDir, entry.name);
    try {
      plugins.push(await readPlugin(dir, options));
    } catch (error) {
      errors.push({ dir, error });
    }
  }

  return { plugins, errors };
}

/**
 * Starts a plugin's backend directly, without a shell, so the same call works
 * on every platform and the returned process is the backend itself. The
 * backend talks over stdin/stdout and should exit when its stdin closes.
 */
export function spawnPluginBackend(
  plugin: Plugin,
): ChildProcessWithoutNullStreams {
  const backend = plugin.manifest.backend;
  if (!backend) {
    throw new Error(`Plugin "${plugin.manifest.id}" has no backend`);
  }

  return spawn(path.resolve(plugin.root, backend.command), backend.args, {
    cwd: plugin.root,
    stdio: 'pipe',
    windowsHide: true,
  });
}
