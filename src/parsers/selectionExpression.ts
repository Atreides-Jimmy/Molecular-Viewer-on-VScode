// VMD `mol selection` expressions, resolved against the atoms a structure
// carries.
//
// The reference renderer's selection language is a small boolean grammar over
// atom properties, and a protein script uses almost nothing else:
//
//     protein and name CA and resid 42 to 50 and not resname HOH
//     same residue as within 4.0 of (name CA and chain A)
//     x > 0 and z < 12.5
//
// The first version of this resolver understood `index` (with `to`), `element`,
// `all` and `none`, and *simplified* anything else: `and`/`or` kept their first
// clause and every residue keyword was widened to the whole molecule, with a
// warning. That was honest but nearly useless — a script's `and name CA` drew
// the whole protein and said so in a panel nobody had open.
//
// This module is a recursive-descent parser over the real grammar. It resolves
// each keyword it implements against the atom fields the parsers now carry
// (`atomName`, `resName`, `resSeq`, `chain`, `segName`), evaluates geometric
// clauses (`x > 0`, `within 4 of …`), and — the rule the project follows
// everywhere — reports rather than silently substitutes whatever it cannot
// resolve. An expression with an unimplemented keyword is *widened to the whole
// molecule* with a warning naming the keyword, exactly as before; what changed
// is that a compound expression is now evaluated as a whole instead of keeping
// its first clause.
//
// Grammar, lowest precedence first:
//
//     expr    := orExpr
//     orExpr  := andExpr ( 'or' andExpr )*
//     andExpr := notExpr ( 'and' notExpr )*
//     notExpr := 'not' notExpr | primary
//     primary := '(' expr ')' | geometric | keyword
//     geometric := axis cmp number | 'within' num 'of' atomExpr
//                | 'same' ( 'residue' | 'resid' | 'chain' | 'segment' ) 'as' atomExpr
//
// The geometric clauses take an `atomExpr` on their right, which is a primary
// (usually a parenthesised expression) evaluated to a set first.

/** The atom fields a selection can read. Only `element` is always present. */
export interface SelectionAtom {
    element: string;
    index?: number;
    atomName?: string;
    resName?: string;
    resSeq?: number;
    chain?: string;
    segName?: string;
    x?: number;
    y?: number;
    z?: number;
    beta?: number;
    occupancy?: number;
}

export interface SelectionResult {
    /** Atom indices, or null for "the whole molecule". */
    indices: number[] | null;
    /** Set when the expression could not be resolved and was widened to "all". */
    warning: string | null;
}

// ============================================================== tokenizer ===

/** One lexical token of a selection expression. */
interface Token {
    /** Lower-cased keyword, or the literal text for a value. */
    text: string;
    /** The token as written, for a warning that quotes the expression. */
    raw: string;
    kind: 'word' | 'number' | 'op' | 'lparen' | 'rparen';
}

/**
 * Split a selection into tokens.
 *
 * VMD's lexer is Tcl's: the expression arrives as one braced word, so the
 * tokenizer here only has to separate words, numbers, comparison operators and
 * the two parentheses. A comma is a separator in a value list (`index 0,1,2`),
 * so it becomes whitespace; `and`/`or`/`not` are ordinary words here and are
 * recognised by the parser, which keeps the tokenizer free of grammar.
 */
