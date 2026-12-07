import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";

test("module runtime factories cannot reject a service solely for production-aws", () => {
  const violations: string[] = [];
  for (const file of readdirSync("modules", { recursive: true, encoding: "utf8" })) {
    if (!/(^|[/\\-])runtime\.ts$/.test(file)) continue;
    const source = ts.createSourceFile(file, readFileSync(join("modules", file), "utf8"), ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      if (ts.isIfStatement(node) && ts.isBinaryExpression(node.expression)
          && [ts.SyntaxKind.EqualsEqualsEqualsToken,ts.SyntaxKind.EqualsEqualsToken].includes(node.expression.operatorToken.kind)
          && [node.expression.left,node.expression.right].some(value => ts.isStringLiteral(value) && value.text === "production-aws")
          && /throw\s+new\s+\w*Unavailable/.test(node.thenStatement.getText(source))) violations.push(file);
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  assert.deepEqual(violations, []);
});
