import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const root = fileURLToPath(new URL('../src/', import.meta.url));
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? files(join(dir, entry.name)) : entry.name.endsWith('.tsx') ? [join(dir, entry.name)] : []);
}
const conventional = /^(?:הוספ(?:ת|ה|ף|י)|עריכ(?:ת|ה)|מחיק(?:ת|ה)|מחק|שמור|שמירת|שמירה|תצוגה מקדימה|רענו?ן|רענן|שחזור|ביטול|הדפסה)(?:\s|$)/;
const getAttribute = (node, name) => node.attributes.properties.find(attribute => !ts.isJsxSpreadAttribute(attribute) && attribute.name.getText() === name);

test('standard admin actions never render a text button and all shared icon actions have accessible labels', () => {
  const failures = [];
  for (const path of files(root)) {
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === 'Button') {
        const visible = node.children.filter(ts.isJsxText).map(child => child.getText(source)).join('').trim();
        if (conventional.test(visible)) failures.push(`${basename(path)}: ${visible}`);
      }
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'IconAction') {
        if (!getAttribute(node, 'label') || getAttribute(node, 'text')) failures.push(`${basename(path)}: unlabeled or text icon action`);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  assert.deepEqual(failures, []);
});

test('shared action always renders icons with tooltip, accessible label and native submit support', () => {
  const source = readFileSync(join(root, 'shared/components/IconAction.tsx'), 'utf8');
  assert.match(source, /<Tooltip label=\{tooltip\}/);
  assert.match(source, /'aria-label': label/);
  assert.match(source, /type=\{type\}/);
  assert.doesNotMatch(source, /<Button\b|text\?:/);
});