function tokenizeSelection(text: string): Token[] {
    const out: Token[] = [];
    let i = 0;
    while (i < text.length) {
        const ch = text[i];
        if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === ',') { i++; continue; }
        if (ch === '(') { out.push({ text: '(', raw: '(', kind: 'lparen' }); i++; continue; }
        if (ch === ')') { out.push({ text: ')', raw: ')', kind: 'rparen' }); i++; continue; }
        // A comparison operator: `>`, `>=`, `<`, `<=`, `=`, `==`, `!=`. The
        // two-character forms are read first so `>=` is never `>` then `=`.
        const two = text.substr(i, 2);
        if (two === '>=' || two === '<=' || two === '==' || two === '!=') {
            out.push({ text: two, raw: two, kind: 'op' });
            i += 2;
            continue;
        }
        if (ch === '>' || ch === '<' || ch === '=') {
            out.push({ text: ch, raw: ch, kind: 'op' });
            i++;
            continue;
        }
        let j = i;
        let buf = '';
        while (j < text.length) {
            const c = text[j];
            if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === ',' ||
                c === '(' || c === ')' || c === '>' || c === '<' || c === '=') break;
            buf += c;
            j++;
        }
        if (buf === '') { i++; continue; }
        const isNumber = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(buf);
        out.push({ text: buf.toLowerCase(), raw: buf, kind: isNumber ? 'number' : 'word' });
        i = j;
    }
    return out;
}

// ============================================================== the parser ===

/** Raised when an expression names something this resolver cannot evaluate. */
class UnsupportedSelection extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'UnsupportedSelection';
    }
}

/** A resolved atom set: a boolean per atom, so `and`/`or`/`not` are cheap. */
type AtomSet = boolean[];

/**
 * The keywords whose value list is a set of names (`name CA CB`), mapped to the
 * atom field they read. `type` is a separate case: VMD's atom *type* is the
 * force-field type, which no format this viewer reads keeps apart from the atom
 * name, so it reads the same field and the difference is reported once.
 */
const NAME_KEYWORDS: { [keyword: string]: keyof SelectionAtom } = {
    name: 'atomName',
    resname: 'resName',
    chain: 'chain',
    segname: 'segName'
};

/** `resid` / `residue` compare the numeric residue sequence number. */
const RESID_KEYWORDS: { [keyword: string]: boolean } = {
    resid: true,
    residue: true
};

/** The coordinate axes a geometric clause can compare. */
const AXES: { [keyword: string]: 'x' | 'y' | 'z' } = { x: 'x', y: 'y', z: 'z' };

/** Keywords the reference renderer has and this resolver does not implement. */
const UNIMPLEMENTED_KEYWORDS: { [keyword: string]: string } = {
    protein: 'protein',
    backbone: 'backbone',
    sidechain: 'sidechain',
    alpha: 'alpha (a helix assignment)',
    helix: 'helix',
    sheet: 'sheet',
    turn: 'turn',
    coil: 'coil',
    nucleic: 'nucleic',
    water: 'water',
    ion: 'ion',
    molecule: 'molecule (a bond-connected component)',
    fragment: 'fragment',
    mass: 'mass',
    charge: 'charge',
    radius: 'radius',
    beta: 'beta',
    occupancy: 'occupancy',
    user: 'user',
    atomtype: 'type (the force-field atom type)',
    resindex: 'resindex',
    pdb: 'pdb',
    ppbc: 'pbctools',
    spline: 'spline'
};

/**
 * A recursive-descent evaluator for one selection expression.
 *
 * The parser holds the atom list and a memo of the sets it has produced, so a
 * parenthesised group shared by two clauses (`(name CA) and … or (name CA) and
 * …`) is evaluated once. Every failure is an `UnsupportedSelection`, which the
 * entry point turns into the project's usual "widen to all and say so".
 */
class SelectionParser {
    private readonly tokens: Token[];
    private pos = 0;
    private readonly atoms: SelectionAtom[];
    private readonly n: number;
    /** What this expression needs that the structure does not carry. */
    readonly missing = new Set<string>();

    constructor(expression: string, atoms: SelectionAtom[]) {
        this.tokens = tokenizeSelection(expression);
        this.atoms = atoms;
        this.n = atoms.length;
    }

    /** The whole expression: a top-level `or`. */
    parse(): AtomSet {
        const set = this.parseOr();
        if (this.pos < this.tokens.length) {
            const stray = this.tokens[this.pos];
            throw new UnsupportedSelection('unexpected "' + stray.raw + '"');
        }
        return set;
    }

    // --- precedence climbing ------------------------------------------------

    private peek(): Token | null {
        return this.pos < this.tokens.length ? this.tokens[this.pos] : null;
    }

