// The paste menu: a small clip picker that opens over the page at the text field you're typing in.

/**
 * Runs inside the page (in each frame) through chrome.scripting, so it must not use anything outside itself.
 * Opens the menu in the frame that has focus and returns whether it did. Running it again closes the menu.
 * The menu lives in a closed shadow root, so the page can't read the clips it lists; it asks Copyhold for
 * clips with a one-time token, and for a clip's text only when one is chosen.
 * @param {string} token
 * @param {Record<string, string>} strings Localized text: title, search, empty, locked, copyOnly, close.
 * @param {boolean} force Opens in this frame even without focus, when no other frame could.
 */
export function openPasteMenu(token, strings, force) {
  const hostId = "copyhold-paste-menu";
  const open = document.getElementById(hostId);
  if (open) {
    open.dispatchEvent(new Event("copyhold-close"));
    return true;
  }
  if (!force && !document.hasFocus()) return false;

  // The focused element, looking inside open shadow roots.
  let target = document.activeElement;
  while (target?.shadowRoot?.activeElement) target = target.shadowRoot.activeElement;
  // Focus in a child frame belongs to that frame's menu.
  if (!force && (target?.tagName === "IFRAME" || target?.tagName === "FRAME")) return false;
  const textTypes = ["text", "search", "email", "url", "tel", ""];
  const textField = (target instanceof HTMLInputElement && textTypes.includes(target.type)) || target instanceof HTMLTextAreaElement
    ? /** @type {HTMLInputElement | HTMLTextAreaElement} */ (target) : null;
  const isField = Boolean(textField);
  const usable = textField ? !textField.readOnly && !textField.disabled : target instanceof HTMLElement && target.isContentEditable;
  const field = usable ? /** @type {HTMLElement} */ (target) : null;
  // Where the caret was, so the clip goes there after the menu has had focus.
  const fieldRange = field && !isField && getSelection()?.rangeCount ? getSelection().getRangeAt(0).cloneRange() : null;
  const inputRange = field && textField ? [textField.selectionStart, textField.selectionEnd] : null;

  const host = document.createElement("div");
  host.id = hostId;
  host.style.cssText = "all: initial; position: fixed; z-index: 2147483647; inset: 0 auto auto 0;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
    :host { color-scheme: light dark; }
    .panel { box-sizing: border-box; inline-size: min(380px, calc(100vw - 16px)); padding: 8px; border-radius: 12px;
      font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1d2330; background: #fff;
      border: 1px solid #d3d7e0; box-shadow: 0 1px 2px #1d23300f, 0 12px 32px #1d233029; }
    .head { display: flex; align-items: center; gap: 8px; margin: 0 2px 6px; font-size: 12px; font-weight: 600; color: #4334a3; }
    .head span { flex: 1; }
    button { font: inherit; color: #5b6474; background: none; border: 0; border-radius: 6px; padding: 2px 6px; cursor: pointer; }
    button:hover { background: #f0eefc; }
    input { box-sizing: border-box; inline-size: 100%; padding: 7px 10px; font: inherit; color: inherit; background: #f5f6f9;
      border: 1px solid #d3d7e0; border-radius: 8px; outline: none; }
    input:focus { border-color: #4334a3; box-shadow: 0 0 0 2px #4334a333; }
    ul { list-style: none; margin: 6px 0 0; padding: 0; max-block-size: 288px; overflow-y: auto; }
    li { display: grid; grid-template-columns: 1fr auto; gap: 8px; padding: 6px 8px; border-radius: 8px; cursor: pointer; }
    li[aria-selected="true"] { background: #f0eefc; }
    .label { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .detail { color: #5b6474; font-size: 12px; white-space: nowrap; }
    .note { margin: 8px 4px 2px; color: #5b6474; font-size: 12px; }
    @media (prefers-color-scheme: dark) {
      .panel { color: #e8ebf1; background: #181c25; border-color: #3a4150; box-shadow: 0 12px 32px #0008; }
      .head { color: #bcb2ff; }
      input { background: #1f2430; border-color: #3a4150; }
      input:focus { border-color: #bcb2ff; box-shadow: 0 0 0 2px #bcb2ff33; }
      li[aria-selected="true"], button:hover { background: #2a2646; }
      .detail, .note, button { color: #a6b0c0; }
    }
  </style>
  <div class="panel" role="dialog" aria-modal="false">
    <div class="head"><span class="title"></span><button type="button" class="close"></button></div>
    <input type="search" role="combobox" aria-autocomplete="list" aria-expanded="true" autocomplete="off" spellcheck="false">
    <ul role="listbox"></ul>
    <p class="note" role="status"></p>
  </div>`;
  const panel = /** @type {HTMLElement} */ (root.querySelector(".panel"));
  const input = /** @type {HTMLInputElement} */ (root.querySelector("input"));
  const listbox = /** @type {HTMLElement} */ (root.querySelector("ul"));
  const note = /** @type {HTMLElement} */ (root.querySelector(".note"));
  const closeButton = /** @type {HTMLButtonElement} */ (root.querySelector(".close"));
  root.querySelector(".title").textContent = strings.title;
  panel.setAttribute("aria-label", strings.title);
  closeButton.textContent = "✕";
  closeButton.setAttribute("aria-label", strings.close);
  input.placeholder = strings.search;
  input.setAttribute("aria-label", strings.search);
  listbox.id = "copyhold-clips";
  input.setAttribute("aria-controls", listbox.id);
  if (!field) note.textContent = strings.copyOnly;

  /** @type {{ id: string, label: string, detail: string }[]} */
  let items = [];
  let active = 0;
  let closed = false;
  let searchVersion = 0;

  function place() {
    const width = panel.offsetWidth || 380;
    const height = panel.offsetHeight || 340;
    const anchor = field?.getBoundingClientRect();
    let left = anchor ? anchor.left : (innerWidth - width) / 2;
    let top = anchor ? anchor.bottom + 6 : 64;
    if (anchor && top + height > innerHeight - 8 && anchor.top - height - 6 > 8) top = anchor.top - height - 6;
    left = Math.max(8, Math.min(left, innerWidth - width - 8));
    top = Math.max(8, Math.min(top, innerHeight - height - 8));
    host.style.left = `${left}px`;
    host.style.top = `${top}px`;
  }

  function render() {
    listbox.replaceChildren(...items.map((item, index) => {
      const row = document.createElement("li");
      row.id = `copyhold-clip-${index}`;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(index === active));
      const label = document.createElement("span");
      label.className = "label";
      label.textContent = item.label;
      const detail = document.createElement("span");
      detail.className = "detail";
      detail.textContent = item.detail;
      row.append(label, detail);
      row.addEventListener("mousedown", (event) => event.preventDefault());
      row.addEventListener("click", () => choose(index));
      return row;
    }));
    if (items.length) input.setAttribute("aria-activedescendant", `copyhold-clip-${active}`);
    else input.removeAttribute("aria-activedescendant");
    listbox.children[active]?.scrollIntoView({ block: "nearest" });
  }

  async function search() {
    const version = ++searchVersion;
    const response = await chrome.runtime.sendMessage({ type: "copyhold-paste-search", token, query: input.value }).catch(() => null);
    if (version !== searchVersion || closed) return;
    if (!response || response.expired) {
      close(true);
      return;
    }
    items = response.items ?? [];
    active = 0;
    render();
    const message = response.locked ? strings.locked : !items.length ? strings.empty : !field ? strings.copyOnly : "";
    note.textContent = message;
    note.hidden = !message;
    place();
  }

  function close(restoreFocus) {
    if (closed) return;
    closed = true;
    removeEventListener("pointerdown", outside, true);
    removeEventListener("resize", place);
    host.remove();
    if (!restoreFocus || !field) return;
    field.focus({ preventScroll: true });
    if (inputRange) /** @type {HTMLInputElement} */ (field).setSelectionRange(inputRange[0], inputRange[1]);
    else if (fieldRange) {
      getSelection().removeAllRanges();
      getSelection().addRange(fieldRange);
    }
  }

  async function choose(index) {
    const item = items[index];
    if (!item) return;
    const response = await chrome.runtime.sendMessage({ type: "copyhold-paste-pick", token, id: item.id }).catch(() => null);
    if (typeof response?.text !== "string") {
      close(true);
      return;
    }
    const text = response.text;
    if (!field) {
      await navigator.clipboard.writeText(text).catch(() => {});
      close(false);
      return;
    }
    close(true);
    // insertText goes through the browser's editing, so the page sees a normal input and Undo works.
    if (document.execCommand("insertText", false, text)) return;
    if (isField) {
      const element = /** @type {HTMLInputElement} */ (field);
      element.setRangeText(text, element.selectionStart ?? element.value.length, element.selectionEnd ?? element.value.length, "end");
      element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }
  }

  function outside(event) {
    if (!event.composedPath().includes(host)) close(false);
  }

  input.addEventListener("input", search);
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[event.key];
    if (move && items.length) {
      event.preventDefault();
      active = Math.max(0, Math.min(items.length - 1, active + move));
      render();
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "Tab") {
      close(true);
    }
  });
  // Keys typed in the menu stay in it, so page shortcuts don't fire.
  for (const type of ["keyup", "keypress"]) input.addEventListener(type, (event) => event.stopPropagation());
  closeButton.addEventListener("click", () => close(true));
  host.addEventListener("copyhold-close", () => close(true));
  addEventListener("pointerdown", outside, true);
  addEventListener("resize", place);

  (document.body ?? document.documentElement).append(host);
  place();
  input.focus({ preventScroll: true });
  search();
  return true;
}
