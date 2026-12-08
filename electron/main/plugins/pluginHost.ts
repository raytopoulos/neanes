import { pathToFileURL } from 'node:url';

import type { BrowserWindow, CustomScheme } from 'electron';
import { ipcMain, net, protocol } from 'electron';

import type {
  PluginBackendDataArgs,
  PluginBackendExitArgs,
  PluginBackendStartReplyArgs,
  PluginBackendWriteArgs,
} from '../../../src/ipc/ipcChannels';
import {
  IpcMainChannels,
  IpcRendererChannels,
} from '../../../src/ipc/ipcChannels';
import {
  type BridgeMount,
  type Plugin,
  resolveBridgeFile,
  resolvePluginFile,
} from './pluginBackend';
import { PluginBackends } from './pluginBackends';

/**
 * Plugin pages load from neanes-plugin://<plugin id>/<path>, so each plugin is
 * its own origin: its page cannot reach the editor's window or another plugin.
 */
export const pluginScheme: CustomScheme = {
  scheme: 'neanes-plugin',
  privileges: { standard: true, secure: true, supportFetchAPI: true },
};

/**
 * Every plugin page can load what Neanes shares from here: the bridge
 * (bridge.js, bridge.d.ts), Neanes' own icons, and the Phosphor icons.
 */
const bridgePrefix = '/__neanes/';

/** The folders that /__neanes/ serves. */
export interface BridgeDirs {
  /** bridge.js and bridge.d.ts */
  bridge: string;
  /** Neanes' own icons, <name>.svg, at /__neanes/icons/ */
  icons: string;
  /** Phosphor's <weight>/<name>.svg, at /__neanes/phosphor/ */
  phosphor: string;
}

export function pluginPageUrl(plugin: Plugin) {
  return plugin.manifest.ui === undefined
    ? undefined
    : new URL(
        plugin.manifest.ui,
        `${pluginScheme.scheme}://${plugin.manifest.id}/`,
      ).toString();
}

/**
 * Serves plugin files and runs plugin backends for the editor window. Call
 * once, after the app is ready.
 */
export function installPluginHost(options: {
  plugins(): Plugin[];
  bridgeDirs: BridgeDirs;
  window(): BrowserWindow | null;
}) {
  const findPlugin = (pluginId: string) =>
    options.plugins().find((plugin) => plugin.manifest.id === pluginId);
  const mounts: BridgeMount[] = [
    { prefix: `${bridgePrefix}icons/`, dir: options.bridgeDirs.icons },
    { prefix: `${bridgePrefix}phosphor/`, dir: options.bridgeDirs.phosphor },
    { prefix: bridgePrefix, dir: options.bridgeDirs.bridge },
  ];

  protocol.handle(pluginScheme.scheme, async (request) => {
    const url = new URL(request.url);
    const plugin = findPlugin(url.hostname);
    const file = !plugin
      ? null
      : url.pathname.startsWith(bridgePrefix)
        ? resolveBridgeFile(mounts, url.pathname)
        : resolvePluginFile(plugin.root, url.pathname);
    if (!file) {
      return new Response('Not found', { status: 404 });
    }
    // Not cached, so that reloading a plugin page picks up edited files.
    const response = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(response.body, { status: response.status, headers });
  });

  const send = (channel: IpcMainChannels, args: unknown) =>
    options.window()?.webContents.send(channel, args);
  const backends = new PluginBackends({
    data(pluginId, data) {
      send(IpcMainChannels.PluginBackendData, {
        pluginId,
        data,
      } satisfies PluginBackendDataArgs);
    },
    exit(pluginId, code, error) {
      send(IpcMainChannels.PluginBackendExit, {
        pluginId,
        code,
        error,
      } satisfies PluginBackendExitArgs);
    },
  });

  ipcMain.handle(
    IpcRendererChannels.PluginBackendStart,
    (_event, pluginId: string): PluginBackendStartReplyArgs => {
      const plugin = findPlugin(pluginId);
      if (!plugin?.manifest.backend) {
        return {
          success: false,
          error: `Plugin "${pluginId}" has no backend`,
        };
      }
      try {
        backends.start(plugin);
        return { success: true };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
  );
  ipcMain.on(
    IpcRendererChannels.PluginBackendWrite,
    (_event, args: PluginBackendWriteArgs) => {
      try {
        backends.write(args.pluginId, args.data);
      } catch (error) {
        console.error(error);
      }
    },
  );
  ipcMain.on(IpcRendererChannels.PluginBackendStop, (_event, pluginId) =>
    backends.stop(pluginId),
  );

  return { stopBackends: () => backends.stopAll() };
}