    private isWord(word: string): boolean {
        const t = this.peek();
        return !!t && t.kind === 'word' && t.text === word;
    }

    private parseOr(): AtomSet {
        let left = this.parseAnd();
        while (this.isWord('or')) {
            this.pos++;
            const right = this.parseAnd();
            const out: AtomSet = new Array(this.n);
            for (let i = 0; i < this.n; i++) out[i] = left[i] || right[i];
            left = out;
        }
        return left;
    }

    private parseAnd(): AtomSet {
        let left = this.parseNot();
        while (this.isWord('and')) {
            this.pos++;
            const right = this.parseNot();
            const out: AtomSet = new Array(this.n);
            for (let i = 0; i < this.n; i++) out[i] = left[i] && right[i];
            left = out;
        }
        return left;
    }

    private parseNot(): AtomSet {
        if (this.isWord('not')) {
            this.pos++;
            const inner = this.parseNot();
            const out: AtomSet = new Array(this.n);
            for (let i = 0; i < this.n; i++) out[i] = !inner[i];
            return out;
        }
        return this.parsePrimary();
    }

    private parsePrimary(): AtomSet {
        const t = this.peek();
        if (!t) throw new UnsupportedSelection('the expression ends early');
        if (t.kind === 'lparen') {
            this.pos++;
            const inner = this.parseOr();
            const close = this.peek();
            if (!close || close.kind !== 'rparen') throw new UnsupportedSelection('a "(" is never closed');
            this.pos++;
            return inner;
        }
        if (t.kind !== 'word') throw new UnsupportedSelection('unexpected "' + t.raw + '"');
        // A geometric clause is recognised by its shape, not by a keyword table:
        // an axis letter or a number followed by a comparison is geometry.
        const geometric = this.tryGeometric();
        if (geometric) return geometric;
        return this.parseKeyword();
    }

    // --- geometry -----------------------------------------------------------

    /**
     * `x > 0`, `z < 12.5`, `y = 0`. The reference renderer accepts `=` as
     * "equal to" and `==` as well; a missing comparison (`x 0`) is not a
     * geometric clause and falls through to the keyword reader, which reports
     * it.
     */
    private tryGeometric(): AtomSet | null {
        const first = this.peek();
        if (!first || first.kind !== 'word') return null;
        // `within 4 of …` and `same residue as …` are geometric too, and both
        // start with a word.
        if (first.text === 'within') return this.parseWithin();
        if (first.text === 'same') return this.parseSameAs();
        const axis = AXES[first.text];
        if (!axis) return null;
        const op = this.pos + 1 < this.tokens.length ? this.tokens[this.pos + 1] : null;
        if (!op || op.kind !== 'op') return null;
        const value = this.pos + 2 < this.tokens.length ? this.tokens[this.pos + 2] : null;
        if (!value || value.kind !== 'number') {
            throw new UnsupportedSelection('"' + first.raw + '" is compared with no number');
        }
        this.pos += 3;
        const want = parseFloat(value.raw);
        const cmp = op.text;
        const out: AtomSet = new Array(this.n);
        for (let i = 0; i < this.n; i++) {
            const v = this.atoms[i][axis];
            // An atom whose coordinate the file does not state (never happens
            // for a parsed structure, but the type allows it) is not a match
            // rather than a zero: a missing coordinate is not a coordinate.
            if (typeof v !== 'number' || !isFinite(v)) { out[i] = false; continue; }
            out[i] = compareNumbers(v, cmp, want);
        }
        return out;
    }

