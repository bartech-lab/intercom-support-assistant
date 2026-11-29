'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  loadSidebar,
  controlsOf,
  enable,
  press,
  openMenu,
  optionRows,
  choose,
} = require('../support/temporary-notes-harness');

test('a focused dropdown survives an observer pass on the same contact', () => {
  const win = loadSidebar();
  const panel = controlsOf(win);
  enable(win, panel);
  choose(win, panel, 'custom-delay');
  const before = win.ISA_TEMPORARY_NOTES_UI.getPanel();
  panel.unit.focus();

  const input = win.document.querySelector('textarea[data-testid="note-input"]');
  input.replaceWith(input.cloneNode());
  win.refreshTemporaryNoteControls();

  assert.equal(win.ISA_TEMPORARY_NOTES_UI.getPanel(), before,
    'the panel is not rebuilt while a control holds focus, even though the host swapped the input');
  assert.equal(panel.unit.isConnected, true, 'the open dropdown keeps its anchor node');
  assert.equal(win.document.querySelectorAll('.isa-temporary-note-controls').length, 1);
});

test('an open listbox survives the host replacing the note input', () => {
  const win = loadSidebar();
  const panel = controlsOf(win);
  enable(win, panel);
  const layer = openMenu(win, panel.choice);
  const rows = optionRows(layer).length;

  const before = win.ISA_TEMPORARY_NOTES_UI.getPanel();
  const input = win.document.querySelector('[data-testid="notes-section"] textarea[data-testid="note-input"]');
  input.replaceWith(input.cloneNode());
  win.refreshTemporaryNoteControls();
  win.refreshTemporaryNoteControls();

  assert.equal(win.ISA_TEMPORARY_NOTES_UI.getPanel(), before, 'the panel is not rebuilt while its listbox is open');
  assert.equal(win.ISA_TEMPORARY_NOTES_UI.openMenuLayer(), layer, 'the same layer is still open');
  assert.equal(layer.isConnected, true);
  assert.equal(optionRows(layer).length, rows);
});

test('a listbox whose trigger is torn out closes instead of parking in the page corner', () => {
  const win = loadSidebar();
  const panel = controlsOf(win);
  enable(win, panel);
  const layer = openMenu(win, panel.choice);

  panel.controls.remove();
  win.dispatchEvent(new win.Event('scroll'));

  assert.equal(win.ISA_TEMPORARY_NOTES_UI.openMenuLayer(), null, 'the orphaned layer is closed');
  assert.equal(layer.isConnected, false);
  assert.equal(win.document.querySelectorAll('.isa-temporary-note-menu').length, 0);
});

test('a press on an injected control never reaches a host drag or click handler', () => {
  const types = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click'];
  for (const enabled of [false, true]) {
    const win = loadSidebar();
    const panel = controlsOf(win);
    if (enabled) enable(win, panel);
    const seen = [];
    const sidebar = win.document.querySelector('aside[data-test-conversation-details-sidebar="true"]');
    types.forEach((type) => {
      sidebar.addEventListener(type, () => seen.push(`sidebar ${type}`));
      win.document.addEventListener(type, () => seen.push(`document ${type}`));
    });
    types.forEach((type) => {
      panel.choice.dispatchEvent(new win.Event(type, { bubbles: true, composed: true }));
    });
    assert.deepEqual(seen, [], `the host sees no part of the press with auto-delete ${enabled ? 'on' : 'off'}`);
  }
});
