/**
 * Safe expression evaluator for GeoJSON feature filtering and field calculation.
 * Uses a restricted AST-style approach without access to global scope or eval().
 * Supports: property access, comparisons, logical ops, math, string methods (whitelist), null checks.
 */

import { GeoFeature, PropertyValue } from '../../types/gis';
import { t } from '../../i18n';

type TokenType =
  | 'number'
  | 'string'
  | 'boolean'
  | 'null'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'lbracket'
  | 'rbracket'
  | 'dot'
  | 'comma'
  | 'question'
  | 'colon'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

const OPERATORS = new Set(['===', '!==', '==', '!=', '<=', '>=', '<', '>', '&&', '||', '!', '+', '-', '*', '/', '%', '??']);

const ALLOWED_STRING_METHODS = new Set([
  'includes',
  'startsWith',
  'endsWith',
  'toLowerCase',
  'toUpperCase',
  'trim',
  'indexOf',
  'slice',
  'substring',
  'replace',
]);

const ALLOWED_MATH = new Set(['abs', 'ceil', 'floor', 'round', 'min', 'max', 'sqrt', 'pow']);

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Multi-char operators first
    if (i + 1 < len) {
      const two = input.slice(i, i + 2);
      if (OPERATORS.has(two) || two === '??') {
        tokens.push({ type: 'op', value: two, pos: i });
        i += 2;
        continue;
      }
    }
    if (i + 2 < len) {
      const three = input.slice(i, i + 3);
      if (OPERATORS.has(three)) {
        tokens.push({ type: 'op', value: three, pos: i });
        i += 3;
        continue;
      }
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === '[') {
      tokens.push({ type: 'lbracket', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === ']') {
      tokens.push({ type: 'rbracket', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === '.') {
      tokens.push({ type: 'dot', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === '?') {
      tokens.push({ type: 'question', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon', value: ch, pos: i });
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let str = '';
      while (j < len && input[j] !== quote) {
        if (input[j] === '\\' && j + 1 < len) {
          str += input[j + 1];
          j += 2;
        } else {
          str += input[j];
          j++;
        }
      }
      if (j >= len) throw new Error(t('safeEvaluator.cadena_sin_cerrar_en_posicion', { i }));
      tokens.push({ type: 'string', value: str, pos: i });
      i = j + 1;
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < len && /[0-9]/.test(input[i + 1]))) {
      let j = i;
      while (j < len && /[0-9.]/.test(input[j])) j++;
      const num = input.slice(i, j);
      if (!Number.isFinite(Number(num))) throw new Error(t('safeEvaluator.numero_invalido', { num }));
      tokens.push({ type: 'number', value: num, pos: i });
      i = j;
      continue;
    }

    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i;
      while (j < len && /[a-zA-Z0-9_$]/.test(input[j])) j++;
      const ident = input.slice(i, j);
      if (ident === 'true' || ident === 'false') {
        tokens.push({ type: 'boolean', value: ident, pos: i });
      } else if (ident === 'null' || ident === 'undefined') {
        tokens.push({ type: 'null', value: ident, pos: i });
      } else {
        tokens.push({ type: 'ident', value: ident, pos: i });
      }
      i = j;
      continue;
    }

    if (OPERATORS.has(ch)) {
      tokens.push({ type: 'op', value: ch, pos: i });
      i++;
      continue;
    }

    throw new Error(t('safeEvaluator.caracter_no_permitido_en_expresion', { ch, i }));
  }

  tokens.push({ type: 'eof', value: '', pos: i });
  return tokens;
}

class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private current(): Token {
    return this.tokens[this.pos] ?? { type: 'eof', value: '', pos: -1 };
  }

  private consume(): Token {
    return this.tokens[this.pos++] ?? { type: 'eof', value: '', pos: -1 };
  }

  private expect(type: TokenType, value?: string): Token {
    const tok = this.current();
    if (tok.type !== type || (value !== undefined && tok.value !== value)) {
      throw new Error(
        t('safeEvaluator.se_esperaba_en_pos_encontrado', {
          type,
          value: value ? ` "${value}"` : '',
          pos: tok.pos,
          type2: tok.type,
          value2: tok.value,
        }),
      );
    }
    return this.consume();
  }

  parse(): AstNode {
    const node = this.parseTernary();
    if (this.current().type !== 'eof') {
      throw new Error(t('safeEvaluator.tokens_residuales_en_pos', { pos: this.current().pos }));
    }
    return node;
  }

  private parseTernary(): AstNode {
    let node = this.parseOr();
    if (this.current().type === 'question') {
      this.consume();
      const consequent = this.parseTernary();
      this.expect('colon');
      const alternate = this.parseTernary();
      node = { type: 'ternary', test: node, consequent, alternate };
    }
    return node;
  }

  private parseOr(): AstNode {
    let left = this.parseAnd();
    while (this.current().type === 'op' && this.current().value === '||') {
      this.consume();
      const right = this.parseAnd();
      left = { type: 'binary', op: '||', left, right };
    }
    return left;
  }

  private parseAnd(): AstNode {
    let left = this.parseEquality();
    while (this.current().type === 'op' && this.current().value === '&&') {
      this.consume();
      const right = this.parseEquality();
      left = { type: 'binary', op: '&&', left, right };
    }
    return left;
  }

  private parseEquality(): AstNode {
    let left = this.parseRelational();
    while (this.current().type === 'op' && ['===', '!==', '==', '!='].includes(this.current().value)) {
      const op = this.consume().value;
      const right = this.parseRelational();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  private parseRelational(): AstNode {
    let left = this.parseAdd();
    while (this.current().type === 'op' && ['<', '>', '<=', '>='].includes(this.current().value)) {
      const op = this.consume().value;
      const right = this.parseAdd();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  private parseAdd(): AstNode {
    let left = this.parseMul();
    while (this.current().type === 'op' && ['+', '-'].includes(this.current().value)) {
      const op = this.consume().value;
      const right = this.parseMul();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  private parseMul(): AstNode {
    let left = this.parseUnary();
    while (this.current().type === 'op' && ['*', '/', '%'].includes(this.current().value)) {
      const op = this.consume().value;
      const right = this.parseUnary();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  private parseUnary(): AstNode {
    if (this.current().type === 'op' && (this.current().value === '!' || this.current().value === '-')) {
      const op = this.consume().value;
      const argument = this.parseUnary();
      return { type: 'unary', op, argument };
    }
    return this.parseMember();
  }

  private parseMember(): AstNode {
    let node = this.parsePrimary();
    while (true) {
      if (this.current().type === 'dot') {
        this.consume();
        const prop = this.expect('ident');
        // Optional chaining: ident?.prop is handled by checking null later; we support ? after ident
        if (this.current().type === 'op' && this.current().value === '??') {
          // handled at higher level if needed
        }
        node = { type: 'member', object: node, property: prop.value, optional: false };
      } else if (this.current().type === 'lbracket') {
        this.consume();
        const prop = this.parseTernary();
        this.expect('rbracket');
        node = { type: 'computed', object: node, property: prop };
      } else if (this.current().type === 'lparen') {
        // method call
        this.consume();
        const args: AstNode[] = [];
        if (this.current().type !== 'rparen') {
          args.push(this.parseTernary());
          while (this.current().type === 'comma') {
            this.consume();
            args.push(this.parseTernary());
          }
        }
        this.expect('rparen');
        if (node.type !== 'member') {
          throw new Error(t('safeEvaluator.solo_se_permiten_llamadas_a'));
        }
        node = { type: 'call', callee: node, args };
      } else {
        break;
      }
    }
    return node;
  }

  private parsePrimary(): AstNode {
    const tok = this.current();
    if (tok.type === 'number') {
      this.consume();
      return { type: 'literal', value: Number(tok.value) };
    }
    if (tok.type === 'string') {
      this.consume();
      return { type: 'literal', value: tok.value };
    }
    if (tok.type === 'boolean') {
      this.consume();
      return { type: 'literal', value: tok.value === 'true' };
    }
    if (tok.type === 'null') {
      this.consume();
      return { type: 'literal', value: null };
    }
    if (tok.type === 'ident') {
      this.consume();
      return { type: 'identifier', name: tok.value };
    }
    if (tok.type === 'lparen') {
      this.consume();
      const expr = this.parseTernary();
      this.expect('rparen');
      return expr;
    }
    throw new Error(t('safeEvaluator.token_inesperado_en_pos', { type: tok.type, value: tok.value, pos: tok.pos }));
  }
}

type AstNode =
  | { type: 'literal'; value: PropertyValue }
  | { type: 'identifier'; name: string }
  | { type: 'member'; object: AstNode; property: string; optional: boolean }
  | { type: 'computed'; object: AstNode; property: AstNode }
  | { type: 'call'; callee: AstNode; args: AstNode[] }
  | { type: 'unary'; op: string; argument: AstNode }
  | { type: 'binary'; op: string; left: AstNode; right: AstNode }
  | { type: 'ternary'; test: AstNode; consequent: AstNode; alternate: AstNode };

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Read a property without ever reaching the prototype chain:
 * only own properties are visible and Function/Object internals are blocked.
 * Math is exposed read-only because its functions are gated separately in `call`.
 */
function safeGet(obj: Record<string, unknown>, key: string): PropertyValue {
  if (BLOCKED_KEYS.has(key)) {
    throw new Error(t('safeEvaluator.acceso_a_no_permitido', { key }));
  }
  if (obj === (Math as unknown) && ALLOWED_MATH.has(key)) {
    return (Math as unknown as Record<string, PropertyValue>)[key];
  }
  if (!Object.prototype.hasOwnProperty.call(obj, key)) return null;
  const value = obj[key];
  if (typeof value === 'function') return null;
  return (value ?? null) as PropertyValue;
}

function evaluate(node: AstNode, feature: GeoFeature, index: number): PropertyValue {
  switch (node.type) {
    case 'literal':
      return node.value;
    case 'identifier': {
      if (node.name === 'feature') return feature as unknown as PropertyValue;
      if (node.name === 'index') return index;
      if (node.name === 'Math') return Math as unknown as PropertyValue;
      // Shorthand: `properties.x` / `p.x` are equivalent to `feature.properties.x`
      if (node.name === 'properties' || node.name === 'p') {
        return (feature.properties ?? {}) as unknown as PropertyValue;
      }
      throw new Error(t('safeEvaluator.identificador_no_permitido_usa_featu', { name: node.name }));
    }
    case 'member': {
      const obj = evaluate(node.object, feature, index);
      if (obj === null || obj === undefined) return null;
      if (typeof obj !== 'object') {
        // string method access
        if (typeof obj === 'string' && ALLOWED_STRING_METHODS.has(node.property)) {
          return (obj as unknown as Record<string, (...a: unknown[]) => unknown>)[node.property].bind(obj) as unknown as PropertyValue;
        }
        throw new Error(t('safeEvaluator.no_se_puede_acceder_a', { property: node.property }));
      }
      return safeGet(obj as Record<string, unknown>, node.property);
    }
    case 'computed': {
      const obj = evaluate(node.object, feature, index);
      const prop = evaluate(node.property, feature, index);
      if (obj === null || obj === undefined) return null;
      if (typeof obj !== 'object') throw new Error(t('safeEvaluator.acceso_indexado_invalido'));
      return safeGet(obj as Record<string, unknown>, String(prop));
    }
    case 'call': {
      if (node.callee.type !== 'member') throw new Error(t('safeEvaluator.llamada_no_permitida'));
      const obj = evaluate(node.callee.object, feature, index) as unknown;
      const methodName = node.callee.property;
      const args = node.args.map((a) => evaluate(a, feature, index));

      // Math object (returned via identifier "Math")
      if (obj === Math || (typeof obj === 'object' && obj !== null && 'abs' in (obj as object) && 'ceil' in (obj as object))) {
        if (!ALLOWED_MATH.has(methodName)) throw new Error(t('safeEvaluator.funcion_math_no_permitida', { methodName }));
        return (Math as unknown as Record<string, (...a: unknown[]) => unknown>)[methodName](...args) as PropertyValue;
      }
      if (typeof obj === 'string') {
        if (!ALLOWED_STRING_METHODS.has(methodName)) {
          throw new Error(t('safeEvaluator.metodo_de_cadena_no_permitido', { methodName }));
        }
        const fn = (obj as unknown as Record<string, unknown>)[methodName];
        if (typeof fn !== 'function') throw new Error(t('safeEvaluator.metodo_no_disponible', { methodName }));
        return (fn as (...a: unknown[]) => unknown).apply(obj, args) as PropertyValue;
      }
      // Optional: geometry helpers
      if (obj && typeof obj === 'object' && methodName === 'type' && 'type' in (obj as object)) {
        return (obj as { type: unknown }).type as PropertyValue;
      }
      throw new Error(t('safeEvaluator.llamada_no_permitida_2', { methodName }));
    }
    case 'unary': {
      const arg = evaluate(node.argument, feature, index);
      if (node.op === '!') return !arg;
      if (node.op === '-') return -Number(arg);
      throw new Error(t('safeEvaluator.operador_unario_no_soportado', { op: node.op }));
    }
    case 'binary': {
      // Short-circuit
      if (node.op === '&&') {
        const left = evaluate(node.left, feature, index);
        if (!left) return left;
        return evaluate(node.right, feature, index);
      }
      if (node.op === '||') {
        const left = evaluate(node.left, feature, index);
        if (left) return left;
        return evaluate(node.right, feature, index);
      }
      const left = evaluate(node.left, feature, index);
      const right = evaluate(node.right, feature, index);
      switch (node.op) {
        case '===':
          return left === right;
        case '!==':
          return left !== right;
        case '==':
          return left == right;
        case '!=':
          return left != right;
        case '<':
          return Number(left) < Number(right);
        case '>':
          return Number(left) > Number(right);
        case '<=':
          return Number(left) <= Number(right);
        case '>=':
          return Number(left) >= Number(right);
        case '+':
          if (typeof left === 'string' || typeof right === 'string') return String(left) + String(right);
          return Number(left) + Number(right);
        case '-':
          return Number(left) - Number(right);
        case '*':
          return Number(left) * Number(right);
        case '/':
          return Number(left) / Number(right);
        case '%':
          return Number(left) % Number(right);
        default:
          throw new Error(t('safeEvaluator.operador_no_soportado', { op: node.op }));
      }
    }
    case 'ternary': {
      const test = evaluate(node.test, feature, index);
      return test ? evaluate(node.consequent, feature, index) : evaluate(node.alternate, feature, index);
    }
    default:
      throw new Error('Nodo AST desconocido');
  }
}

const MAX_EXPRESSION_LENGTH = 500;
const MAX_EVAL_TIME_MS = 50;

export function compileExpression(expression: string): (feature: GeoFeature, index: number) => PropertyValue {
  const trimmed = expression.trim();
  if (!trimmed) {
    return () => true;
  }
  if (trimmed.length > MAX_EXPRESSION_LENGTH) {
    throw new Error(t('safeEvaluator.expresion_demasiado_larga_max_caract', { MAX_EXPRESSION_LENGTH }));
  }

  const tokens = tokenize(trimmed);
  const parser = new Parser(tokens);
  const ast = parser.parse();

  return (feature: GeoFeature, index: number) => {
    const start = performance.now();
    const result = evaluate(ast, feature, index);
    if (performance.now() - start > MAX_EVAL_TIME_MS) {
      throw new Error(t('safeEvaluator.expresion_excedio_el_tiempo_maximo'));
    }
    return result;
  };
}

export function safeEvaluateFilter(features: GeoFeature[], expression: string): { matchingIds: string[]; error?: string } {
  try {
    if (!expression.trim()) {
      return { matchingIds: [], error: t('safeEvaluator.escribe_una_expresion_de_filtro') };
    }
    const fn = compileExpression(expression);
    const matchingIds: string[] = [];
    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      const key =
        f.id !== undefined && f.id !== null
          ? String(f.id)
          : f.properties?.id !== undefined && f.properties?.id !== null
            ? String(f.properties.id)
            : `idx-${i}`;
      if (fn(f, i)) {
        matchingIds.push(key);
      }
    }
    return { matchingIds };
  } catch (err) {
    return {
      matchingIds: [],
      error: err instanceof Error ? err.message : t('safeEvaluator.error_de_sintaxis_en_la'),
    };
  }
}

export function safeEvaluateFieldExpression(expression: string): (feature: GeoFeature, index: number) => PropertyValue {
  return compileExpression(expression);
}