    /**
     * `within <r> of <atomExpr>`: every atom whose distance to any atom of the
     * right-hand set is at most `r`. `within <r> of <number>` (a residue
     * number) is not supported and is reported, because resolving it needs a
     * residue's atoms, which is `same residue as` territory.
     */
    private parseWithin(): AtomSet {
        this.pos++;                                    // `within`
        const distTok = this.peek();
        if (!distTok || distTok.kind !== 'number') {
            throw new UnsupportedSelection('"within" is stated with no distance');
        }
        this.pos++;
        if (!this.isWord('of')) {
            throw new UnsupportedSelection('"within" is stated without "of"');
        }
        this.pos++;
        const radius = parseFloat(distTok.raw);
        const seed = this.parsePrimary();
        const seeds: number[] = [];
        for (let i = 0; i < this.n; i++) if (seed[i]) seeds.push(i);
        const out: AtomSet = new Array(this.n).fill(false);
        if (seeds.length === 0) return out;
        const r2 = radius * radius;
        for (let i = 0; i < this.n; i++) {
            const a = this.atoms[i];
            if (typeof a.x !== 'number' || typeof a.y !== 'number' || typeof a.z !== 'number') continue;
            for (let s = 0; s < seeds.length; s++) {
                const b = this.atoms[seeds[s]];
                if (typeof b.x !== 'number' || typeof b.y !== 'number' || typeof b.z !== 'number') continue;
                const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
                if (dx * dx + dy * dy + dz * dz <= r2) { out[i] = true; break; }
            }
        }
        return out;
    }

    /**
     * `same residue as <atomExpr>`, `same chain as …`, `same segment as …`,
     * `same resid as …`. The set is every atom sharing the *right-hand set's*
     * value of the key: an atom whose key the file does not state never
     * matches, and a right-hand set with no atom resolves to nothing (rather
     * than to the whole molecule, which would draw the opposite of what the
     * script asked).
     */
    private parseSameAs(): AtomSet {
        this.pos++;                                    // `same`
        const what = this.peek();
        if (!what || what.kind !== 'word') {
            throw new UnsupportedSelection('"same" is stated with no property');
        }
        this.pos++;
        let key: 'residue' | 'chain' | 'segment';
        if (what.text === 'residue' || what.text === 'resid' || what.text === 'residueid') key = 'residue';
        else if (what.text === 'chain') key = 'chain';
        else if (what.text === 'segment' || what.text === 'segname' || what.text === 'segid') key = 'segment';
        else throw new UnsupportedSelection('"same ' + what.raw + ' as" is not a property this viewer reads');
        if (!this.isWord('as')) {
            throw new UnsupportedSelection('"same ' + what.raw + '" is stated without "as"');
        }
        this.pos++;
        const seed = this.parsePrimary();
        const out: AtomSet = new Array(this.n).fill(false);
        if (key === 'residue') {
            // A residue is the (chain, resSeq) pair: two chains both numbered 42
            // are two residues, which is exactly what the format means.
            const wanted = new Set<string>();
            for (let i = 0; i < this.n; i++) {
                if (!seed[i]) continue;
                const k = residueKey(this.atoms[i]);
                if (k !== null) wanted.add(k);
            }
            if (wanted.size === 0) return out;
            for (let i = 0; i < this.n; i++) {
                const k = residueKey(this.atoms[i]);
                out[i] = k !== null && wanted.has(k);
            }
            return out;
        }
        const field: keyof SelectionAtom = key === 'chain' ? 'chain' : 'segName';
        const values = new Set<string>();
        for (let i = 0; i < this.n; i++) {
            if (!seed[i]) continue;
            const v = this.atoms[i][field];
            if (typeof v === 'string' && v !== '') values.add(v);
        }
        if (values.size === 0) return out;
        for (let i = 0; i < this.n; i++) {
            const v = this.atoms[i][field];
            out[i] = typeof v === 'string' && v !== '' && values.has(v);
        }
        return out;
    }

    // --- keywords -----------------------------------------------------------

