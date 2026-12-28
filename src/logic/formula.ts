export type FormulaUnit = "money" | "number";
type ExprUnit = "literal" | "money" | "number";

export type FormulaNode =
  | { type: "number"; value: number }
  | { type: "id"; name: string }
  | { type: "unary"; op: "-"; arg: FormulaNode }
  | {
      type: "binary";
      op: "+" | "-" | "*" | "/";
      left: FormulaNode;
      right: FormulaNode;
    };

interface Token {
  kind: "number" | "id" | "op" | "lparen" | "rparen" | "eof";
  text: string;
  value?: number;
  pos: number;
}

export const MAX_FORMULA_LENGTH = 120;
export const MAX_FORMULA_DEPTH = 8;

const TIME_DIFF_RE = /^([a-z][a-z0-9_]{0,23})\s*-\s*([a-z][a-z0-9_]{0,23})$/;

/**
 * Matches a formula that is strictly `<id> - <id>` (used for hours between two time fields).
 */
export function matchTimeDiffFormula(
  source: string,
): { leftId: string; rightId: string } | null {
  const m = TIME_DIFF_RE.exec(source.trim());
  if (!m) return null;
  return { leftId: m[1]!, rightId: m[2]! };
}

export type FormulaParseResult =
  | { ok: true; ast: FormulaNode; ids: string[] }
  | { ok: false; error: string };

export interface FormulaValidationContext {
  /** Map of allowed identifier -> unit ("money" | "number"). */
  allowed: ReadonlyMap<string, FormulaUnit>;
  /** Declared unit of the field or total holding this formula. */
  declaredUnit: FormulaUnit;
  /** Optional explanation for disallowed ids (e.g. wrong type, later field, or field in total formula). */
  disallowedReason?: (id: string) => string | null;
}

function tokenize(source: string): { ok: true; tokens: Token[] } | { ok: false; error: string } {
  const tokens: Token[] = [];
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i]!;

    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }

    if ((ch >= "0" && ch <= "9") || ch === ".") {
      const start = i;
      let hasDigit = false;
      let dotCount = 0;
      while (i < len) {
        const c = source[i]!;
        if (c >= "0" && c <= "9") {
          hasDigit = true;
          i += 1;
        } else if (c === ".") {
          dotCount += 1;
          i += 1;
        } else {
          break;
        }
      }
      const text = source.slice(start, i);
      if (!hasDigit || dotCount > 1 || text.endsWith(".")) {
        return {
          ok: false,
          error: `invalid number "${text}" at position ${start + 1}`,
        };
      }
      // Reject numbers glued to letters like "2x"
      if (i < len && /[a-zA-Z_]/.test(source[i]!)) {
        return {
          ok: false,
          error: `missing operator between number "${text}" and "${source[i]}" at position ${i + 1}; use "*" for multiplication`,
        };
      }
      const value = Number(text);
      if (!Number.isFinite(value)) {
        return {
          ok: false,
          error: `number "${text}" is out of range at position ${start + 1}`,
        };
      }
      tokens.push({ kind: "number", text, value, pos: start });
      continue;
    }

    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
      const start = i;
      i += 1;
      while (i < len) {
        const c = source[i]!;
        if (
          (c >= "a" && c <= "z") ||
          (c >= "A" && c <= "Z") ||
          (c >= "0" && c <= "9") ||
          c === "_"
        ) {
          i += 1;
        } else {
          break;
        }
      }
      const text = source.slice(start, i);
      tokens.push({ kind: "id", text, pos: start });
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/") {
      tokens.push({ kind: "op", text: ch, pos: i });
      i += 1;
      continue;
    }

    if (ch === "(") {
      tokens.push({ kind: "lparen", text: "(", pos: i });
      i += 1;
      continue;
    }

    if (ch === ")") {
      tokens.push({ kind: "rparen", text: ")", pos: i });
      i += 1;
      continue;
    }

    return {
      ok: false,
      error: `unexpected character "${ch}" at position ${i + 1}; formulas only support numbers, ids, + - * / and ( )`,
    };
  }

  tokens.push({ kind: "eof", text: "", pos: len });
  return { ok: true, tokens };
}

