// Types for window.neanes, provided by /__neanes/bridge.js. Copy this file into
// a plugin's TypeScript sources to type-check calls to the bridge.

export interface NeanesDocumentSummary {
  documentId: string;
  revision: number;
  filePath: string | null;
  title: string;
  hasUnsavedChanges: boolean;
  selected: boolean;
  elementCount: number;
}

/** A failed editor request: `code` is a Neanes automation error code. */
export interface NeanesError extends Error {
  code?: string;
  details: unknown;
}

export interface NeanesEditor {
  /**
   * Runs a Neanes document tool, with the same arguments and results as the
   * MCP tool of that name (get_elements, edit_elements, get_selection, ...).
   * Edits go through the editor's undo history. Tools that touch files are
   * not available to plugins.
   */
  call<T = unknown>(tool: string, args?: object): Promise<T>;
  /** The document selected in the editor, or null when there is none. */
  selectedDocument(): Promise<NeanesDocumentSummary | null>;
  /**
   * Makes the score of an OCR result (the Byzantine Chant OCR app's GET_RESULT
   * answer): its groups become notes, martyriae, tempo signs, drop caps and a
   * title, with their lyrics. They replace everything in `documentId`, as one
   * undoable edit; when that document isn't open, or none is given, they go
   * in a new document called `title`, which is selected.
   */
  importOcr(
    result: unknown,
    options?: { documentId?: string | null; title?: string },
  ): Promise<{
    documentId: string;
    created: boolean;
    elementCount: number;
    /**
     * The element each group of the result became: `page` is the index of
     * its page in the result, `group` its number there.
     */
    groups: {
      elementRef: string;
      page: number;
      pageArea: string | null;
      group: number;
    }[];
  }>;
  /**
   * Selects staff elements of a document, which becomes the selected one, and
   * scrolls to them: one element, or the range from the first to the last of
   * several. No refs clear the selection.
   */
  select(documentId: string, elementRefs: string[]): Promise<void>;
  /**
   * Called after edits, undo and redo. `elementRefs` are the changed elements,
   * as get_elements reports them (`elementRef`); null when unknown.
   */
  onChange(
    callback: (change: {
      documentId: string;
      elementRefs: string[] | null;
    }) => void,
  ): () => void;
  /**
   * Called when the selection changes, also by select(). `elementRefs` are
   * the selected elements: all of a range, the note of selected lyrics or of
   * an annotation or alternate line, or a header or footer element. Empty when
   * nothing is selected.
   */
  onSelectionChange(
    callback: (change: {
      documentId: string;
      kind:
        | 'element'
        | 'range'
        | 'lyrics'
        | 'annotation'
        | 'alternateLine'
        | 'headerFooter'
        | null;
      elementRefs: string[];
    }) => void,
  ): () => void;
  /** Called when another document becomes the selected one. */
  onDocumentChange(
    callback: (change: { documentId: string }) => void,
  ): () => void;
}

export interface NeanesBackend {
  /** Starts the plugin's backend (manifest "backend") unless it is running. */
  start(): Promise<void>;
  /** Writes to the backend's stdin. Strings are sent as UTF-8. */
  write(data: Uint8Array | string): Promise<void>;
  /** Closes the backend's stdin; it is killed if it does not exit soon. */
  stop(): Promise<void>;
  /** Receives the backend's stdout, in chunks as they arrive. */
  onData(callback: (data: Uint8Array) => void): () => void;
  onExit(
    callback: (exit: { code: number | null; error?: string }) => void,
  ): () => void;
}

export interface NeanesI18n {
  /**
   * The names of the neumes in the editor's language, as its toolbar shows
   * them, by SBMuFL glyph name (e.g. "oligonKentimaBelow"). Glyphs of neumes
   * that have no name are left out.
   */
  neumeNames(): Promise<{ language: string; names: Record<string, string> }>;
  /** Called when the editor's language changes. */
  onLanguageChange(
    callback: (change: { language: string }) => void,
  ): () => void;
}

/**
 * <neanes-icon name="eraser" weight="bold"> shows a Phosphor icon (weights:
 * regular, thin, light, bold, fill, duotone; https://phosphoricons.com).
 * <neanes-icon set="neanes" name="martyria"> shows one of Neanes' own icons,
 * named as in src/assets/icons. Icons take the text color and are 1.25em; the
 * red parts of Neanes' icons use the --neanes-icon-accent color.
 * The SVG files are also at /__neanes/phosphor/<weight>/<name>[-<weight>].svg
 * and /__neanes/icons/<name>.svg.
 */
export type NeanesIconElement = HTMLElement;

declare global {
  interface HTMLElementTagNameMap {
    'neanes-icon': NeanesIconElement;
  }
  interface Window {
    readonly neanes: {
      editor: NeanesEditor;
      backend: NeanesBackend;
      i18n: NeanesI18n;
    };
  }
  const neanes: Window['neanes'];
}