    private parseKeyword(): AtomSet {
        const kw = this.tokens[this.pos];
        this.pos++;
        const keyword = kw.text;

        if (keyword === 'all' || keyword === 'everything') return new Array(this.n).fill(true);
        if (keyword === 'none' || keyword === 'nothing') return new Array(this.n).fill(false);

        if (keyword === 'index') return this.parseIndexValues();
        if (keyword === 'element') return this.parseNameValues('element', kw.raw);
        if (keyword === 'type') {
            // VMD's `type` is the force-field atom type. A PDB's atom name is
            // the closest field this viewer keeps, and it is the same string in
            // most hand-written scripts; the substitution is reported once so
            // a script that really means a force-field type is not silently
            // given something else.
            this.missing.add('type (read as the atom name)');
            return this.parseNameValues('atomName', kw.raw);
        }
        const nameField = NAME_KEYWORDS[keyword];
        if (nameField) return this.parseNameValues(nameField, kw.raw);
        if (RESID_KEYWORDS[keyword]) return this.parseNumberValues('resSeq');

        if (keyword === 'serial') {
            // VMD's `serial` is the file's own atom number, which this viewer
            // does not keep separately: the atom index is the position in the
            // file, and it is what a serial selection means for every format
            // whose serials are 1-based and contiguous.
            this.missing.add('serial (read as the atom index)');
            return this.parseIndexValues();
        }

        if (UNIMPLEMENTED_KEYWORDS[keyword]) {
            throw new UnsupportedSelection('"' + kw.raw + '" is not implemented');
        }
        throw new UnsupportedSelection('"' + kw.raw + '" is not a selection keyword this viewer reads');
    }

    /**
     * `index 0 1 2`, `index 0 to 10`, `index 1-3`. VMD numbers atoms from 0,
     * and a range may be written either with `to` or with a hyphen; both are
     * read. The hyphen form is one token (`1-3`), so it is recognised before
     * the "a number starts a range" case.
     */
    private parseIndexValues(): AtomSet {
        const out: AtomSet = new Array(this.n).fill(false);
        let seen = 0;
        while (this.pos < this.tokens.length) {
            const t = this.tokens[this.pos];
            // `1-3` arrives as a single word, because the tokenizer keeps a
            // hyphen inside a word (an atom name can carry one).
            if (t.kind === 'word' && /^\d+-\d+$/.test(t.raw)) {
                const parts = t.raw.split('-');
                this.pos++;
                seen++;
                addRange(out, toInteger(parts[0]), toInteger(parts[1]), this.n);
                continue;
            }
            if (t.kind !== 'number') break;
            const start = toInteger(t.raw);
            this.pos++;
            seen++;
            // `to <n>` and a hyphenated range both name an inclusive range.
            let end = start;
            const next = this.peek();
            if (next && next.kind === 'word' && next.text === 'to') {
                const after = this.pos + 1 < this.tokens.length ? this.tokens[this.pos + 1] : null;
                if (!after || after.kind !== 'number') {
                    throw new UnsupportedSelection('"' + t.raw + ' to" is stated with no end');
                }
                end = toInteger(after.raw);
                this.pos += 2;
            } else if (next && next.kind === 'number' && /^-\d+$/.test(next.raw)) {
                // `1 -3` is a range only when the two are written together; a
                // bare `-3` on its own is an atom number, which is not one this
                // viewer has, and clamping turns it into nothing.
                end = toInteger(next.raw);
                this.pos++;
            }
            addRange(out, start, end, this.n);
        }
        if (seen === 0) throw new UnsupportedSelection('"' + 'index' + '" is stated with no number');
        return out;
    }

    /**
     * A keyword followed by a list of values: `name CA CB`, `resname ALA`,
     * `element C N O`. A value the field is case-insensitive about (an element
     * symbol) is compared upper-cased; a name is compared exactly, because
     * `CA` and `Ca` are different atoms.
     */
    private parseNameValues(field: keyof SelectionAtom, keyword: string): AtomSet {
        const values: string[] = [];
        while (this.pos < this.tokens.length) {
            const t = this.tokens[this.pos];
            if (t.kind === 'lparen' || t.kind === 'rparen' || t.kind === 'op') break;
            if (t.kind === 'word' && (t.text === 'and' || t.text === 'or' || t.text === 'not')) break;
            if (t.kind === 'word' && /^(to|within|same|of|as)$/.test(t.text)) break;
            values.push(t.raw);
            this.pos++;
        }
        if (values.length === 0) throw new UnsupportedSelection('"' + keyword + '" is stated with no value');
        const out: AtomSet = new Array(this.n).fill(false);
        // `element` is the one field whose values are case-insensitive; the
        // others name atoms and residues, where `CA` is a carbon-alpha.
        const fold = field === 'element';
        const wanted = new Set<string>();
        for (const v of values) wanted.add(fold ? v.toUpperCase() : v);
        for (let i = 0; i < this.n; i++) {
            const v = this.atoms[i][field];
            if (typeof v !== 'string' || v === '') continue;
            out[i] = wanted.has(fold ? v.toUpperCase() : v);
        }
        return out;
    }

