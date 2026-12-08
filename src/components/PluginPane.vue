<template>
  <div class="flex size-full min-h-0 flex-col overflow-hidden">
    <template v-if="plugin">
      <div class="flex items-center gap-2 border-b px-3 py-1">
        <span class="min-w-0 flex-1 truncate text-sm font-medium">{{
          plugin.name
        }}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          :title="reloadLabel"
          :aria-label="reloadLabel"
          @click="reloadCount++"
        >
          <PhArrowClockwise />
        </Button>
      </div>
      <!-- allow-same-origin keeps the page's own neanes-plugin:// origin, which
           is never the editor's origin. -->
      <iframe
        :key="`${plugin.url}#${reloadCount}`"
        ref="frame"
        class="min-h-0 w-full flex-1 border-0 bg-white"
        :src="plugin.url"
        :title="plugin.name"
        sandbox="allow-scripts allow-same-origin allow-forms"
      />
    </template>
    <p v-else class="p-3 text-sm text-muted-foreground">
      {{ $t(($) => $.menu.view.plugins.empty, { ns: 'menu' }) }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { PhArrowClockwise } from '@phosphor-icons/vue';
import { useTranslation } from 'i18next-vue';
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  toRaw,
  watch,
  watchEffect,
} from 'vue';

import type { PluginReply } from '@/automation/renderer/useEditorAutomation';
import { Button } from '@/components/ui/button';
import { EventBus } from '@/eventBus';
import type {
  OpenPluginArgs,
  PluginBackendDataArgs,
  PluginBackendExitArgs,
  PluginBackendStartReplyArgs,
  PluginBackendWriteArgs,
} from '@/ipc/ipcChannels';
import { IpcMainChannels, IpcRendererChannels } from '@/ipc/ipcChannels';
import type { Workspace } from '@/models/Workspace';
import { neumeNames } from '@/plugins/neumeNames';
import {
  type NeumeNamesResult,
  parsePluginRequest,
  type PluginEvent,
  type PluginHostMessage,
  type PluginRequest,
  type PluginSelectionKind,
} from '@/plugins/pluginMessages';

const props = defineProps<{
  plugin: OpenPluginArgs | null;
  workspace: Workspace;
  executeRequest(request: unknown): Promise<PluginReply>;
  /** Puts an OCR result in a document; see useEditorAutomation. */
  importOcr(params: {
    result: unknown;
    documentId: string | null;
    title?: string;
  }): Promise<PluginReply>;
  /**
   * Selects elements by ref in a document, which becomes the selected one;
   * none clears the selection.
   */
  selectElements(params: {
    documentId: string;
    elementRefs: string[];
  }): Promise<PluginReply>;
  /** Element refs (as get_elements reports them) of changed elements. */
  elementRefs(workspace: Workspace, objects: readonly object[]): string[];
}>();

const { t, i18next } = useTranslation();
const reloadLabel = computed(() =>
  t(($) => $.menu.view.plugins.reloadPage, { ns: 'menu' }),
);
const frame = ref<HTMLIFrameElement | null>(null);
const reloadCount = ref(0);
const pluginOrigin = computed(() =>
  props.plugin ? new URL(props.plugin.url).origin : null,
);

function post(message: PluginHostMessage) {
  if (pluginOrigin.value) {
    frame.value?.contentWindow?.postMessage(message, pluginOrigin.value);
  }
}

function postEvent(event: PluginEvent) {
  post({ neanes: 1, kind: 'event', ...event } as PluginHostMessage);
}

async function handle(request: PluginRequest, pluginId: string) {
  switch (request.method) {
    case 'editor.call': {
      const reply = await props.executeRequest(request.params);
      return reply.success
        ? { ok: true as const, result: reply.result }
        : { ok: false as const, error: reply.error };
    }
    case 'editor.select': {
      const reply = await props.selectElements(request.params);
      return reply.success
        ? { ok: true as const, result: null }
        : { ok: false as const, error: reply.error };
    }
    case 'editor.importOcr': {
      const reply = await props.importOcr(request.params);
      return reply.success
        ? { ok: true as const, result: reply.result }
        : { ok: false as const, error: reply.error };
    }
    case 'backend.start': {
      const reply: PluginBackendStartReplyArgs =
        await window.ipcRenderer.invoke(
          IpcRendererChannels.PluginBackendStart,
          pluginId,
        );
      return reply.success
        ? { ok: true as const, result: null }
        : { ok: false as const, error: { message: reply.error } };
    }
    case 'backend.write':
      EventBus.$emit(IpcRendererChannels.PluginBackendWrite, {
        pluginId,
        data: request.params.data,
      } satisfies PluginBackendWriteArgs);
      return { ok: true as const, result: null };
    case 'backend.stop':
      EventBus.$emit(IpcRendererChannels.PluginBackendStop, pluginId);
      return { ok: true as const, result: null };
    case 'i18n.neumeNames':
      return {
        ok: true as const,
        result: {
          language: i18next.language,
          names: neumeNames(i18next.t),
        } satisfies NeumeNamesResult,
      };
  }
}

function onLanguageChanged(language: string) {
  postEvent({ event: 'i18n.languageChanged', payload: { language } });
}

