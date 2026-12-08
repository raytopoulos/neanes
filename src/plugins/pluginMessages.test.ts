import { describe, expect, it } from 'vitest';

import { isPluginTool } from '@/automation/contracts/toolBehavior';

import { parsePluginRequest } from './pluginMessages';

describe('plugin messages', () => {
  it('accepts bridge requests', () => {
    const call = {
      neanes: 1,
      kind: 'request',
      id: 0,
      method: 'editor.call',
      params: { tool: 'list_documents', arguments: {} },
    };
    const write = {
      neanes: 1,
      kind: 'request',
      id: 1,
      method: 'backend.write',
      params: { data: new Uint8Array([1, 2]) },
    };
    const start = {
      neanes: 1,
      kind: 'request',
      id: 2,
      method: 'backend.start',
    };

    expect(parsePluginRequest(call)).toEqual(call);
    expect(parsePluginRequest(write)).toEqual(write);
    expect(parsePluginRequest(start)).toEqual(start);
    const names = {
      neanes: 1,
      kind: 'request',
      id: 3,
      method: 'i18n.neumeNames',
    };
    expect(parsePluginRequest(names)).toEqual(names);
    const ocr = {
      neanes: 1,
      kind: 'request',
      id: 4,
      method: 'editor.importOcr',
      params: { result: { pages: [] }, documentId: null, title: 'Page 1' },
    };
    expect(parsePluginRequest(ocr)).toEqual(ocr);
    const select = {
      neanes: 1,
      kind: 'request',
      id: 5,
      method: 'editor.select',
      params: { documentId: 'doc', elementRefs: ['a', 'b'] },
    };
    expect(parsePluginRequest(select)).toEqual(select);
  });

  it('ignores anything else', () => {
    for (const data of [
      null,
      'hello',
      { neanes: 2, kind: 'request', id: 0, method: 'backend.start' },
      { neanes: 1, kind: 'request', id: -1, method: 'backend.start' },
      { neanes: 1, kind: 'request', id: 0, method: 'editor.eval' },
      {
        neanes: 1,
        kind: 'request',
        id: 0,
        method: 'backend.write',
        params: { data: 'text' },
      },
    ]) {
      expect(parsePluginRequest(data)).toBeNull();
    }
  });

  it('keeps file tools away from plugins', () => {
    expect(isPluginTool('edit_elements')).toBe(true);
    expect(isPluginTool('get_selection')).toBe(true);
    for (const tool of [
      'open_document',
      'save_document',
      'export_pdf',
      'batch_update_files',
      'discover_score_files',
      'preview_page',
    ] as const) {
      expect(isPluginTool(tool), tool).toBe(false);
    }
  });
});
