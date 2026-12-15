import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  search,
  setSearchQuery,
} from '@codemirror/search';
import { EditorView, type Panel, type ViewUpdate } from '@codemirror/view';
import { formatMatchCount, matchStats } from '../../lib/editorSearch';
import type { T } from '../../i18n';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  up: ['m18 15-6-6-6 6'],
  down: ['m6 9 6 6 6-6'],
  right: ['m9 18 6-6-6-6'],
  close: ['M18 6 6 18', 'm6 6 12 12'],
} as const;

function icon(name: keyof typeof ICONS): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  attrs: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function iconButton(name: keyof typeof ICONS, label: string): HTMLButtonElement {
  const button = el('button', 'cm-find-btn', { type: 'button', title: label, 'aria-label': label });
  button.append(icon(name));
  return button;
}

function toggleButton(text: string, label: string): HTMLButtonElement {
  const button = el('button', 'cm-find-toggle', {
    type: 'button',
    title: label,
    'aria-label': label,
    'aria-pressed': 'false',
  });
  button.textContent = text;
  return button;
}

function textButton(text: string, label: string): HTMLButtonElement {
  const button = el('button', 'cm-find-text-btn', { type: 'button', title: label, 'aria-label': label });
  button.textContent = text;
  return button;
}

function createFindPanel(view: EditorView, t: T): Panel {
  const initial = getSearchQuery(view.state);

  const findInput = el('input', 'cm-find-input', {
    type: 'text',
    placeholder: t('editor.find.find'),
    'aria-label': t('editor.find.find'),
    'main-field': 'true',
    spellcheck: 'false',
    autocomplete: 'off',
    autocapitalize: 'off',
  });
  const replaceInput = el('input', 'cm-find-input', {
    type: 'text',
    placeholder: t('editor.find.replace'),
    'aria-label': t('editor.find.replace'),
    spellcheck: 'false',
    autocomplete: 'off',
    autocapitalize: 'off',
  });
  const caseBtn = toggleButton('Aa', t('editor.find.matchCase'));
  const wordBtn = toggleButton('W', t('editor.find.wholeWord'));
  const regexBtn = toggleButton('.*', t('editor.find.regexp'));
  const count = el('span', 'cm-find-count', { 'aria-live': 'polite' });
  const prevBtn = iconButton('up', t('editor.find.previous'));
  const nextBtn = iconButton('down', t('editor.find.next'));
  const closeBtn = iconButton('close', t('editor.find.close'));
  const expandBtn = iconButton('right', t('editor.find.toggleReplace'));
  expandBtn.classList.add('cm-find-expand');
  const replaceBtn = textButton(t('editor.find.replace'), t('editor.find.replaceOne'));
  const replaceAllBtn = textButton(t('editor.find.all'), t('editor.find.replaceAll'));

  const findField = el('div', 'cm-find-field');
  findField.append(findInput, caseBtn, wordBtn, regexBtn);
  const replaceField = el('div', 'cm-find-field');
  replaceField.append(replaceInput);

  const findRow = el('div', 'cm-find-row');
  findRow.append(findField, count, prevBtn, nextBtn, closeBtn);
  const replaceRow = el('div', 'cm-find-row cm-find-replace-row');
  replaceRow.append(replaceField, replaceBtn, replaceAllBtn);

  const rows = el('div', 'cm-find-rows');
  rows.append(findRow, replaceRow);
  const dom = el('div', 'cm-find', { role: 'search' });
  dom.append(expandBtn, rows);

  const setPressed = (button: HTMLButtonElement, on: boolean) => {
    button.setAttribute('aria-pressed', String(on));
    button.classList.toggle('cm-find-on', on);
  };
  const setExpanded = (on: boolean) => {
    dom.classList.toggle('cm-find-expanded', on);
    expandBtn.setAttribute('aria-expanded', String(on));
  };

  const readQuery = () =>
    new SearchQuery({
      search: findInput.value,
      replace: replaceInput.value,
      caseSensitive: caseBtn.getAttribute('aria-pressed') === 'true',
      wholeWord: wordBtn.getAttribute('aria-pressed') === 'true',
      regexp: regexBtn.getAttribute('aria-pressed') === 'true',
    });

  const refreshCount = (state = view.state) => {
    const query = getSearchQuery(state);
    const hasQuery = query.search !== '';
    const invalid = hasQuery && !query.valid;
    const stats = matchStats(state, query);
    count.textContent = invalid ? t('editor.find.invalidPattern') : formatMatchCount(stats, hasQuery, t);
    const empty = hasQuery && !invalid && stats.total === 0;
    findField.classList.toggle('cm-find-error', invalid || empty);
  };

  // Selects the first match at or after the caret, so typing narrows in place like an IDE's find.
  const jumpToNearest = () => {
    const query = getSearchQuery(view.state);
    if (!query.valid) return;
    const { from } = view.state.selection.main;
    const cursor = query.getCursor(view.state, from);
    const hit = cursor.next();
    const match = hit.done ? query.getCursor(view.state).next() : hit;
    if (match.done) return;
    view.dispatch({
      selection: { anchor: match.value.from, head: match.value.to },
      effects: EditorView.scrollIntoView(match.value.from, { y: 'center' }),
    });
  };

  const commit = (jump: boolean) => {
    view.dispatch({ effects: setSearchQuery.of(readQuery()) });
    if (jump) jumpToNearest();
    refreshCount();
  };

  const toggle = (button: HTMLButtonElement) => {
    setPressed(button, button.getAttribute('aria-pressed') !== 'true');
    commit(true);
  };

  const close = () => {
    closeSearchPanel(view);
    view.focus();
  };

  findInput.addEventListener('input', () => commit(true));
  replaceInput.addEventListener('input', () => commit(false));
  for (const button of [caseBtn, wordBtn, regexBtn]) {
    button.addEventListener('click', () => {
      toggle(button);
      findInput.focus();
    });
  }
  prevBtn.addEventListener('click', () => findPrevious(view));
  nextBtn.addEventListener('click', () => findNext(view));
  closeBtn.addEventListener('click', close);
  expandBtn.addEventListener('click', () => {
    const next = !dom.classList.contains('cm-find-expanded');
    setExpanded(next);
    (next ? replaceInput : findInput).focus();
  });
  replaceBtn.addEventListener('click', () => replaceNext(view));
  replaceAllBtn.addEventListener('click', () => replaceAll(view));

  dom.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && event.altKey) {
      event.preventDefault();
      replaceAll(view);
    } else if (event.key === 'Enter' && event.target === replaceInput) {
      event.preventDefault();
      replaceNext(view);
    } else if (event.key === 'Enter' && event.target === findInput) {
      event.preventDefault();
      (event.shiftKey ? findPrevious : findNext)(view);
    }
  });

  const sync = (query: SearchQuery) => {
    if (findInput.value !== query.search) findInput.value = query.search;
    if (replaceInput.value !== query.replace) replaceInput.value = query.replace;
    setPressed(caseBtn, query.caseSensitive);
    setPressed(wordBtn, query.wholeWord);
    setPressed(regexBtn, query.regexp);
  };

  sync(initial);
  setExpanded(initial.replace !== '');
  refreshCount();

  return {
    dom,
    top: true,
    mount() {
      findInput.focus();
      findInput.select();
    },
    update(update: ViewUpdate) {
      const queryChanged = update.transactions.some((tr) =>
        tr.effects.some((effect) => effect.is(setSearchQuery)),
      );
      if (queryChanged) sync(getSearchQuery(update.state));
      if (queryChanged || update.docChanged || update.selectionSet) refreshCount(update.state);
    },
  };
}

export const sqlSearch = (t: T) => search({ top: true, createPanel: (view) => createFindPanel(view, t) });