    /**
     * A numeric keyword's value list: `resid 1 5 10`, `resid 1 to 5`. The
     * comparison is exact, which is what the reference renderer does.
     */
    private parseNumberValues(field: 'resSeq'): AtomSet {
        const wanted = new Set<number>();
        let seen = 0;
        while (this.pos < this.tokens.length) {
            const t = this.tokens[this.pos];
            if (t.kind === 'word' && /^\d+-\d+$/.test(t.raw)) {
                const parts = t.raw.split('-');
                this.pos++;
                seen++;
                const a = toInteger(parts[0]), b = toInteger(parts[1]);
                if (isFinite(a) && isFinite(b)) {
                    if (Math.abs(b - a) > 100000) {
                        throw new UnsupportedSelection('a residue range of ' + (Math.abs(b - a) + 1) + ' numbers is too large');
                    }
                    for (let k = Math.min(a, b); k <= Math.max(a, b); k++) wanted.add(k);
                }
                continue;
            }
            if (t.kind !== 'number') break;
            const start = toInteger(t.raw);
            this.pos++;
            seen++;
            let end = start;
            const next = this.peek();
            if (next && next.kind === 'word' && next.text === 'to') {
                const after = this.pos + 1 < this.tokens.length ? this.tokens[this.pos + 1] : null;
                if (!after || after.kind !== 'number') {
                    throw new UnsupportedSelection('"' + t.raw + ' to" is stated with no end');
                }
                end = toInteger(after.raw);
                this.pos += 2;
            }
            if (!isFinite(start) || !isFinite(end)) continue;
            const lo = Math.min(start, end), hi = Math.max(start, end);
            // A residue range is bounded by real residue numbers, so a runaway
            // `1 to 1e9` is refused rather than expanded.
            if (hi - lo > 100000) {
                throw new UnsupportedSelection('a residue range of ' + (hi - lo + 1) + ' numbers is too large');
            }
            for (let k = lo; k <= hi; k++) wanted.add(k);
        }
        if (seen === 0) throw new UnsupportedSelection('the residue keyword is stated with no number');
        const out: AtomSet = new Array(this.n).fill(false);
        for (let i = 0; i < this.n; i++) {
            const v = this.atoms[i][field];
            out[i] = typeof v === 'number' && wanted.has(v);
        }
        return out;
    }
}

/** The (chain, resSeq) key that identifies one residue, or null when unstated. */
function residueKey(a: SelectionAtom): string | null {
    if (typeof a.resSeq !== 'number') return null;
    return (a.chain || '') + '|' + a.resSeq;
}

/**
 * An integer out of a token that may be written in scientific notation.
 *
 * `parseInt('1e9', 10)` is 1, not a billion: a typo like `index 0 to 1e9` would
 * have selected atoms 0 and 1 instead of widening to the structure's end. A
 * value that is not an integer at all (`1.5`) is read as its floor, because an
 * atom number is an integer and the reference renderer truncates there too.
 */
function toInteger(raw: string): number {
    const v = Number(raw);
    if (!isFinite(v)) return NaN;
    return Math.trunc(v);
}

/**
 * Mark every atom of an inclusive range.
 *
 * The range is clamped to the structure before it is expanded, so a typo like
 * `index 0 to 1e9` cannot build a billion-entry list — and a range that runs
 * entirely outside the structure marks nothing rather than the whole molecule.
 */
