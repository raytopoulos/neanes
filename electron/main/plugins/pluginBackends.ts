import type { ChildProcessWithoutNullStreams } from 'node:child_process';

import { type Plugin, spawnPluginBackend } from './pluginBackend';

export interface PluginBackendEvents {
  /** A chunk of the backend's stdout. */
  data(pluginId: string, data: Uint8Array): void;
  /** The backend stopped, or could not be started (`error`). */
  exit(pluginId: string, code: number | null, error?: string): void;
}

/**
 * Runs at most one backend process per plugin and relays its stdout. The
 * process is the backend itself (no shell), so stopping it stops the backend.
 */
export class PluginBackends {
  private running = new Map<string, ChildProcessWithoutNullStreams>();

  constructor(
    private events: PluginBackendEvents,
    private stopTimeoutMs = 3000,
  ) {}

  isRunning(pluginId: string) {
    return this.running.has(pluginId);
  }

  /** Starts the plugin's backend unless it is already running. */
  start(plugin: Plugin) {
    const pluginId = plugin.manifest.id;
    if (this.running.has(pluginId)) {
      return;
    }

    const child = spawnPluginBackend(plugin);
    this.running.set(pluginId, child);
    let reported = false;
    const finish = (code: number | null, error?: string) => {
      if (this.running.get(pluginId) === child) {
        this.running.delete(pluginId);
      }
      if (!reported) {
        reported = true;
        this.events.exit(pluginId, code, error);
      }
    };

    child.stdout.on('data', (data: Buffer) => this.events.data(pluginId, data));
    child.stderr.on('data', (data: Buffer) =>
      console.error(`[plugin ${pluginId}] ${data.toString().trimEnd()}`),
    );
    // Writing to a backend that just exited fails here; the exit is reported
    // through 'close'.
    child.stdin.on('error', () => {});
    child.on('error', (error) => finish(null, error.message));
    child.on('close', (code) => finish(code));
  }

  write(pluginId: string, data: Uint8Array) {
    const child = this.running.get(pluginId);
    if (!child) {
      throw new Error(`The backend of plugin "${pluginId}" is not running`);
    }
    child.stdin.write(data);
  }

  /**
   * Closes the backend's stdin so it can exit cleanly, and kills it if it is
   * still running after the timeout.
   */
  stop(pluginId: string) {
    const child = this.running.get(pluginId);
    if (!child) {
      return;
    }
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), this.stopTimeoutMs);
    child.once('close', () => clearTimeout(timer));
  }

  stopAll() {
    for (const pluginId of [...this.running.keys()]) {
      this.stop(pluginId);
    }
  }
}
