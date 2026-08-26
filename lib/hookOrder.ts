/**
 * Finds hooks that run after a conditional return.
 *
 * React calls hooks in order and counts them. A hook below an early return is
 * called on some renders and not others, so React throws "Rendered more hooks
 * than during the previous render" — the error boundary catches it, and the
 * router sends the user to the home tab. From the outside that looks like a
 * routing bug, which is exactly why it has shipped twice here: once in
 * `app/_layout.tsx`, where the app crashed on every launch, and once in
 * `app/crm.tsx`, where the CRM screen bounced home.
 *
 * Neither typecheck nor 286 passing tests saw either of them.
 *
 * This walks the real TypeScript AST rather than matching text: a `return`
 * inside a callback, a nested function, or a JSX attribute is not an early
 * return from the component, and no regex reliably tells those apart.
 */

import * as ts from 'typescript';

export interface HookOrderViolation {
  file: string;
  line: number;
  hook: string;
  /** Line of the conditional return that precedes it. */
  returnLine: number;
}

const HOOK = /^use[A-Z]/;

/** A function that can hold hooks: a component or a custom hook. */
function isHookScope(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node)
  );
}

function hookNameOf(node: ts.Node): string | null {
  if (!ts.isCallExpression(node)) return null;
  const callee = node.expression;
  if (ts.isIdentifier(callee) && HOOK.test(callee.text)) return callee.text;
  // `React.useMemo(...)`
  if (ts.isPropertyAccessExpression(callee) && HOOK.test(callee.name.text)) {
    return `${callee.expression.getText()}.${callee.name.text}`;
  }
  return null;
}

/**
 * Statements directly in a function body, in order — not those nested inside
 * another function, which have their own call order.
 */
function scanBody(
  body: ts.Block,
  source: ts.SourceFile,
  file: string,
  out: HookOrderViolation[],
): void {
  let firstReturnLine: number | null = null;

  const lineOf = (node: ts.Node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

  for (const statement of body.statements) {
    // A bare `return` at the end is the component's own render, not an early
    // exit — only returns guarded by a condition can be skipped.
    const isConditionalReturn =
      (ts.isIfStatement(statement) && containsReturn(statement)) ||
      (ts.isReturnStatement(statement) && statement !== body.statements[body.statements.length - 1]);

    if (isConditionalReturn && firstReturnLine === null) {
      firstReturnLine = lineOf(statement);
      continue;
    }

    if (firstReturnLine === null) continue;

    // Past an early return: any hook call at this level is unreachable on
    // some renders.
    const visit = (node: ts.Node) => {
      if (isHookScope(node)) return; // a nested function has its own order
      const hook = hookNameOf(node);
      if (hook) {
        out.push({ file, line: lineOf(node), hook, returnLine: firstReturnLine as number });
      }
      ts.forEachChild(node, visit);
    };
    visit(statement);
  }
}

function containsReturn(node: ts.Node): boolean {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (isHookScope(n)) return;
    if (ts.isReturnStatement(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(node, visit);
  return found;
}

/** Every hook-after-early-return in one file. */
export function findHookOrderViolations(file: string, contents: string): HookOrderViolation[] {
  const source = ts.createSourceFile(file, contents, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: HookOrderViolation[] = [];

  const visit = (node: ts.Node) => {
    if (isHookScope(node) && node.body && ts.isBlock(node.body)) {
      // Only functions that use hooks at all are components or custom hooks.
      let usesHooks = false;
      const probe = (n: ts.Node) => {
        if (usesHooks) return;
        if (isHookScope(n) && n !== node) return;
        if (hookNameOf(n)) usesHooks = true;
        else ts.forEachChild(n, probe);
      };
      ts.forEachChild(node.body, probe);
      if (usesHooks) scanBody(node.body, source, file, out);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  return out;
}