async function onMessage(event: MessageEvent) {
  const plugin = props.plugin;
  if (
    !plugin ||
    event.source !== frame.value?.contentWindow ||
    event.origin !== pluginOrigin.value
  ) {
    return;
  }
  const request = parsePluginRequest(event.data);
  if (!request) {
    return;
  }
  const outcome = await handle(request, plugin.pluginId);
  post({ neanes: 1, kind: 'response', id: request.id, ...outcome });
}

function onBackendData(args: PluginBackendDataArgs) {
  if (args.pluginId === props.plugin?.pluginId) {
    postEvent({ event: 'backend.data', payload: { data: args.data } });
  }
}

function onBackendExit(args: PluginBackendExitArgs) {
  if (args.pluginId === props.plugin?.pluginId) {
    postEvent({
      event: 'backend.exit',
      payload: { code: args.code, error: args.error },
    });
  }
}

// Edits arrive one command at a time; tell the plugin once per task.
type PendingChange = { documentId: string; ids: Set<string> | null };
let pendingChange: PendingChange | null = null;
function queueChange(documentId: string, ids: string[] | null) {
  let change = pendingChange;
  if (change?.documentId !== documentId) {
    const queued: PendingChange = { documentId, ids: new Set() };
    change = pendingChange = queued;
    queueMicrotask(() => {
      if (pendingChange === queued) {
        pendingChange = null;
      }
      postEvent({
        event: 'editor.changed',
        payload: {
          documentId: queued.documentId,
          elementRefs: queued.ids ? [...queued.ids] : null,
        },
      });
    });
  }
  if (ids === null) {
    change.ids = null;
  } else {
    for (const id of ids) {
      change.ids?.add(id);
    }
  }
}

watchEffect((onCleanup) => {
  const workspace = toRaw(props.workspace);
  const unsubscribe = workspace.commandService.subscribeChanges((affected) =>
    queueChange(
      workspace.id,
      affected === null ? null : props.elementRefs(workspace, affected),
    ),
  );
  onCleanup(unsubscribe);
});

watch(
  () => props.workspace.id,
  (documentId) =>
    postEvent({ event: 'editor.documentChanged', payload: { documentId } }),
);

/** What is selected in a document, for the selection event. */
function selectionDetails(workspace: Workspace): {
  kind: PluginSelectionKind | null;
  elementRefs: string[];
} {
  const range = workspace.selectionRange;
  if (range !== null) {
    const start = Math.min(range.start, range.end);
    const end = Math.max(range.start, range.end) + 1;
    return {
      kind: 'range',
      elementRefs: props.elementRefs(
        workspace,
        workspace.activeStaff.elements.slice(start, end),
      ),
    };
  }
  // An annotation or alternate line keeps its note in selectedElement.
  const candidates = [
    [
      'annotation',
      workspace.selectedAnnotationElement,
      workspace.selectedElement,
    ],
    [
      'alternateLine',
      workspace.selectedAlternateLineElement,
      workspace.selectedElement,
    ],
    ['lyrics', workspace.selectedLyrics, workspace.selectedLyrics],
    [
      'headerFooter',
      workspace.selectedHeaderFooterElement,
      workspace.selectedHeaderFooterElement,
    ],
    ['element', workspace.selectedElement, workspace.selectedElement],
  ] as const;
  for (const [kind, selected, element] of candidates) {
    if (selected !== null) {
      return {
        kind,
        elementRefs:
          element === null ? [] : props.elementRefs(workspace, [element]),
      };
    }
  }
  return { kind: null, elementRefs: [] };
}

watch(
  () => [
    props.workspace.selectedElement,
    props.workspace.selectionRange?.start,
    props.workspace.selectionRange?.end,
    props.workspace.selectedLyrics,
    props.workspace.selectedAnnotationElement,
    props.workspace.selectedAlternateLineElement,
    props.workspace.selectedHeaderFooterElement,
  ],
  () => {
    const workspace = toRaw(props.workspace);
    postEvent({
      event: 'editor.selectionChanged',
      payload: { documentId: workspace.id, ...selectionDetails(workspace) },
    });
  },
);

// A backend belongs to the open plugin; switching plugins stops it.
watch(
  () => props.plugin?.pluginId,
  (_pluginId, previousPluginId) => {
    if (previousPluginId) {
      EventBus.$emit(IpcRendererChannels.PluginBackendStop, previousPluginId);
    }
  },
);

onMounted(() => {
  window.addEventListener('message', onMessage);
  i18next.on('languageChanged', onLanguageChanged);
  EventBus.$on(IpcMainChannels.PluginBackendData, onBackendData);
  EventBus.$on(IpcMainChannels.PluginBackendExit, onBackendExit);
});

onBeforeUnmount(() => {
  window.removeEventListener('message', onMessage);
  i18next.off('languageChanged', onLanguageChanged);
  EventBus.$off(IpcMainChannels.PluginBackendData, onBackendData);
  EventBus.$off(IpcMainChannels.PluginBackendExit, onBackendExit);
  if (props.plugin) {
    EventBus.$emit(
      IpcRendererChannels.PluginBackendStop,
      props.plugin.pluginId,
    );
  }
});
</script>