function addRange(out: AtomSet, start: number, end: number, atomCount: number): void {
    if (!isFinite(start) || !isFinite(end)) return;
    const lo = Math.max(0, Math.min(start, end));
    const hi = Math.min(atomCount - 1, Math.max(start, end));
    for (let k = lo; k <= hi; k++) out[k] = true;
}

/** Compare two numbers with one of the selection's operators. */
function compareNumbers(v: number, op: string, want: number): boolean {
    switch (op) {
        case '>': return v > want;
        case '>=': return v >= want;
        case '<': return v < want;
        case '<=': return v <= want;
        case '=': case '==': return v === want;
        case '!=': return v !== want;
        default: return false;
    }
}

/** The indices of a boolean set, in ascending order. */
function indicesOf(set: AtomSet): number[] {
    const out: number[] = [];
    for (let i = 0; i < set.length; i++) if (set[i]) out.push(i);
    return out;
}

/**
 * Resolve a `mol selection` expression to atom indices.
 *
 * `indices === null` means "the whole molecule", which is what a rep whose
 * expression could not be resolved is drawn with. `warning` names the reason —
 * an unimplemented keyword, a syntax the grammar does not accept, a metadata
 * field the structure does not carry — so the panel can say what the picture
 * substitutes instead of presenting a widened rep as the script's own.
 */
export function resolveSelection(selection: string, atoms: SelectionAtom[]): SelectionResult {
    const raw = (selection || '').trim();
    if (raw === '' || /^all$/i.test(raw)) return { indices: null, warning: null };

    const parser = new SelectionParser(raw, atoms);
    let set: AtomSet;
    try {
        set = parser.parse();
    } catch (e) {
        const reason = e instanceof UnsupportedSelection ? e.message : 'it could not be parsed';
        return {
            indices: null,
            warning: 'selection "' + raw + '" ' + reason + ' — drawn as the whole molecule'
        };
    }
    // A keyword that was *substituted* rather than dropped (type read as the
    // atom name) still produced a set, and the substitution is reported on the
    // result so the panel can name it.
    let warning: string | null = null;
    if (parser.missing.size > 0) {
        warning = 'selection "' + raw + '" uses ' + Array.from(parser.missing).join(', ') +
            ' — the viewer read the fields it keeps';
    }
    const indices = indicesOf(set);
    // "All" is reported as null (the whole molecule) only when the set really
    // is every atom: a `not none` is the same drawing and the same payload.
    if (atoms.length > 0 && indices.length === atoms.length) {
        return { indices: null, warning: warning };
    }
    return { indices: indices, warning: warning };
}

/**
 * The grammar as one self-contained expression, for the webview to evaluate.
 *
 * The command port (`vmdCommand.ts`) resolves a selection in the *host*, against
 * the atoms the document parsed, and that answer is what the page applies — so
 * the two never disagree about what `select protein` means. This serialisation
 * exists for the one thing the host cannot do: a selection re-resolved against
 * the atoms *on screen*, after an edit added or deleted atoms, or in a view whose
 * molecule was switched. It is built the same way `BOND_PERCEPTION_SOURCE` is —
 * every function emitted as its own source text inside one scope, with the
 * tables it references declared alongside it — so both sides run one grammar and
 * a keyword added to this file reaches the page with no second edit.
 *
 * The functions are listed explicitly rather than discovered, because the set is
 * what the emitted scope declares: a function that is missing here would be a
 * free variable in the page, where it would surface only when someone typed the
 * keyword that reaches it. The build below checks that every identifier a body
 * references is one the scope defines, so a body that gains a dependency on a
 * function not listed here fails at module load instead of in the page.
 */
