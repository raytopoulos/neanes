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
    select: (documentId, elementRefs) =>
      request('editor.select', { documentId, elementRefs }),
    importOcr: (result, { documentId = null, title } = {}) =>
      request('editor.importOcr', { result, documentId, title }),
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

  const i18n = {
    neumeNames: () => request('i18n.neumeNames'),
    onLanguageChange: (callback) => on('i18n.languageChanged', callback),
  };

  window.neanes = Object.freeze({ editor, backend, i18n });

  // <neanes-icon name="eraser"></neanes-icon> shows a Phosphor icon, as
  // Neanes' menus and dialogs do; `weight` is regular (default), thin, light,
  // bold, fill or duotone. <neanes-icon set="neanes" name="martyria"> shows one
  // of Neanes' own icons. Icons take the text color, at 1.25em; the red parts
  // of Neanes' icons use --neanes-icon-accent.
  const svgs = new Map();

  function iconUrl(set, name, weight) {
    if (set === 'neanes') {
      return `/__neanes/icons/${encodeURIComponent(name)}.svg`;
    }
    const file = weight === 'regular' ? name : `${name}-${weight}`;
    return `/__neanes/phosphor/${encodeURIComponent(weight)}/${encodeURIComponent(file)}.svg`;
  }

  function loadSvg(url) {
    let svg = svgs.get(url);
    if (!svg) {
      svg = fetch(url).then((response) => {
        if (!response.ok) {
          throw new Error(`No icon at ${url}`);
        }
        return response.text();
      });
      svgs.set(url, svg);
      svg.catch(() => svgs.delete(url));
    }
    return svg;
  }

  function toSvgElement(text, set) {
    const svg = new DOMParser().parseFromString(
      text,
      'image/svg+xml',
    ).documentElement;
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    if (set === 'neanes') {
      for (const accent of svg.querySelectorAll('[fill="#f00"]')) {
        accent.removeAttribute('fill');
        accent.classList.add('neanes-icon-accent');
      }
    }
    return document.importNode(svg, true);
  }

  const style = document.createElement('style');
  style.textContent = `
    :where(neanes-icon) {
      display: inline-block;
      flex: none;
      width: 1.25em;
      height: 1.25em;
      vertical-align: -0.25em;
    }
    :where(neanes-icon) > svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    :where(neanes-icon .neanes-icon-accent) {
      fill: var(--neanes-icon-accent, oklch(0.577 0.245 27.325));
    }
  `;
  document.head.append(style);

  class NeanesIcon extends HTMLElement {
    static observedAttributes = ['name', 'set', 'weight'];
    #shown = null;

    connectedCallback() {
      this.#load();
    }

    attributeChangedCallback() {
      if (this.isConnected) {
        this.#load();
      }
    }

    async #load() {
      const name = this.getAttribute('name');
      const set = this.getAttribute('set') ?? 'phosphor';
      const weight = this.getAttribute('weight') ?? 'regular';
      if (!name) {
        this.replaceChildren();
        return;
      }
      const url = iconUrl(set, name, weight);
      if (url === this.#shown) {
        return;
      }
      this.#shown = url;
      try {
        const text = await loadSvg(url);
        if (this.#shown === url) {
          this.replaceChildren(toSvgElement(text, set));
        }
      } catch (error) {
        if (this.#shown === url) {
          this.#shown = null;
          this.replaceChildren();
        }
        console.warn(error.message);
      }
    }
  }

  customElements.define('neanes-icon', NeanesIcon);
})();
