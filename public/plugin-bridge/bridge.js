// Neanes plugin bridge. A plugin page loads it with
//   <script src="/__neanes/bridge.js"></script>
// and then uses window.neanes (types: /__neanes/bridge.d.ts).
(() => {
  const host = window.parent;
  const pending = new Map();
  const listeners = new Map();
  let nextId = 0;

  function request(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      const message = { neanes: 1, kind: 'request', id, method };
      if (params !== undefined) {
        message.params = params;
      }
      // The editor checks that messages come from this page's frame.
      host.postMessage(message, '*');
    });
  }

  function toError(error) {
    const result = new Error(error?.message ?? 'The editor request failed.');
    result.code = error?.code;
    result.details = error;
    return result;
  }

  function on(event, callback) {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(callback);
    return () => set.delete(callback);
  }

  window.addEventListener('message', (event) => {
    const message = event.data;
    if (event.source !== host || message?.neanes !== 1) {
      return;
    }
    if (message.kind === 'response') {
      const call = pending.get(message.id);
      if (call) {
        pending.delete(message.id);
        if (message.ok) {
          call.resolve(message.result);
        } else {
          call.reject(toError(message.error));
        }
      }
    } else if (message.kind === 'event') {
      for (const callback of listeners.get(message.event) ?? []) {
        callback(message.payload);
      }
    }
  });

  const editor = {
    call: (tool, args = {}) =>
      request('editor.call', { tool, arguments: args }),
    async selectedDocument() {
      const documents = await editor.call('list_documents');
      return documents.find((document) => document.selected) ?? null;
    },
    onChange: (callback) => on('editor.changed', callback),
    onSelectionChange: (callback) => on('editor.selectionChanged', callback),
    onDocumentChange: (callback) => on('editor.documentChanged', callback),
  };

  const backend = {
    start: () => request('backend.start'),
    write: (data) =>
      request('backend.write', {
        data: typeof data === 'string' ? new TextEncoder().encode(data) : data,
      }),
    stop: () => request('backend.stop'),
    onData: (callback) =>
      on('backend.data', (payload) => callback(payload.data)),
    onExit: (callback) => on('backend.exit', callback),
  };

  window.neanes = Object.freeze({ editor, backend });
})();