class Parser {
  private readonly tokens: Token[];
  private pos = 0;
  private parenDepth = 0;
  private unaryDepth = 0;
  readonly ids = new Set<string>();

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? this.tokens[this.tokens.length - 1]!;
  }

  private advance(): Token {
    const tok = this.peek();
    if (this.pos < this.tokens.length - 1) {
      this.pos += 1;
    }
    return tok;
  }

  parse(): { ok: true; ast: FormulaNode } | { ok: false; error: string } {
    try {
      const ast = this.parseExpr();
      const next = this.peek();
      if (next.kind !== "eof") {
        return {
          ok: false,
          error: `unexpected "${next.text}" at position ${next.pos + 1}`,
        };
      }
      return { ok: true, ast };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "invalid formula",
      };
    }
  }

  private parseExpr(): FormulaNode {
    let left = this.parseTerm();
    while (
      this.peek().kind === "op" &&
      (this.peek().text === "+" || this.peek().text === "-")
    ) {
      const op = this.advance().text as "+" | "-";
      const right = this.parseTerm();
      left = { type: "binary", op, left, right };
    }
    return left;
  }

  private parseTerm(): FormulaNode {
    let left = this.parseUnary();
    while (
      this.peek().kind === "op" &&
      (this.peek().text === "*" || this.peek().text === "/")
    ) {
      const op = this.advance().text as "*" | "/";
      const right = this.parseUnary();
      left = { type: "binary", op, left, right };
    }
    return left;
  }

  private parseUnary(): FormulaNode {
    if (this.peek().kind === "op" && this.peek().text === "-") {
      this.unaryDepth += 1;
      if (this.unaryDepth > MAX_FORMULA_DEPTH) {
        throw new Error(
          `too many nested unary minus signs (max ${MAX_FORMULA_DEPTH})`,
        );
      }
      this.advance();
      const arg = this.parseUnary();
      this.unaryDepth -= 1;
      return { type: "unary", op: "-", arg };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): FormulaNode {
    const tok = this.peek();

    if (tok.kind === "number") {
      this.advance();
      return { type: "number", value: tok.value! };
    }

    if (tok.kind === "id") {
      this.advance();
      this.ids.add(tok.text);
      return { type: "id", name: tok.text };
    }

    if (tok.kind === "lparen") {
      this.advance();
      this.parenDepth += 1;
      if (this.parenDepth > MAX_FORMULA_DEPTH) {
        throw new Error(
          `brackets nested too deeply (max depth ${MAX_FORMULA_DEPTH})`,
        );
      }
      if (this.peek().kind === "rparen") {
        throw new Error(`empty brackets "()" at position ${tok.pos + 1}`);
      }
      const expr = this.parseExpr();
      const closing = this.peek();
      if (closing.kind !== "rparen") {
        throw new Error(
          `missing closing ")" for "(" at position ${tok.pos + 1}`,
        );
      }
      this.advance();
      this.parenDepth -= 1;
      return expr;
    }

    if (tok.kind === "eof") {
      throw new Error("formula ended unexpectedly; expected a number, id, or (");
    }

    throw new Error(
      `unexpected "${tok.text}" at position ${tok.pos + 1}; expected a number, id, or (`,
    );
  }
}

function validateAstUnits(
  node: FormulaNode,
  ctx: FormulaValidationContext,
): { ok: true; unit: ExprUnit } | { ok: false; error: string } {
  if (node.type === "number") {
    return { ok: true, unit: "literal" };
  }

  if (node.type === "id") {
    const unit = ctx.allowed.get(node.name);
    if (!unit) {
      const specific = ctx.disallowedReason?.(node.name);
      if (specific) {
        return { ok: false, error: specific };
      }
      const validIds = Array.from(ctx.allowed.keys());
      const hint =
        validIds.length > 0
          ? `allowed ids: ${validIds.join(", ")}`
          : "no numeric ids are available here";
      return {
        ok: false,
        error: `unknown id "${node.name}"; ${hint}`,
      };
    }
    return { ok: true, unit };
  }

  if (node.type === "unary") {
    return validateAstUnits(node.arg, ctx);
  }

  const leftRes = validateAstUnits(node.left, ctx);
  if (!leftRes.ok) return leftRes;
  const rightRes = validateAstUnits(node.right, ctx);
  if (!rightRes.ok) return rightRes;

  const lu = leftRes.unit;
  const ru = rightRes.unit;

  if (node.op === "+" || node.op === "-") {
    if (
      (lu === "money" && ru === "number") ||
      (lu === "number" && ru === "money")
    ) {
      return {
        ok: false,
        error: `cannot mix money and number with "${node.op}" unless one side is a plain number literal`,
      };
    }
    if (lu === "literal") return { ok: true, unit: ru };
    return { ok: true, unit: lu };
  }

  // '*' or '/'
  if (lu === "literal" && ru === "literal") {
    return { ok: true, unit: "literal" };
  }
  if (lu === "literal") {
    return { ok: true, unit: ru };
  }
  if (ru === "literal") {
    return { ok: true, unit: lu };
  }
  if (
    (lu === "money" && ru === "number") ||
    (lu === "number" && ru === "money")
  ) {
    return { ok: true, unit: ctx.declaredUnit };
  }
  if (lu === "money" && ru === "money") {
    return { ok: true, unit: node.op === "/" ? "number" : ctx.declaredUnit };
  }
  return { ok: true, unit: "number" };
}

