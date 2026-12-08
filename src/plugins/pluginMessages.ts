import { z } from 'zod';

/**
 * Messages between a plugin page (public/plugin-bridge.js) and the editor's
 * plugin pane, sent with postMessage. Every message carries `neanes: 1`.
 */
const envelope = { neanes: z.literal(1), kind: z.literal('request') };
const requestId = z.number().int().nonnegative();

const pluginRequestSchema = z.discriminatedUnion('method', [
  z.strictObject({
    ...envelope,
    id: requestId,
    method: z.literal('editor.call'),
    params: z.strictObject({ tool: z.string(), arguments: z.unknown() }),
  }),
  z.strictObject({
    ...envelope,
    id: requestId,
    method: z.literal('editor.select'),
    params: z.strictObject({
      documentId: z.string(),
      elementRefs: z.array(z.string()).max(10000),
    }),
  }),
  z.strictObject({
    ...envelope,
    id: requestId,
    method: z.literal('editor.importOcr'),
    params: z.strictObject({
      result: z.unknown(),
      documentId: z.string().nullable(),
      title: z.string().optional(),
    }),
  }),
  z.strictObject({
    ...envelope,
    id: requestId,
    method: z.literal('backend.start'),
  }),
  z.strictObject({
    ...envelope,
    id: requestId,
    method: z.literal('backend.write'),
    params: z.strictObject({ data: z.instanceof(Uint8Array) }),
  }),
  z.strictObject({
    ...envelope,
    id: requestId,
    method: z.literal('backend.stop'),
  }),
  z.strictObject({
    ...envelope,
    id: requestId,
    method: z.literal('i18n.neumeNames'),
  }),
]);

/** The answer to i18n.neumeNames: neume names by SBMuFL glyph name. */
export type NeumeNamesResult = {
  language: string;
  names: Record<string, string>;
};

export type PluginRequest = z.output<typeof pluginRequestSchema>;

/** Returns the request, or null for anything that is not a plugin request. */
export function parsePluginRequest(data: unknown): PluginRequest | null {
  const result = pluginRequestSchema.safeParse(data);
  return result.success ? result.data : null;
}

/** What is selected, as get_selection names it. */
export type PluginSelectionKind =
  | 'element'
  | 'range'
  | 'lyrics'
  | 'annotation'
  | 'alternateLine'
  | 'headerFooter';

export type PluginEvent =
  /**
   * The document changed. `elementRefs` lists the changed elements, as
   * get_elements reports them, or is null when they are unknown.
   */
  | {
      event: 'editor.changed';
      payload: { documentId: string; elementRefs: string[] | null };
    }
  /**
   * The selection changed. `elementRefs` are the selected elements of the
   * staff (all of a range, the note of selected lyrics), or of the header or
   * footer; empty when nothing is selected.
   */
  | {
      event: 'editor.selectionChanged';
      payload: {
        documentId: string;
        kind: PluginSelectionKind | null;
        elementRefs: string[];
      };
    }
  /** Another document became the selected one. */
  | { event: 'editor.documentChanged'; payload: { documentId: string } }
  /** The editor's language changed; names asked for before are outdated. */
  | { event: 'i18n.languageChanged'; payload: { language: string } }
  | { event: 'backend.data'; payload: { data: Uint8Array } }
  | {
      event: 'backend.exit';
      payload: { code: number | null; error?: string };
    };

export type PluginHostMessage =
  | {
      neanes: 1;
      kind: 'response';
      id: number;
      ok: true;
      result: unknown;
    }
  | {
      neanes: 1;
      kind: 'response';
      id: number;
      ok: false;
      error: unknown;
    }
  | ({ neanes: 1; kind: 'event' } & PluginEvent);
