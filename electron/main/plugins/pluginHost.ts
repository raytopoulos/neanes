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
import { type Plugin, resolvePluginFile } from './pluginBackend';
import { PluginBackends } from './pluginBackends';

/**
 * Plugin pages load from neanes-plugin://<plugin id>/<path>, so each plugin is
 * its own origin: its page cannot reach the editor's window or another plugin.
 */
export const pluginScheme: CustomScheme = {
  scheme: 'neanes-plugin',
  privileges: { standard: true, secure: true, supportFetchAPI: true },
};

/** Every plugin page can load the bridge (bridge.js, bridge.d.ts) from here. */
const bridgePrefix = '/__neanes/';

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
  bridgeDir: string;
  window(): BrowserWindow | null;
}) {
  const findPlugin = (pluginId: string) =>
    options.plugins().find((plugin) => plugin.manifest.id === pluginId);

  protocol.handle(pluginScheme.scheme, (request) => {
    const url = new URL(request.url);
    const plugin = findPlugin(url.hostname);
    const file = !plugin
      ? null
      : url.pathname.startsWith(bridgePrefix)
        ? resolvePluginFile(
            options.bridgeDir,
            url.pathname.slice(bridgePrefix.length - 1),
          )
        : resolvePluginFile(plugin.root, url.pathname);
    if (!file) {
      return new Response('Not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(file).toString());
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