/**
 * Parses a formula string into an AST without validating ids/units.
 * Enforces max length (120) and max bracket depth (8).
 */
export function parseFormulaSyntax(source: string): FormulaParseResult {
  const trimmed = source.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "formula cannot be empty" };
  }
  if (source.length > MAX_FORMULA_LENGTH) {
    return {
      ok: false,
      error: `formula is too long (${source.length} chars, max ${MAX_FORMULA_LENGTH})`,
    };
  }
  const tokRes = tokenize(trimmed);
  if (!tokRes.ok) {
    return { ok: false, error: tokRes.error };
  }
  const parser = new Parser(tokRes.tokens);
  const parsed = parser.parse();
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  return { ok: true, ast: parsed.ast, ids: Array.from(parser.ids) };
}

/**
 * Parses and validates a formula string against allowed ids and unit rules.
 */
export function parseFormula(
  source: string,
  ctx: FormulaValidationContext,
): FormulaParseResult {
  const syntax = parseFormulaSyntax(source);
  if (!syntax.ok) return syntax;

  const unitRes = validateAstUnits(syntax.ast, ctx);
  if (!unitRes.ok) {
    return { ok: false, error: unitRes.error };
  }

  return syntax;
}

/**
 * Evaluates a parsed formula AST against a prototype-safe value map or record.
 * Returns null on missing/null values, division by zero, or non-finite results.
 */
export function evalFormula(
  ast: FormulaNode,
  env: ReadonlyMap<string, number | null> | Record<string, number | null | undefined>,
): number | null {
  const lookup = (name: string): number | null => {
    let val: number | null | undefined;
    if (env instanceof Map) {
      val = env.get(name);
    } else {
      const rec = env as Record<string, number | null | undefined>;
      val = Object.hasOwn(rec, name) ? rec[name] : undefined;
    }
    if (typeof val !== "number" || !Number.isFinite(val)) {
      return null;
    }
    return val;
  };

  const visit = (node: FormulaNode): number | null => {
    if (node.type === "number") {
      return node.value;
    }
    if (node.type === "id") {
      return lookup(node.name);
    }
    if (node.type === "unary") {
      const v = visit(node.arg);
      if (v === null) return null;
      const out = -v;
      return Object.is(out, -0) ? 0 : out;
    }

    const left = visit(node.left);
    if (left === null) return null;
    const right = visit(node.right);
    if (right === null) return null;

    let res: number;
    switch (node.op) {
      case "+":
        res = left + right;
        break;
      case "-":
        res = left - right;
        break;
      case "*":
        res = left * right;
        break;
      case "/":
        if (right === 0) return null;
        res = left / right;
        break;
    }
    if (!Number.isFinite(res)) return null;
    return Object.is(res, -0) ? 0 : res;
  };

  return visit(ast);
}

/**
 * Convenience helper to parse syntax and evaluate in one step.
 * Returns null if the formula is invalid or any value is missing/uncomputable.
 */
export function evaluateFormulaString(
  source: string,
  env: ReadonlyMap<string, number | null> | Record<string, number | null | undefined>,
): number | null {
  const parsed = parseFormulaSyntax(source);
  if (!parsed.ok) return null;
  return evalFormula(parsed.ast, env);
}