export const SELECTION_SOURCE: string = (function buildSource(): string {
    // The tables the emitted functions read. They are plain object literals, so
    // they travel as JSON.
    const tables: { [name: string]: unknown } = {
        NAME_KEYWORDS: {
            name: 'atomName',
            resname: 'resName',
            chain: 'chain',
            segname: 'segName'
        },
        RESID_KEYWORDS: { resid: true, residue: true },
        AXES: { x: 'x', y: 'y', z: 'z' },
        UNIMPLEMENTED_KEYWORDS: {
            protein: 'protein',
            backbone: 'backbone',
            sidechain: 'sidechain',
            alpha: 'alpha (a helix assignment)',
            helix: 'helix',
            sheet: 'sheet',
            turn: 'turn',
            coil: 'coil',
            nucleic: 'nucleic',
            water: 'water',
            ion: 'ion',
            molecule: 'molecule (a bond-connected component)',
            fragment: 'fragment',
            mass: 'mass',
            charge: 'charge',
            radius: 'radius',
            beta: 'beta',
            occupancy: 'occupancy',
            user: 'user',
            atomtype: 'type (the force-field atom type)',
            resindex: 'resindex',
            pdb: 'pdb',
            ppbc: 'pbctools',
            spline: 'spline'
        }
    };
    // The classes and functions of this module, in dependency order. A class is
    // emitted with its methods intact, which is why it is one entry rather than
    // one per method.
    const pieces: { name: string; text: string }[] = [
        { name: 'UnsupportedSelection', text: UnsupportedSelection.toString() },
        { name: 'tokenizeSelection', text: tokenizeSelection.toString() },
        { name: 'SelectionParser', text: SelectionParser.toString() },
        { name: 'residueKey', text: residueKey.toString() },
        { name: 'toInteger', text: toInteger.toString() },
        { name: 'addRange', text: addRange.toString() },
        { name: 'compareNumbers', text: compareNumbers.toString() },
        { name: 'indicesOf', text: indicesOf.toString() },
        { name: 'resolveSelection', text: resolveSelection.toString() }
    ];
    const parts: string[] = [];
    parts.push('(function(){');
    for (const name of Object.keys(tables)) {
        parts.push('var ' + name + '=' + JSON.stringify(tables[name]) + ';');
    }
    const declared: { [name: string]: boolean } = {};
    for (const name of Object.keys(tables)) declared[name] = true;
    for (const piece of pieces) declared[piece.name] = true;
    // The checks below look for identifiers, and a comment that names one
    // (`VMD's \`type\` is the force-field atom type`) is not a reference. The
    // comments are stripped from a *copy* used only for the check; the text that
    // is emitted is the original, comments included.
    const stripComments = function (text: string): string {
        return text
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    };
    for (const piece of pieces) {
        const code = stripComments(piece.text);
        // Every identifier a body references has to be in the emitted scope. The
        // check is deliberately narrow — the names this module's own pieces are
        // called — so a helper added without an entry here is caught rather than
        // becoming a free variable in the page.
        const referenced = code.match(/\b(?:SelectionParser|UnsupportedSelection|tokenizeSelection|residueKey|toInteger|addRange|compareNumbers|indicesOf|resolveSelection)\b/g) || [];
        for (const name of referenced) {
            if (!declared[name]) {
                throw new Error('selection source refers to a name the page does not define: ' + name);
            }
        }
        // The tables are referenced bare (`NAME_KEYWORDS`, not
        // `exports.NAME_KEYWORDS`); a table used but not emitted would be the
        // one mistake this check exists for.
        const caps = code.match(/\b[A-Z][A-Z0-9_]{2,}\b/g) || [];
        for (const name of caps) {
            if (!declared[name]) {
                throw new Error('selection source refers to a table the page does not define: ' + name);
            }
        }
        parts.push(piece.text);
    }
    parts.push('return {resolveSelection:resolveSelection};');
    parts.push('})()');
    const source = parts.join('\n');
    // The page puts this text inside a <script> element, and the HTML parser
    // ends that element at the first `</script`, even inside a string or comment.
    if (/<\/script/i.test(source)) {
        throw new Error('selection source contains a </script> sequence');
    }
    return source;
})();
