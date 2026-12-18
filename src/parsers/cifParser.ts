import { Atom, AsymAtom, Bond, CrystalData, CrystalSymmetryAlternative, CrystalSymmetryCheck, MolecularData } from '../types';
import {
    applySymOp,
    cartToFrac,
    cellToLatticeVectors,
    createNearIndex,
    DEDUPE_TOL,
    EXACT_MERGE,
    fracToCart,
    parseSymOp,
    SymOp,
    wrapFrac
} from '../tools/crystalGeometry';
import { lookupSpaceGroupOps, lookupSpaceGroupSettings, SpaceGroupOps } from '../tools/spaceGroupTable';
import { normalizeElementSymbol } from '../tools/periodicTable';
import { isUsableLattice } from './periodicUtils';
import { AnisoTensor, rotateAnisoTensor, symOpCartesianRotation, uCifAsCart } from '../tools/adp';

/**
 * CIF reader.
 *
 * A CIF can state its symmetry under three different dictionary generations,
 * and the same structure is written under all three in the wild:
 *
 *   _symmetry_equiv_pos_as_xyz         CIF 1.1, still what most files write
 *   _space_group_symop_operation_xyz   CIF 1.2 / the core dictionary
 *   _space_group_symop.operation_xyz   CIF 2, category and object split by a dot
 *
 * The same three-generational split applies to the space-group name, and CIF 2
 * writes `_atom_site.fract_x` for what CIF 1.1 calls `_atom_site_fract_x`. A
 * reader that knows one spelling does not fail on the others — it silently
 * reads the file as P1 and shows one quarter of the cell. So every lookup here
 * goes through a normalised tag (see `normTag`) and a priority list of
 * spellings, and a file whose symmetry cannot be read says so through
 * `MolecularData.warnings` rather than passing for a P1 structure.
 *
 * Two deliberate policy decisions:
 *
 *  - A missing value (`?`, `.`, an absent key) is *missing*, never a value.
 *    `?` is not a space group called "?", and a cell of 1 A is not what a file
 *    with no `_cell_length_a` means. `parseNumber` returns null, and the cell
 *    checks turn that into an empty structure plus a warning.
 *  - `warnings` describes what the parser had to decide. It is not a log: a
 *    perfectly ordinary P1 file with its single `x, y, z` operation gets none.
 */

interface CifLoop {
    keys: string[];
    rows: string[][];
}

/**
 * A place in the file that survives a line break.
 *
 * A CIF loop body is a stream of values, not a table of lines: a record is
 * exactly as many values as the loop has keys, and the file is free to put two
 * records on one line or to wrap one record over several. The reader therefore
 * walks the body with a cursor that can cross lines, and only the item/keyword
 * level below stays line-oriented.
 */
interface CifCursor {
    line: number;
    col: number;
}

/** One token of that stream: a value, a data name, or a structural keyword. */
interface CifToken {
    kind: 'value' | 'tag' | 'keyword';
    text: string;
}

interface CifData {
    items: { [key: string]: string };
    loops: CifLoop[];
}

/**
 * One `data_` block. A CIF may hold several structures (a two-phase powder
 * refinement, two compounds in one supporting-information file), and each block
 * starts a fresh item namespace — merging them would let the second block's
 * `_cell_length_a` overwrite the first and append its sites to the first
 * block's loop, producing a structure that is neither.
 */
interface CifBlock extends CifData {
    name: string;
}

// ===== Values =====

/**
 * CIF's two ways of writing "there is no value here": `?` (unknown) and `.`
 * (not applicable). Both mean the field is absent, and nothing downstream ever
 * sees them — an empty string is missing too, which is what a bare `_key` line
 * tokenises to.
 */
function isMissingValue(token: string | undefined | null): boolean {
    if (token === undefined || token === null) return true;
    const t = token.trim();
    return t === '' || t === '?' || t === '.';
}

/**
 * One CIF numeric field, or null when the field says nothing.
 *
 * The parenthesised part of `10.7307(7)` is the standard uncertainty and never
 * part of the value, so the number ends at the first `(` — cutting there also
 * survives an esd whose closing bracket was lost to a clipped column, where
 * deleting the brackets instead would have glued the digits on (`107.307`).
 *
 * A non-string argument is a missing field, not a programming error: the caller
 * is usually `parseNumber(items[key])` and the key may simply not be there.
 */
function parseNumber(token: unknown): number | null {
    if (typeof token !== 'string' || isMissingValue(token)) return null;
    let s = token.trim();
    const paren = s.indexOf('(');
    if (paren >= 0) s = s.substring(0, paren);
    s = s.trim();
    if (s === '') return null;
    const v = parseFloat(s);
    return Number.isFinite(v) ? v : null;
}

/**
 * An element symbol out of whatever `_atom_site_type_symbol` holds.
 *
 * The column is meant to hold a bare symbol, but files carry the oxidation
 * state with it (`Fe3+`, `O2-`, `Cu(II)`, `N+`). Left alone, that string becomes
 * the element name and every table lookup — radius, colour, valence, mass —
 * misses, so the atom is drawn as an unknown grey ball and never bonds. The
 * symbol is the leading run of letters, which is also what makes a label used
 * as a fallback (`C12`, `O1W`) come out as `C` and `O`.
 */
function normaliseElement(raw: string): string {
    const s = String(raw === undefined || raw === null ? '' : raw).trim();
    if (s === '' || s === '?' || s === '.') return '';
    // 'Cu(II)' -> 'Cu'; the state may also be written '(+2)' or '(2+)'.
    const bare = s.replace(/\([^)]*\)/g, ' ');
    const m = bare.match(/[A-Za-z]{1,2}/);
    if (!m) return '';
    return m[0].charAt(0).toUpperCase() + m[0].slice(1).toLowerCase();
}

/**
 * The element a site *label* names, for a row whose `_atom_site_type_symbol`
 * says nothing.
 *
 * CIF's own rule is the leading letters of the label, and that is right for
 * `C12` and `O1W`. It is wrong for a label that is a PDB atom name: an X-ray
 * file with no type column writes `CA` for the alpha carbon, `CD` for a delta
 * carbon and `HG` for a gamma hydrogen, and reading those as calcium, cadmium
 * and mercury turned a protein into three metals — no bonds, no valence, every
 * table lookup missing. A polymer CIF is the common case for that shape.
 *
 * So a two-letter label is read as a PDB atom name — the element is its first
 * letter — with three exceptions:
 *
 *   - a lowercase second letter (`Ca`, `Zn`, `Cl`) spells a two-letter symbol
 *     outright, so it is read as one;
 *   - the file's own type column, when it states a symbol somewhere, settles
 *     the ambiguity: a file that declares `Ca` and never `C` means calcium by
 *     `CA`. This is what keeps a partially typed inorganic CIF correct;
 *   - a label column that numbers every site (`CU1`, `NA1`, `CO1`) is naming
 *     elements, not PDB atom names, and there the two-letter symbol is right.
 *     Reading those by their first letter turned three metals into carbon,
 *     nitrogen and carbon — organics the file never contained.
 *
 * A first letter that is not an element (`Z` in `ZN`) falls back to the
 * two-letter symbol, so `ZN1` still reads as zinc.
 */
function elementFromLabel(raw: string, declared: { [sym: string]: boolean }, indexed: boolean): string {
    const s = String(raw === undefined || raw === null ? '' : raw).trim();
    if (s === '' || s === '?' || s === '.') return '';
    const m = /[A-Za-z]{1,2}/.exec(s);
    if (!m) return '';
    const letters = m[0];
    if (letters.length === 1) return normalizeElementSymbol(letters) || '';
    const second = letters.charAt(1);
    if (second !== second.toUpperCase()) {
        // `Ca`, `Zn`, `Cl` — and `Ow`, whose fallback is the O it starts with.
        return normalizeElementSymbol(letters) || normalizeElementSymbol(letters.charAt(0)) || '';
    }
    const one = normalizeElementSymbol(letters.charAt(0)) || '';
    const two = normalizeElementSymbol(letters.charAt(0) + second.toLowerCase()) || '';
    if (two && declared[two] && !(one && declared[one])) return two;
    if (one && declared[one] && !(two && declared[two])) return one;
    if (indexed && two) return two;
    // PDB atom name — `CA` is C-alpha, `HG` is H-gamma — unless the first letter
    // is not an element at all.
    return one || two;
}

/**
 * Whether a site loop names its sites `element + serial` (`CU1`, `NA1`, `O1`)
 * rather than by PDB atom name (`CA`, `CD1`, `HG`).
 *
 * The label column's own shape is the only evidence a file without a type
 * column offers. A CIF written by a crystal tool numbers every site
 * (`CU1 O1 O2 C1 H1`); a polymer CIF names the backbone the way the PDB does,
 * and most of its labels carry no serial at all (`N`, `CA`, `C`, `O`, `CB`).
 * The ratio over the whole column separates the two without betting on any
 * single label — which is what a per-label guess had to do.
 */
function indexedLabelStyle(loop: CifLoop, labelCol: number): boolean {
    if (labelCol < 0) return false;
    let indexed = 0;
    let total = 0;
    for (const row of loop.rows) {
        const label = (row[labelCol] || '').trim();
        if (label === '' || isMissingValue(label)) continue;
        total++;
        if (/^[A-Za-z]{1,2}\d/.test(label)) indexed++;
    }
    return total > 0 && indexed / total >= 0.8;
}

/** Every element a site loop's type column states, for `elementFromLabel`. */
function declaredElementsOf(loop: CifLoop, typeCol: number): { [sym: string]: boolean } {
    const out: { [sym: string]: boolean } = {};
    if (typeCol < 0) return out;
    for (const row of loop.rows) {
        const el = normaliseElement(row[typeCol]);
        if (el) out[el] = true;
    }
    return out;
}

// ===== Tags =====

/**
 * A CIF data name in one spelling.
 *
 * CIF 2 splits a data name into category and object with a dot and CIF 1.1 uses
 * an underscore for the same boundary, so `_space_group_symop.operation_xyz`
 * and `_space_group_symop_operation_xyz` are one tag written two ways. Lookups
 * compare this form, which also means they stop guessing with substrings:
 * `_geom_bond_atom_site_label_1` must not answer a question about
 * `_atom_site_label`, and `_atom_site_aniso_label` must not answer one about
 * `label`.
 */
function normTag(tag: string): string {
    const s = tag.trim().toLowerCase();
    const dot = s.indexOf('.');
    return dot < 0 ? s : s.substring(0, dot) + '_' + s.substring(dot + 1);
}

/** Column of the first of `tags` that this loop carries, or -1. */
function columnOf(loop: CifLoop, tags: string[]): number {
    for (const tag of tags) {
        const want = normTag(tag);
        for (let i = 0; i < loop.keys.length; i++) {
            if (normTag(loop.keys[i]) === want) return i;
        }
    }
    return -1;
}

/**
 * The first loop carrying one of `tags`, searched tag by tag so the caller
 * states a priority instead of the file's order deciding it. The column comes
 * back with the loop because the tag may sit anywhere in the key list.
 */
function findLoopAny(data: CifData, tags: string[]): { loop: CifLoop; col: number } | null {
    for (const tag of tags) {
        for (const loop of data.loops) {
            const col = columnOf(loop, [tag]);
            if (col >= 0) return { loop, col };
        }
    }
    return null;
}

/**
 * The first of `tags` that has a value in the header items (not in a loop).
 * Missing values are skipped, so `_symmetry_space_group_name_H-M ?` falls
 * through to the next spelling instead of becoming the string '?'.
 */
function findItemAny(data: CifData, tags: string[]): string | undefined {
    for (const tag of tags) {
        const want = normTag(tag);
        for (const key of Object.keys(data.items)) {
            if (normTag(key) !== want) continue;
            const v = data.items[key];
            if (!isMissingValue(v)) return v;
        }
    }
    return undefined;
}

/** Single-line form of a header value: semicolon blocks arrive multi-line. */
function oneLine(value: string): string {
    return value.split(/\r?\n/).map(s => s.trim()).filter(s => s !== '').join(' ');
}

function tokenize(content: string): CifBlock[] {
    const blocks: CifBlock[] = [];
    let data: CifBlock = { name: '', items: {}, loops: [] };
    const lines = content.split(/\r?\n/);
    let i = 0;
    let inSemicolon = false;
    let semicolonBuffer: string[] = [];
    let semicolonKey: string | null = null;
    // A bare `_key` line: its value is the semicolon block that may follow.
    let pendingKey: string | null = null;

    function startBlock(name: string) {
        // Tokens written before the first `data_` name belong to the first
        // block, exactly as they did when the whole file was one namespace.
        if (blocks.length === 0 && data.name === '') {
            data.name = name;
            return;
        }
        blocks.push(data);
        data = { name, items: {}, loops: [] };
    }

    // A data name is meant to occur once per block, but symmetry operations
    // are commonly written as repeated plain items instead of a loop. Storing
    // only the last one expands the cell under a single operation — a wrong
    // crystal with no warning — so a repeated symmetry tag keeps every value,
    // one per line, and collectSymOps reads them as the list they are.
    function putItem(key: string, value: string) {
        const prev = data.items[key];
        if (prev !== undefined && SYMOP_TAGS.indexOf(key) >= 0) {
            data.items[key] = prev + '\n' + value;
        } else {
            data.items[key] = value;
        }
    }
    function flushSemicolon() {
        if (semicolonKey !== null) {
            putItem(semicolonKey, semicolonBuffer.join('\n').trim());
        }
        inSemicolon = false;
        semicolonBuffer = [];
        semicolonKey = null;
    }

    /** The characters CIF treats as token separators. */
    function isBlankChar(ch: string): boolean {
        return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v';
    }

    /**
     * Move the cursor onto the next token: past blank space, past a comment
     * (`#` to the end of its line) and past empty lines. A `#` only starts a
     * comment where a token could start, which is where this leaves the cursor.
     */
    function skipGap(cur: CifCursor): void {
        while (cur.line < lines.length) {
            const text = lines[cur.line];
            if (cur.col >= text.length) {
                cur.line++;
                cur.col = 0;
                continue;
            }
            const ch = text.charAt(cur.col);
            if (isBlankChar(ch)) {
                cur.col++;
                continue;
            }
            if (ch === '#') {
                cur.line++;
                cur.col = 0;
                continue;
            }
            return;
        }
    }

    /** A structural keyword that ends whatever construct is being read. */
    function isKeywordToken(text: string): boolean {
        const lower = text.charAt(0).toLowerCase();
        if (lower !== 'l' && lower !== 'd' && lower !== 's' && lower !== 'g') return false;
        const word = text.toLowerCase();
        return word.indexOf('loop_') === 0 || word.indexOf('data_') === 0 ||
            word.indexOf('save_') === 0 || word.indexOf('stop_') === 0 || word.indexOf('global_') === 0;
    }

    /**
     * The token at the cursor, which must already sit on a non-blank character.
     *
     * Quoted values are delimited by their own quote and may contain blanks; a
     * semicolon text field runs from a `;` in the first column to the next line
     * that opens with one, and is the only value a CIF may wrap over lines
     * without a quote. Everything else is a run of non-blank characters and
     * ends at the line boundary — which is exactly what lets the caller read two
     * records from one line and one record from several.
     */
    function readToken(cur: CifCursor): CifToken {
        const text = lines[cur.line];
        const start = cur.col;
        const ch = text.charAt(start);
        if (ch === "'" || ch === '"') {
            // A quoted value ends at the same quote *followed by a blank or by
            // the end of the line* — that is the delimiter CIF defines. Ending
            // it at the first occurrence of the quote cut `'O'Brien'` in half:
            // the value became `O`, and what followed (`Brien'`) was re-read as
            // further values, which shifted every column of that row.
            let end = start + 1;
            while (end <= text.length) {
                const hit = text.indexOf(ch, end);
                if (hit < 0) break;
                const next = hit + 1 < text.length ? text.charAt(hit + 1) : '';
                if (next === '' || isBlankChar(next)) {
                    cur.col = hit + 1;
                    return { kind: 'value', text: text.substring(start + 1, hit) };
                }
                end = hit + 1;
            }
        } else if (ch === ';' && text.substring(0, start).trim() === '') {
            // A text field: this line to the next line that opens with a `;`.
            const buf: string[] = [];
            const head = text.substring(start + 1);
            if (head !== '') buf.push(head);
            cur.line++;
            cur.col = 0;
            while (cur.line < lines.length) {
                const body = lines[cur.line];
                const mark = body.indexOf(';');
                if (mark >= 0 && body.substring(0, mark).trim() === '') {
                    // Whatever follows the closing `;` on its own line is the
                    // next token, not part of the text.
                    cur.col = mark + 1;
                    break;
                }
                buf.push(body);
                cur.line++;
            }
            return { kind: 'value', text: buf.join('\n').trim() };
        }
        let end = start;
        while (end < text.length && !isBlankChar(text.charAt(end))) end++;
        cur.col = end;
        const word = text.substring(start, end);
        if (word.charAt(0) === '_') return { kind: 'tag', text: word };
        if (isKeywordToken(word)) return { kind: 'keyword', text: word };
        return { kind: 'value', text: word };
    }

    /**
     * The line the outer, line-oriented reader resumes from when a loop body
     * ends. A body can end in the middle of a line (a `_key value` written
     * behind the last value), so what is left of that line is handed back
     * rather than dropped.
     */
    function resumeAfterLoop(cur: CifCursor): number {
        if (cur.line >= lines.length) return lines.length;
        const text = lines[cur.line];
        if (cur.col >= text.length) return cur.line + 1;
        if (cur.col > 0) lines[cur.line] = text.substring(cur.col);
        return cur.line;
    }

    while (i < lines.length) {
        const rawLine = lines[i];
        const line = rawLine.trim();

        if (inSemicolon) {
            if (line.startsWith(';')) {
                flushSemicolon();
                i++;
                continue;
            }
            semicolonBuffer.push(rawLine);
            i++;
            continue;
        }

        if (line === '' || line.startsWith('#')) {
            i++;
            continue;
        }

        if (line.startsWith(';')) {
            inSemicolon = true;
            semicolonBuffer = [];
            // A text block belongs to the data name written above it, which is
            // how a multi-line value is spelled in CIF:
            //     _chemical_name_systematic
            //     ;
            //     ...
            //     ;
            // Without this the block would be parsed and then dropped, and the
            // item above it would read as empty.
            semicolonKey = pendingKey;
            pendingKey = null;
            const after = line.substring(1).trim();
            if (after !== '') semicolonBuffer.push(after);
            i++;
            continue;
        }

        if (line.startsWith('data_')) {
            pendingKey = null;
            startBlock(line.substring(5).trim());
            i++;
            continue;
        }

        if (line.startsWith('save_')) {
            pendingKey = null;
            i++;
            continue;
        }

        if (line.startsWith('loop_')) {
            pendingKey = null;
            const loop: CifLoop = { keys: [], rows: [] };
            const cur: CifCursor = { line: i, col: rawLine.indexOf('loop_') + 5 };

            // ----- the key list -----
            // Keys may share the keyword's line and may run over several lines.
            // A value on a key's own line is either the loop's first record (a
            // complete loop is legal on a single line: `loop_ _a _b 1 2`) or the
            // `_key value` spelling some writers use for a one-row loop. Which
            // one it is cannot be known here — it is known once the body has
            // been read: the item spelling never completes a record, because
            // the next key follows before the row is full.
            let lastKey: CifCursor = { line: cur.line, col: cur.col };
            let bodyStartsInline = false;
            while (true) {
                skipGap(cur);
                if (cur.line >= lines.length) break;
                const before: CifCursor = { line: cur.line, col: cur.col };
                const tok = readToken(cur);
                if (tok.kind === 'tag') {
                    lastKey = before;
                    loop.keys.push(tok.text);
                    continue;
                }
                bodyStartsInline = loop.keys.length > 0 && before.line === lastKey.line;
                cur.line = before.line;
                cur.col = before.col;
                break;
            }

            // ----- the records -----
            // A record is complete when it holds one value per key, whatever
            // the line breaks did. The old reader assembled at most one record
            // per line and discarded the rest of the line, so a compact table
            // (`1 2 3 4` for two keys) lost half its rows, and a record wrapped
            // over two lines came out short and took the whole loop with it.
            if (loop.keys.length > 0) {
                const width = loop.keys.length;
                let row: string[] = [];
                while (true) {
                    skipGap(cur);
                    if (cur.line >= lines.length) break;
                    const before: CifCursor = { line: cur.line, col: cur.col };
                    const tok = readToken(cur);
                    // A data name or a keyword is never a value: the loop body
                    // ends here, exactly where the next construct starts.
                    if (tok.kind !== 'value') {
                        cur.line = before.line;
                        cur.col = before.col;
                        break;
                    }
                    row.push(tok.text);
                    if (row.length === width) {
                        loop.rows.push(row);
                        row = [];
                    }
                }
                // What a truncated file leaves behind: a partial record is kept
                // so its consumer can count it as the short row it is instead
                // of the structure quietly losing an atom.
                if (row.length > 0) loop.rows.push(row);

                // The body never filled a record and it started on the last
                // key's line: that is the `_key value` spelling, not a loop.
                // Handing the key and its value back to the line reader is what
                // keeps a one-row loop written as items readable — and it no
                // longer costs a legal single-line loop, whose record does
                // complete here.
                const completed = loop.rows.some(r => r.length === width);
                if (bodyStartsInline && !completed) {
                    loop.keys.pop();
                    loop.rows.length = 0;
                    cur.line = lastKey.line;
                    cur.col = lastKey.col;
                }
            }

            if (loop.keys.length > 0) data.loops.push(loop);
            i = resumeAfterLoop(cur);
            continue;
        }

        if (line.startsWith('_')) {
            const match = line.match(/^(_\S+)\s+(.*)$/);
            if (match) {
                let value = match[2].trim();
                if (value.startsWith(';')) {
                    inSemicolon = true;
                    semicolonKey = match[1];
                    semicolonBuffer = [];
                    const after = value.substring(1);
                    if (after.trim() !== '') semicolonBuffer.push(after);
                    i++;
                    continue;
                }
                if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
                    value = value.substring(1, value.length - 1);
                } else if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
                    value = value.substring(1, value.length - 1);
                } else {
                    value = value.split(/\s+/)[0];
                }
                putItem(match[1], value);
                pendingKey = null;
            } else {
                const key = line.split(/\s+/)[0];
                // A bare key is a placeholder for the semicolon block that
                // follows. A repeated symmetry key must keep the operations
                // already read, so only its first occurrence starts empty.
                if (SYMOP_TAGS.indexOf(key) < 0 || data.items[key] === undefined) {
                    data.items[key] = '';
                }
                pendingKey = key;
            }
            i++;
            continue;
        }

        pendingKey = null;
        i++;
    }

    flushSemicolon();
    blocks.push(data);
    return blocks;
}

// ===== Symmetry =====

/**
 * Whether a string is an operation this parser can apply: `x`, `y` and `z` each
 * appear, and there are at least three comma-separated parts. Filenames, unit
 * cells and quoted notes sometimes end up in the same loop when a file is
 * malformed, and counting those as operations would place atoms at nonsense.
 */
function looksLikeSymOp(s: string): boolean {
    if (s.indexOf(',') < 0) return false;
    if (!/[xyzXYZ]/.test(s)) return false;
    if (!/x/i.test(s) || !/y/i.test(s) || !/z/i.test(s)) return false;
    return /^[xyzXYZ0-9+\-/.,\s]+$/.test(s);
}

/**
 * The operations the file states, and which spelling carried them.
 *
 * A file states its operations once, so the first spelling that yields a
 * readable operation wins; reading the other spellings too would double every
 * site's images in the files that carry both. `sawTag` distinguishes "the file
 * says nothing about symmetry" from "the file says something this parser could
 * not read" — both fall back to P1, but only one of them is the file's fault.
 */
const SYMOP_TAGS = [
    '_symmetry_equiv_pos_as_xyz',       // CIF 1.1 — what most files still write
    '_space_group_symop_operation_xyz', // CIF 1.2 / core dictionary
    '_space_group_symop.operation_xyz'  // CIF 2 spelling
];

const SPACE_GROUP_TAGS = [
    '_space_group_name_H-M_alt',        // core dictionary (and CIF 2, dotted)
    '_space_group.name_H-M_alt',
    '_symmetry_space_group_name_H-M',   // CIF 1.1
    '_space_group_name_H-M_ref'
];

function collectSymOps(data: CifData): { ops: string[]; tag: string | null; sawTag: string | null } {
    let sawTag: string | null = null;
    for (const tag of SYMOP_TAGS) {
        const raw: string[] = [];
        const loopHit = findLoopAny(data, [tag]);
        if (loopHit) {
            if (sawTag === null) sawTag = tag;
            for (const row of loopHit.loop.rows) {
                const v = row[loopHit.col];
                if (typeof v === 'string') raw.push(v);
            }
        }
        // A structure with one operation is sometimes written as a plain item
        // rather than a one-row loop.
        const scalar = findItemAny(data, [tag]);
        if (scalar !== undefined) {
            if (sawTag === null) sawTag = tag;
            raw.push(scalar);
        }

        const ops: string[] = [];
        const seen: { [key: string]: true } = {};
        for (const chunk of raw) {
            // A semicolon block holds one operation per line.
            for (const line of chunk.split(/\r?\n/)) {
                const s = line.trim().replace(/^;+/, '').replace(/;+$/, '').trim();
                if (!looksLikeSymOp(s)) continue;
                const key = s.toLowerCase().replace(/\s+/g, '');
                if (seen[key]) continue;
                seen[key] = true;
                ops.push(s);
            }
        }
        if (ops.length > 0) return { ops, tag, sawTag };
    }
    return { ops: [], tag: null, sawTag };
}

/**
 * The warning a file gets when its space-group name, not its own table, supplied
 * the operations. It names the group and setting the table used, because the
 * coordinates in the file were written for *some* setting: a reader that picks
 * a different origin or cell choice would draw a different, equally plausible
 * crystal. The origin caveat is only added when the choice really was a guess.
 */
function builtInSymmetryWarning(hit: SpaceGroupOps): string {
    let s = 'no symmetry operations in the file: applied ' + hit.ops.length +
        ' operation' + (hit.ops.length === 1 ? '' : 's') + ' of ' + hit.symbol +
        ' (No. ' + hit.number + (hit.settingLabel === '' ? '' : ', ' + hit.settingLabel) +
        ') from the built-in space-group table';
    if (hit.assumedOrigin) {
        s += '; the file does not state which origin its coordinates use, and the other origin would expand them differently';
    }
    return s;
}

// ===== Coincident sites =====
// The tolerance, its grid index and the "only round-off is quiet" rule are
// shared with the VESTA reader — see crystalGeometry.ts. Two readers expanding
// the same structure must use one ruler, or the same crystal gets two atom
// counts.

// ===== Entry point =====

/** Every site merged away by an inexact match is worth one line, but no more. */
const MAX_MERGE_WARNINGS = 6;

/**
 * The atom-site loop, in fractional coordinates when the file has them.
 *
 * A loop only counts when it carries all three axes: `_atom_site_aniso_label`
 * and friends live in loops of their own, and picking one of those would read
 * the file's anisotropy table as its atoms.
 */
function atomSiteLoop(data: CifData): { loop: CifLoop; useFract: boolean } | null {
    for (const useFract of [true, false]) {
        const axis = useFract ? '_atom_site_fract_' : '_atom_site_Cartn_';
        const hit = findLoopAny(data, [axis + 'x']);
        if (!hit) continue;
        if (columnOf(hit.loop, [axis + 'y']) < 0) continue;
        if (columnOf(hit.loop, [axis + 'z']) < 0) continue;
        return { loop: hit.loop, useFract };
    }
    return null;
}

/**
 * A CIF with a cell but no sites. The cell that was read still comes back — the
 * wireframe and the cell panel are what the file says, and are worth showing on
 * their own — but there is nothing to draw inside it and the warning says why.
 *
 * A file missing its cell lengths does *not* come through here: there is no
 * cell to show, and inventing a 1 A cube would put a picture on screen that the
 * file never described (see `parseCif`).
 */
function emptyCellCif(
    title: string,
    warnings: string[],
    cell: { a: number; b: number; c: number; alpha: number; beta: number; gamma: number },
    spaceGroup: string | undefined,
    symmetryOps: string[],
    symmetrySource?: 'file' | 'builtin'
): MolecularData {
    const lattice = cellToLatticeVectors(cell.a, cell.b, cell.c, cell.alpha, cell.beta, cell.gamma);
    return {
        atoms: [],
        bonds: [],
        title,
        hasExplicitBonds: false,
        warnings,
        crystal: {
            a: cell.a, b: cell.b, c: cell.c,
            alpha: cell.alpha, beta: cell.beta, gamma: cell.gamma,
            latticeVectors: lattice,
            spaceGroup,
            symmetryOps,
            symmetrySource,
            baseAtoms: [],
            baseBonds: [],
            asymAtoms: []
        }
    };
}

// ===== Expanding the asymmetric unit =====

/**
 * One atom site as the file lists it, before symmetry places its images.
 * Module level because a file whose name and own operations disagree is
 * expanded twice (see the space-group check below).
 */
interface CifRawAtom {
    element: string;
    label: string;
    frac: number[];
    /** The file's occupancy, or undefined when it states none (`?`, `.`). */
    occupancy?: number;
    disorderGroup?: string;
    uAniso?: AnisoTensor;
    /**
     * The topology a residue-aware selection needs, when the file states it:
     * `_atom_site_label_comp_id` (the residue name), `_atom_site_label_seq_id`
     * (its number), `_atom_site_label_asym_id` (the chain) and
     * `_atom_site_label_alt_id`. A CIF written from a PDB carries the whole set;
     * a small-molecule deposition usually carries none of it and leaves these
     * undefined.
     */
    resName?: string;
    resSeq?: number;
    chain?: string;
}

interface CifExpansion {
    baseAtoms: Atom[];
    asymAtoms: AsymAtom[];
    nearMisses: { label: string; dist: number; otherLabel?: string; crossSite?: boolean }[];
}

/**
 * Multiply every listed site by every operation and deduplicate the images,
 * keeping the sites themselves as the asymmetric unit.
 *
 * The file's operations and the declared name's operations both run through
 * this function, so the two atom counts a mismatch report states are computed
 * one way and are comparable.
 */
function expandCifSites(rawAtoms: CifRawAtom[], parsedSymOps: SymOp[], lattice: number[][]): CifExpansion {
    // One Cartesian rotation per operation, shared by every site: an ADP is a
    // tensor, so the same operation must rotate all of them the same way.
    const symCartRot = parsedSymOps.map(op => symOpCartesianRotation(op, lattice));

    const baseAtoms: Atom[] = [];
    const asymAtoms: AsymAtom[] = [];
    const nearMisses: { label: string; dist: number; otherLabel?: string; crossSite?: boolean }[] = [];
    const index = createNearIndex();
    // Which listed site each placed atom came from. It is what separates a
    // special position folding an image onto itself (normal and silent) from
    // two different sites occupying the same point (a row and its occupancy
    // would otherwise vanish without a trace).
    const siteOf: number[] = [];

    for (let siteIdx = 0; siteIdx < rawAtoms.length; siteIdx++) {
        const raw = rawAtoms[siteIdx];
        const hitOps: number[] = [];
        for (let opIdx = 0; opIdx < parsedSymOps.length; opIdx++) {
            const transformed = applySymOp(parsedSymOps[opIdx], raw.frac);
            const wrapped = transformed.map(wrapFrac);
            const [cx, cy, cz] = fracToCart(wrapped, lattice);

            const near = index.find(cx, cy, cz);
            if (near) {
                // An image that lands on an atom of the *same* site is what
                // symmetry does to a site on a special position — normal, and
                // not worth a line. An image that lands on another site means
                // two rows the file lists separately are being folded together.
                // The second row's occupancy and position would disappear from
                // the unit-cell list, so it is reported whether the overlap is
                // exact or merely close; only the message differs.
                const otherSite = siteOf[near.index];
                const crossSite = otherSite !== undefined && otherSite !== siteIdx;
                if (crossSite) {
                    const other = rawAtoms[otherSite];
                    nearMisses.push({
                        label: raw.label || raw.element + (siteIdx + 1),
                        dist: near.dist,
                        crossSite: true,
                        otherLabel: other.label || other.element + (otherSite + 1)
                    });
                } else if (near.dist > EXACT_MERGE) {
                    nearMisses.push({ label: raw.label || raw.element + (siteIdx + 1), dist: near.dist });
                }
                continue;
            }

            index.add(cx, cy, cz);
            siteOf.push(siteIdx);
            baseAtoms.push({
                element: raw.element,
                x: cx, y: cy, z: cz,
                index: baseAtoms.length,
                occupancy: raw.occupancy,
                baseIdx: baseAtoms.length,
                // The file's own name for the site this image came from; empty
                // labels stay undefined so a file without labels adds nothing.
                siteLabel: raw.label || undefined,
                // The site's topology, carried onto every image it placed: a
                // selection names the residue, not the symmetry operation, so
                // every image of `ALA 42 A` answers the same `resname ALA`.
                atomName: raw.label || undefined,
                resName: raw.resName,
                resSeq: raw.resSeq,
                chain: raw.chain,
                // Where this image came from and which operation placed it —
                // the two numbers a tooltip needs to say "site O1, op #7".
                asymIdx: asymAtoms.length,
                symOp: opIdx,
                disorderGroup: raw.disorderGroup,
                uAniso: raw.uAniso ? rotateAnisoTensor(raw.uAniso, symCartRot[opIdx]) : undefined
            });
            hitOps.push(opIdx);
        }

        // The asymmetric unit keeps the site as listed, in the same place as
        // its identity image, so a save-back to CIF can write it verbatim.
        const siteFrac = [wrapFrac(raw.frac[0]), wrapFrac(raw.frac[1]), wrapFrac(raw.frac[2])];
        const [sx, sy, sz] = fracToCart(siteFrac, lattice);
        asymAtoms.push({
            element: raw.element,
            label: raw.label,
            x: sx, y: sy, z: sz,
            frac: [siteFrac[0], siteFrac[1], siteFrac[2]],
            index: asymAtoms.length,
            occupancy: raw.occupancy,
            symmetryOps: hitOps,
            disorderGroup: raw.disorderGroup,
            uAniso: raw.uAniso,
            resName: raw.resName,
            resSeq: raw.resSeq,
            chain: raw.chain
        });
    }

    return { baseAtoms, asymAtoms, nearMisses };
}

// ===== Space-group self-consistency check =====
//
// A file may state its operations and, separately, a space-group name. The
// operations are the authority — the coordinates were refined under them — so
// an inconsistent name changes nothing in the picture. But the pair disagreeing
// means the file contradicts itself, and silently drawing from one half of it
// is how a structure ends up on screen in a setting nobody can reproduce. The
// check compares the two operation sets and, when they differ, expands the
// sites under the name too, so the warning can state both atom counts and the
// page can offer a one-time switch.
//
// The comparison is exact in 24ths of a cell (the denominator every space group
// uses) and ignores a difference that is a lattice centring translation: a
// centered group's operations come in centring copies, and a file that lists
// them in a different order, or with one copy shifted by the centring vector,
// still describes the same group.

interface ExactCifSymOp {
    R: number[][];
    t: number[];
}

const CIF_SYM_UNITS = 24;

function cifExactSymOp(op: SymOp): ExactCifSymOp | null {
    const R: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const t = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            const v = Math.round(op.R[i][j]);
            // A rotation coefficient that is not an integer is not a space-group
            // operation; it cannot equal any operation of the table.
            if (Math.abs(op.R[i][j] - v) > 1e-6) return null;
            R[i][j] = v;
        }
        const q = Math.round(op.t[i] * CIF_SYM_UNITS);
        t[i] = ((q % CIF_SYM_UNITS) + CIF_SYM_UNITS) % CIF_SYM_UNITS;
    }
    return { R, t };
}

/** Distinct exact operations, keyed in 24ths so a repeated row collapses. */
function cifExactOps(ops: SymOp[]): ExactCifSymOp[] | null {
    const out: ExactCifSymOp[] = [];
    const seen: { [key: string]: true } = {};
    for (const op of ops) {
        const exact = cifExactSymOp(op);
        if (exact === null) return null;
        const key = exact.R[0].join(',') + ';' + exact.R[1].join(',') + ';' + exact.R[2].join(',') +
            '|' + exact.t.join(',');
        if (seen[key]) continue;
        seen[key] = true;
        out.push(exact);
    }
    return out;
}

function cifRotationsEqual(a: number[][], b: number[][]): boolean {
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            if (a[i][j] !== b[i][j]) return false;
        }
    }
    return true;
}

function cifIsIdentityRotation(R: number[][]): boolean {
    return R[0][0] === 1 && R[0][1] === 0 && R[0][2] === 0 &&
        R[1][0] === 0 && R[1][1] === 1 && R[1][2] === 0 &&
        R[2][0] === 0 && R[2][1] === 0 && R[2][2] === 1;
}

/**
 * The translations that leave the cell's lattice invariant, read from the two
 * sets themselves: a pure translation among a group's operations is a centring
 * vector, so no group letter has to be trusted.
 */
function cifCenteringVectors(groups: ExactCifSymOp[][]): number[][] {
    const out: number[][] = [[0, 0, 0]];
    const seen: { [key: string]: true } = { '0,0,0': true };
    for (const group of groups) {
        for (const op of group) {
            if (!cifIsIdentityRotation(op.R)) continue;
            const key = op.t.join(',');
            if (seen[key]) continue;
            seen[key] = true;
            out.push(op.t.slice());
        }
    }
    return out;
}

function cifOpsMatch(from: ExactCifSymOp[], to: ExactCifSymOp[], centering: number[][]): boolean {
    for (const f of from) {
        let hit = false;
        for (const t of to) {
            if (!cifRotationsEqual(f.R, t.R)) continue;
            const d = [
                ((f.t[0] - t.t[0]) % CIF_SYM_UNITS + CIF_SYM_UNITS) % CIF_SYM_UNITS,
                ((f.t[1] - t.t[1]) % CIF_SYM_UNITS + CIF_SYM_UNITS) % CIF_SYM_UNITS,
                ((f.t[2] - t.t[2]) % CIF_SYM_UNITS + CIF_SYM_UNITS) % CIF_SYM_UNITS
            ];
            for (const c of centering) {
                if (d[0] === c[0] && d[1] === c[1] && d[2] === c[2]) { hit = true; break; }
            }
            if (hit) break;
        }
        if (!hit) return false;
    }
    return true;
}

/**
 * Whether two operation sets describe the same group up to lattice centring.
 * Both directions are checked, so neither a missing nor a spurious operation
 * can pass; the identity/centring translations of either set are the tolerance.
 */
function symOpSetsEquivalent(a: SymOp[], b: SymOp[]): boolean {
    const ea = cifExactOps(a);
    const eb = cifExactOps(b);
    if (ea === null || eb === null) return false;
    const centering = cifCenteringVectors([ea, eb]);
    return cifOpsMatch(ea, eb, centering) && cifOpsMatch(eb, ea, centering);
}

function symmetryCheckWarning(check: CrystalSymmetryCheck, canSwitch: boolean): string {
    const label = check.symbol + ' (No. ' + check.number +
        (check.settingLabel === '' ? '' : ', ' + check.settingLabel) + ')';
    return 'space-group check: the file names ' + label + ', whose ' + check.tableOps.length +
        ' operation' + (check.tableOps.length === 1 ? '' : 's') + ' expand the sites to ' +
        check.tableAtoms + ' atom' + (check.tableAtoms === 1 ? '' : 's') + ', but its own ' +
        check.fileOps.length + ' operation' + (check.fileOps.length === 1 ? '' : 's') +
        ' expand them to ' + check.fileAtoms + ' atom' + (check.fileAtoms === 1 ? '' : 's') +
        '; the file\'s operations are used, and ' + (canSwitch
            ? 'the crystal panel offers a switch to the name\'s'
            : 'the name states no setting its coordinates could be re-expanded under, so no switch is offered');
}

// ===== The file's own bond table =====
//
// `_geom_bond` lists the bonds the depositor refined, in the site labels of the
// asymmetric unit, with a symmetry code on each end that names the operation
// and the cell the bonded image sits in (`2_766`: operation 2, translation
// (2, 1, 1)). The table is the file's own statement, and it is worth reading:
// it can disagree with distance-based perception on bond order, and it is the
// only source for bonds whose length falls outside a covalent-radius cutoff.
//
// What comes out is expressed in `baseAtoms` — the expanded cell the viewer
// draws and edits — because that, not the asymmetric unit, is what every page
// pass addresses. A row whose two ends are the same site image is skipped: a
// bond from an atom to its own image has no drawable length or direction, and
// the viewer's bond graph holds one edge per pair anyway.

interface SiteSymmetry {
    op: SymOp;
    shift: number[];
}

/** `.` and a missing code both mean the listed site itself, not operation 1. */
function parseSiteSymmetry(code: string, ops: SymOp[]): SiteSymmetry | null {
    const s = String(code === undefined || code === null ? '' : code).trim();
    if (isMissingValue(s)) {
        return { op: parseSymOp('x, y, z'), shift: [0, 0, 0] };
    }
    const m = /^(-?\d+)_([0-9])([0-9])([0-9])$/.exec(s);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    if (!(n >= 1 && n <= ops.length)) return null;
    return { op: ops[n - 1], shift: [parseInt(m[2], 10) - 5, parseInt(m[3], 10) - 5, parseInt(m[4], 10) - 5] };
}

function bondTableLoop(data: CifData): CifLoop | null {
    for (const loop of data.loops) {
        if (columnOf(loop, ['_geom_bond_atom_site_label_1']) >= 0 &&
            columnOf(loop, ['_geom_bond_atom_site_label_2']) >= 0) return loop;
    }
    return null;
}

type BondEndpoint = { baseIdx: number; offset: number[] } | 'label' | 'code' | 'image';

function readCifBondTable(
    data: CifData,
    parsedSymOps: SymOp[],
    asymAtoms: AsymAtom[],
    baseAtoms: Atom[],
    lattice: number[][]
): { bonds: Bond[]; warnings: string[] } {
    const warnings: string[] = [];
    const loop = bondTableLoop(data);
    if (!loop) {
        // A loop carrying `_geom_bond_` keys but no label pair is a table the
        // reader cannot use. Saying so beats reading the structure as if its
        // file had never claimed any bonds.
        const stray = data.loops.some(l => l.keys.some(k => normTag(k).indexOf('_geom_bond_') === 0));
        if (stray) warnings.push('a _geom_bond loop has no atom-site label columns: its bond table was ignored');
        return { bonds: [], warnings };
    }

    const col1 = columnOf(loop, ['_geom_bond_atom_site_label_1']);
    const col2 = columnOf(loop, ['_geom_bond_atom_site_label_2']);
    const code1Col = columnOf(loop, ['_geom_bond_site_symmetry_1']);
    const code2Col = columnOf(loop, ['_geom_bond_site_symmetry_2']);
    const orderCol = columnOf(loop, ['_geom_bond_order']);
    const valenceCol = columnOf(loop, ['_geom_bond_valence']);
    const minCols = Math.max(col1, col2) + 1;

    const siteOf: { [label: string]: AsymAtom } = {};
    let duplicateLabels = 0;
    let duplicateExample = '';
    for (const site of asymAtoms) {
        const label = (site.label || '').trim();
        if (label === '') continue;
        if (siteOf[label]) {
            duplicateLabels++;
            if (duplicateExample === '') duplicateExample = label;
            continue;
        }
        siteOf[label] = site;
    }

    // Every image of a site as the cell holds it, with the fractional position
    // the image search compares against. A site on a special position has
    // fewer images than the operation list, and the merged-away operations all
    // land on the images that did survive — which is why a bond row may name
    // any operation the file lists.
    const imagesBySite: { [idx: number]: { baseIdx: number; frac: number[] }[] } = {};
    for (const at of baseAtoms) {
        const idx = at.asymIdx;
        if (idx === undefined) continue;
        const baseIdx = at.baseIdx !== undefined ? at.baseIdx : at.index;
        const frac = cartToFrac([at.x, at.y, at.z], lattice);
        (imagesBySite[idx] || (imagesBySite[idx] = [])).push({ baseIdx, frac });
    }

    function resolve(label: string, code: string | undefined): BondEndpoint {
        const site = siteOf[label];
        if (!site) return 'label';
        const sym = parseSiteSymmetry(code === undefined ? '' : code, parsedSymOps);
        if (!sym) return 'code';
        const moved = applySymOp(sym.op, site.frac);
        const target = [moved[0] + sym.shift[0], moved[1] + sym.shift[1], moved[2] + sym.shift[2]];
        const images = imagesBySite[site.index] || [];
        for (const img of images) {
            const offset = [
                Math.round(target[0] - img.frac[0]),
                Math.round(target[1] - img.frac[1]),
                Math.round(target[2] - img.frac[2])
            ];
            let residual = 0;
            for (let axis = 0; axis < 3; axis++) {
                const r = Math.abs(target[axis] - img.frac[axis] - offset[axis]);
                if (r > residual) residual = r;
            }
            // The target is a position this reader computed from the file's own
            // operations, so a real match is round-off; a tenth of a percent of
            // a cell is far below the separation of any two distinct images.
            if (residual < 1e-3) return { baseIdx: img.baseIdx, offset };
        }
        return 'image';
    }

    const bonds: Bond[] = [];
    const seen: { [key: string]: true } = {};
    let badLabels = 0;
    let labelExample = '';
    let badCodes = 0;
    let codeExample = '';
    let badImages = 0;
    let selfBonds = 0;

    for (const row of loop.rows) {
        if (row.length < minCols) continue;
        const label1 = (row[col1] || '').trim();
        const label2 = (row[col2] || '').trim();
        if (isMissingValue(label1) || isMissingValue(label2)) {
            badLabels++;
            if (labelExample === '') labelExample = label1 || label2;
            continue;
        }
        const code1 = code1Col >= 0 ? row[code1Col] : '';
        const code2 = code2Col >= 0 ? row[code2Col] : '';
        const end1 = resolve(label1, code1);
        const end2 = resolve(label2, code2);
        if (end1 === 'label' || end2 === 'label') {
            badLabels++;
            if (labelExample === '') labelExample = end1 === 'label' ? label1 : label2;
            continue;
        }
        if (end1 === 'code' || end2 === 'code') {
            badCodes++;
            if (codeExample === '') codeExample = (end1 === 'code' ? code1 : code2).trim();
            continue;
        }
        if (end1 === 'image' || end2 === 'image') {
            badImages++;
            continue;
        }
        if (end1.baseIdx === end2.baseIdx) {
            selfBonds++;
            continue;
        }
        let a1 = end1.baseIdx;
        let a2 = end2.baseIdx;
        // The cell stores one edge per pair, atom1 < atom2, so the shift is
        // stated for that direction: the image of atom2 in cell c+shift bonds
        // with the image of atom1 in cell c.
        let offset = [
            end2.offset[0] - end1.offset[0],
            end2.offset[1] - end1.offset[1],
            end2.offset[2] - end1.offset[2]
        ];
        if (a1 > a2) {
            const t = a1; a1 = a2; a2 = t;
            offset = [-offset[0], -offset[1], -offset[2]];
        }
        const key = a1 + '_' + a2 + '_' + offset[0] + '_' + offset[1] + '_' + offset[2];
        if (seen[key]) continue;
        seen[key] = true;

        const orderRaw = orderCol >= 0 ? parseNumber(row[orderCol]) : null;
        // A file that lists no order column has not said the bond is single; it
        // has said nothing about the order. Zero means exactly that, so the
        // merge only overrides perception when the table really states one.
        const order = orderRaw !== null && orderRaw >= 1 && orderRaw <= 3 ? orderRaw : 0;
        const valenceRaw = valenceCol >= 0 ? parseNumber(row[valenceCol]) : null;
        const bond: Bond = { atom1: a1, atom2: a2, order, shift: [offset[0], offset[1], offset[2]] };
        if (valenceRaw !== null && valenceRaw > 0) bond.valence = valenceRaw;
        bonds.push(bond);
    }

    if (duplicateLabels > 0) {
        warnings.push('bond table: site label ' + duplicateExample + ' names more than one site: its bonds use the first');
    }
    if (badLabels > 0) {
        warnings.push('bond table: ' + badLabels + ' row' + (badLabels === 1 ? '' : 's') +
            ' name a site the atom list does not have' + (labelExample ? ' (e.g. ' + labelExample + ')' : ''));
    }
    if (badCodes > 0) {
        warnings.push('bond table: ' + badCodes + ' row' + (badCodes === 1 ? '' : 's') +
            ' carry a symmetry code that names no operation in the file' +
            (codeExample ? ' (e.g. ' + codeExample + ')' : ''));
    }
    if (badImages > 0) {
        warnings.push('bond table: ' + badImages + ' row' + (badImages === 1 ? '' : 's') +
            ' name an image of a site that is not in the expanded cell');
    }
    if (selfBonds > 0) {
        warnings.push('bond table: ' + selfBonds + ' bond' + (selfBonds === 1 ? '' : 's') +
            ' join a site to its own symmetry image and were skipped');
    }
    return { bonds, warnings };
}

// ===== Anisotropic displacement parameters =====
//
// `_atom_site_aniso_U_ij` is a table of its own, keyed by site label, and the
// six numbers are in the crystal-axis basis — not Cartesian. They are
// converted as they are read (see `uCifAsCart`), because everything downstream
// draws and rotates the Cartesian tensor. The loop is read separately from the
// atom sites because the two need not list the same rows (a file may refine
// ADPs for the heavy atoms only), and it is joined back by the label the
// dictionary itself defines as the join key.
//
// A U_iso-only loop is not this table: it states one isotropic value per site,
// which is not an ellipsoid, and drawing it as one would invent an orientation.
// A record missing a diagonal element is skipped rather than completed from
// the other two — the tensor would no longer be the one the file refined.
interface AnisoTable {
    byLabel: { [label: string]: AnisoTensor };
    warnings: string[];
}

function readAnisoTable(data: CifData, lattice: number[][]): AnisoTable {
    const byLabel: { [label: string]: AnisoTensor } = {};
    const warnings: string[] = [];
    let skipped = 0;
    let skippedExample = '';
    let zeroedOffDiagonal = 0;
    let negative = 0;
    let negativeExample = '';
    let unconverted = 0;

    for (const loop of data.loops) {
        const labelCol = columnOf(loop, ['_atom_site_aniso_label']);
        if (labelCol < 0) continue;
        const diagCols = ['_atom_site_aniso_U_11', '_atom_site_aniso_U_22', '_atom_site_aniso_U_33']
            .map(tag => columnOf(loop, [tag]));
        if (diagCols.some(col => col < 0)) continue;
        const offCols = ['_atom_site_aniso_U_12', '_atom_site_aniso_U_13', '_atom_site_aniso_U_23']
            .map(tag => columnOf(loop, [tag]));
        const rowWidth = Math.max(labelCol, ...diagCols, ...offCols) + 1;

        for (const row of loop.rows) {
            if (row.length < rowWidth) {
                skipped++;
                if (skippedExample === '') skippedExample = 'a short row';
                continue;
            }
            const label = (row[labelCol] || '').trim();
            if (label === '' || isMissingValue(label)) { skipped++; continue; }
            const d0 = parseNumber(row[diagCols[0]]);
            const d1 = parseNumber(row[diagCols[1]]);
            const d2 = parseNumber(row[diagCols[2]]);
            if (d0 === null || d1 === null || d2 === null) {
                skipped++;
                if (skippedExample === '') skippedExample = 'site ' + label;
                continue;
            }
            // A symmetry-constrained tensor often writes the off-diagonals as
            // `?`/`.`; they are zero by symmetry, and reading them as zero is
            // what the file means, not a guess.
            const off = offCols.map(col => col >= 0 ? parseNumber(row[col]) : null);
            if (off.some(v => v === null)) zeroedOffDiagonal++;
            const u: AnisoTensor = [d0, d1, d2, off[0] ?? 0, off[1] ?? 0, off[2] ?? 0];
            if (d0 < 0 || d1 < 0 || d2 < 0) {
                negative++;
                if (negativeExample === '') {
                    const pairs: [string, number][] = [['U_11', d0], ['U_22', d1], ['U_33', d2]];
                    const bad = pairs.filter(p => p[1] < 0)[0];
                    negativeExample = 'site ' + label + ': ' + bad[0] + '=' + bad[1].toFixed(4);
                }
            }
            // The file's numbers are in the crystal-axis basis; the viewer
            // stores Cartesian. A degenerate cell has no reciprocal basis to
            // convert with, and guessing that its U values are Cartesian is
            // the very mistake this conversion exists to avoid — the site
            // keeps its scalar/disorder data but gets no ellipsoid.
            const cart = uCifAsCart(u, lattice);
            if (cart === null) { unconverted++; continue; }
            // The first record for a label wins: a duplicated row is a file
            // error, and taking the later one would make two readers disagree
            // depending on which they happened to look at.
            if (!byLabel[label]) byLabel[label] = cart;
        }
    }

    if (skipped > 0) {
        warnings.push('anisotropic displacement: ' + skipped + ' record' + (skipped === 1 ? '' : 's') +
            ' skipped: ' + (skippedExample === 'a short row' ? 'the row is short' : 'a diagonal value is missing') +
            (skippedExample && skippedExample !== 'a short row' ? ' (' + skippedExample + ')' : ''));
    }
    if (zeroedOffDiagonal > 0) {
        warnings.push('anisotropic displacement: ' + zeroedOffDiagonal + ' record' +
            (zeroedOffDiagonal === 1 ? '' : 's') + ' lack off-diagonal U values, read as 0');
    }
    if (negative > 0) {
        warnings.push('anisotropic displacement: ' + negative + ' record' + (negative === 1 ? ' has' : 's have') +
            ' a negative diagonal element (e.g. ' + negativeExample +
            '): the ellipsoid is drawn from the data that is there');
    }
    if (unconverted > 0) {
        warnings.push('anisotropic displacement: the unit cell has no usable reciprocal basis, so ' +
            unconverted + ' record' + (unconverted === 1 ? ' is' : 's are') +
            ' not converted to Cartesian and not drawn');
    }
    return { byLabel, warnings };
}

export function parseCif(content: string): MolecularData {
    const blocks = tokenize(content);
    const warnings: string[] = [];

    // Several data blocks mean several structures. Merging them lets block 2's
    // cell lengths overwrite block 1's and appends its sites to block 1's loop,
    // so one file would be read as a structure that no block describes. Read
    // the first block that carries atom sites and say the others exist.
    let data = blocks[0];
    if (blocks.length > 1) {
        const withSites = blocks.findIndex(block => {
            const site = atomSiteLoop(block);
            return site !== null && site.loop.rows.length > 0;
        });
        const chosen = withSites >= 0 ? withSites : 0;
        data = blocks[chosen];
        const label = (b: CifBlock, k: number) => b.name === '' ? 'block ' + (k + 1) : "'" + b.name + "'";
        const others = blocks.length - 1;
        warnings.push('file holds ' + blocks.length + ' data blocks: reading ' + label(data, chosen) +
            ' (' + others + ' other' + (others === 1 ? '' : 's') + ' ignored)');
    }

    // ----- cell -----
    // Lengths are required to build a cell at all; angles default to 90 with a
    // warning, because an orthogonal cell is what a file that omits them means
    // and refusing the structure would be worse than saying so.
    const aVal = parseNumber(findItemAny(data, ['_cell_length_a']));
    const bVal = parseNumber(findItemAny(data, ['_cell_length_b']));
    const cVal = parseNumber(findItemAny(data, ['_cell_length_c']));
    const alphaVal = parseNumber(findItemAny(data, ['_cell_angle_alpha']));
    const betaVal = parseNumber(findItemAny(data, ['_cell_angle_beta']));
    const gammaVal = parseNumber(findItemAny(data, ['_cell_angle_gamma']));

    const missingLengths: string[] = [];
    if (!(aVal !== null && aVal > 0)) missingLengths.push('a');
    if (!(bVal !== null && bVal > 0)) missingLengths.push('b');
    if (!(cVal !== null && cVal > 0)) missingLengths.push('c');

    const a = aVal !== null && aVal > 0 ? aVal : 1;
    const b = bVal !== null && bVal > 0 ? bVal : 1;
    const c = cVal !== null && cVal > 0 ? cVal : 1;
    // An angle outside (0, 180) cannot describe a cell. Zero and negative
    // values were silently replaced by 90 just like a missing field; the
    // substitution is still made, but it is now named in the warning.
    const badAngles: string[] = [];
    function angleOr90(v: number | null, name: string): number {
        if (v === null) return 90;
        if (v > 0 && v < 180) return v;
        badAngles.push(name + ' = ' + v);
        return 90;
    }
    const alpha = angleOr90(alphaVal, 'alpha');
    const beta = angleOr90(betaVal, 'beta');
    const gamma = angleOr90(gammaVal, 'gamma');
    const cell = { a, b, c, alpha, beta, gamma };

    const sgRaw = findItemAny(data, SPACE_GROUP_TAGS);
    const spaceGroup = sgRaw === undefined ? undefined : oneLine(sgRaw);
    const spaceGroupOut = spaceGroup === undefined || spaceGroup === '' ? undefined : spaceGroup;

    const scan = collectSymOps(data);
    let symmetryOps = scan.ops.length > 0 ? scan.ops.slice() : ['x, y, z'];
    // Provenance travels with the operations: the page can then say that the
    // expansion came from a name rather than from the file's own table.
    let symmetrySource: 'file' | 'builtin' | undefined = scan.ops.length > 0 ? 'file' : undefined;

    // The cell comes first: without one there is nothing to expand, and a
    // warning about symmetry would only bury the reason the view is empty.
    // Nothing is substituted for the missing lengths — a structure drawn in a
    // 1 A cube would be a picture of something the file never said.
    if (missingLengths.length > 0) {
        warnings.push('unit cell incomplete (' + missingLengths.join(', ') + ' missing): no structure to show');
        return {
            atoms: [],
            bonds: [],
            title: 'No unit cell in CIF',
            hasExplicitBonds: false,
            warnings
        };
    }
    if (alphaVal === null || betaVal === null || gammaVal === null) {
        warnings.push('cell angles missing: the missing ones read as 90 degrees');
    }
    if (badAngles.length > 0) {
        warnings.push('cell angle' + (badAngles.length === 1 ? ' ' : 's ') + badAngles.join(', ') +
            ' outside 0-180 degrees: read as 90 degrees');
    }

    if (scan.ops.length === 0) {
        if (scan.sawTag) {
            warnings.push('no readable symmetry operation under ' + scan.sawTag + ': read as P1');
        } else {
            // The file states no operations at all. If it names a group, the
            // built-in table can supply them; a file with its own (even
            // unreadable) operation tag never reaches this branch.
            const hit = spaceGroupOut === undefined ? null : lookupSpaceGroupOps(spaceGroupOut, cell);
            if (hit !== null && hit.number > 1) {
                symmetryOps = hit.ops.slice();
                symmetrySource = 'builtin';
                warnings.push(builtInSymmetryWarning(hit));
            } else if (spaceGroupOut !== undefined && hit === null) {
                warnings.push('no symmetry operations in the file: read as P1 (declared space group ' +
                    spaceGroupOut + ', which is not in the built-in space-group table)');
            } else {
                warnings.push('no symmetry operations in the file: read as P1' +
                    (spaceGroupOut ? ' (declared space group ' + spaceGroupOut + ')' : ''));
            }
        }
    }

    const lattice = cellToLatticeVectors(a, b, c, alpha, beta, gamma);
    if (!isUsableLattice(lattice)) {
        warnings.push('unit cell is degenerate (zero volume): the cell cannot be built reliably');
    }

    // ----- sites -----
    const site = atomSiteLoop(data);
    if (!site) {
        warnings.push('no atom sites in the file');
        return emptyCellCif('No atom sites found in CIF', warnings, cell, spaceGroupOut, symmetryOps, symmetrySource);
    }

    const atomLoop = site.loop;
    const useFract = site.useFract;
    const axis = useFract ? '_atom_site_fract_' : '_atom_site_Cartn_';
    const labelCol = columnOf(atomLoop, ['_atom_site_label']);
    const typeCol = columnOf(atomLoop, ['_atom_site_type_symbol']);
    const xCol = columnOf(atomLoop, [axis + 'x']);
    const yCol = columnOf(atomLoop, [axis + 'y']);
    const zCol = columnOf(atomLoop, [axis + 'z']);
    const occCol = columnOf(atomLoop, ['_atom_site_occupancy']);
    const disorderCol = columnOf(atomLoop, ['_atom_site_disorder_group']);
    // The residue columns a macromolecular CIF states beside the site label.
    // `label_*` is the CIF 1.1 spelling; `auth_*` is the PDB-compatible one
    // some depositions write instead. `label_*` is preferred because it is the
    // one a mmCIF deposition is required to state.
    const compCol = columnOf(atomLoop, ['_atom_site_label_comp_id', '_atom_site_auth_comp_id']);
    const seqCol = columnOf(atomLoop, ['_atom_site_label_seq_id', '_atom_site_auth_seq_id']);
    const asymCol = columnOf(atomLoop, ['_atom_site_label_asym_id', '_atom_site_auth_asym_id']);

    const aniso = readAnisoTable(data, lattice);
    warnings.push(...aniso.warnings);

    const rawAtoms: CifRawAtom[] = [];

    const cols = [labelCol, typeCol, xCol, yCol, zCol].filter(col => col >= 0);
    const minCols = cols.length > 0 ? Math.max(...cols) + 1 : 0;
    let skipped = 0;
    let unknownElements = 0;
    let zeroOccupancy = 0;

    // The elements the file's own type column states, so a row that leaves it
    // empty can be read against what the rest of the same column says. Built on
    // the first row that needs it: a file whose column is complete (the usual
    // case) never pays for the pass.
    let declaredElements: { [sym: string]: boolean } | null = null;
    // And how the label column itself names its sites, for the same rows: a
    // numbered column names elements, an atom-name column does not.
    let indexedLabels: boolean | null = null;

    for (const row of atomLoop.rows) {
        if (row.length < minCols) { skipped++; continue; }
        const label = labelCol >= 0 ? (row[labelCol] || '') : '';
        const typeSym = typeCol >= 0 ? row[typeCol] : '';
        // The type column is the file's own statement and wins whenever it
        // names an element. Only when it says nothing (or says something that
        // is not a symbol) does the label speak, by the PDB name rules above —
        // `CA`/`CD`/`HG` are carbons and a hydrogen, not three metals. A row
        // that still names no readable element is a dummy point, not a carbon:
        // an invented C would take part in bonding, formula and valence checks
        // as a real atom the file never stated.
        let named = normaliseElement(typeSym);
        if (!named) {
            if (declaredElements === null) declaredElements = declaredElementsOf(atomLoop, typeCol);
            if (indexedLabels === null) indexedLabels = indexedLabelStyle(atomLoop, labelCol);
            named = elementFromLabel(label, declaredElements, indexedLabels);
        }
        const element = named || 'X';
        const xv = parseNumber(row[xCol]);
        const yv = parseNumber(row[yCol]);
        const zv = parseNumber(row[zCol]);
        if (xv === null || yv === null || zv === null) { skipped++; continue; }
        if (named === '') unknownElements++;
        // An occupancy the file does not state is *unknown*, not full: `?` and
        // `.` are CIF's two spellings of "no value", and reading them as 1 made
        // a structure whose occupancies were never refined claim every site was
        // fully occupied. Zero is a value, and it means the site is not there —
        // a row kept at occupancy 0 put an atom the file says is absent into
        // the picture, the formula and the electron count.
        const occupancy = occCol >= 0 ? parseNumber(row[occCol]) : null;
        if (occupancy !== null && occupancy <= 0) { zeroOccupancy++; continue; }
        const groupRaw = disorderCol >= 0 ? (row[disorderCol] || '').trim() : '';
        // `?` and `.` both mean "no group": a file that marks none must not
        // grow a group called "?" that the panel would offer to filter.
        const disorderGroup = groupRaw && !isMissingValue(groupRaw) ? groupRaw : undefined;

        const frac = useFract ? [xv, yv, zv] : cartToFrac([xv, yv, zv], lattice);
        // The join is by site label, the dictionary's own key. A site whose
        // label is empty cannot be named by the aniso table and keeps none.
        const uAniso = label.trim() !== '' ? aniso.byLabel[label.trim()] : undefined;
        // The residue a `resname`/`resid`/`chain` selection reads. `?` and `.`
        // are CIF's two spellings of "no value" and stay undefined, so a
        // residue column that is present but empty cannot make `resid 0` or
        // `resname ?` match anything.
        const compRaw = compCol >= 0 ? (row[compCol] || '').trim() : '';
        const resName = compRaw !== '' && !isMissingValue(compRaw) ? compRaw : undefined;
        const seqRaw = seqCol >= 0 ? (row[seqCol] || '').trim() : '';
        let resSeq: number | undefined;
        if (seqRaw !== '' && !isMissingValue(seqRaw)) {
            const n = parseInt(seqRaw, 10);
            if (isFinite(n)) resSeq = n;
        }
        const asymRaw = asymCol >= 0 ? (row[asymCol] || '').trim() : '';
        const chain = asymRaw !== '' && !isMissingValue(asymRaw) ? asymRaw : undefined;
        rawAtoms.push({
            element, label, frac,
            occupancy: occupancy === null ? undefined : occupancy,
            disorderGroup, uAniso, resName, resSeq, chain
        });
    }
    if (skipped > 0) {
        warnings.push(skipped + ' atom site' + (skipped === 1 ? '' : 's') +
            ' skipped: the row is short or its coordinates are not numbers');
    }
    if (zeroOccupancy > 0) {
        warnings.push(zeroOccupancy + ' atom site' + (zeroOccupancy === 1 ? '' : 's') +
            ' state an occupancy of zero: ' + (zeroOccupancy === 1 ? 'it is' : 'they are') +
            ' not part of the structure and ' + (zeroOccupancy === 1 ? 'is' : 'are') + ' left out');
    }
    if (unknownElements > 0) {
        warnings.push(unknownElements + ' atom site' + (unknownElements === 1 ? '' : 's') +
            ' name no readable element: read as X (dummy points, not bonded)');
    }
    const anisoLabels = Object.keys(aniso.byLabel);
    if (anisoLabels.length > 0) {
        const siteLabels: { [label: string]: true } = {};
        for (const raw of rawAtoms) {
            const l = raw.label.trim();
            if (l !== '') siteLabels[l] = true;
        }
        const unmatched = anisoLabels.filter(l => !siteLabels[l]);
        if (unmatched.length > 0) {
            warnings.push('anisotropic displacement: ' + unmatched.length + ' label' +
                (unmatched.length === 1 ? '' : 's') +
                ' name a site the atom list does not have (e.g. ' + unmatched[0] + ')');
        }
    }

    const parsedSymOps = symmetryOps.map(parseSymOp);

    // ----- expand -----
    const expansion = expandCifSites(rawAtoms, parsedSymOps, lattice);
    const baseAtoms = expansion.baseAtoms;
    const asymAtoms = expansion.asymAtoms;
    const nearMisses = expansion.nearMisses;

    for (let i = 0; i < nearMisses.length && i < MAX_MERGE_WARNINGS; i++) {
        const m = nearMisses[i];
        if (m.crossSite) {
            warnings.push('site ' + m.label + ': its image ' + m.dist.toFixed(3) +
                ' A from atom ' + m.otherLabel + ' of another site was merged into that atom; ' +
                'the second site and its occupancy are not in the unit-cell list');
        } else {
            warnings.push('site ' + m.label + ': an image ' + m.dist.toFixed(3) +
                ' A from an existing atom was merged into it');
        }
    }
    if (nearMisses.length > MAX_MERGE_WARNINGS) {
        warnings.push('and ' + (nearMisses.length - MAX_MERGE_WARNINGS) +
            ' more images merged into an atom less than ' + DEDUPE_TOL + ' A away');
    }

    const atoms: Atom[] = baseAtoms.map(at => ({
        element: at.element,
        x: at.x, y: at.y, z: at.z,
        index: at.index,
        occupancy: at.occupancy,
        baseIdx: at.index,
        cellI: 0, cellJ: 0, cellK: 0,
        uAniso: at.uAniso,
        // The site's topology travels onto the displayed cell too: a selection
        // is resolved against `data.atoms`, and a CIF whose residue columns were
        // only kept on the asymmetric unit would answer `resname ALA` with
        // nothing on screen.
        atomName: at.atomName,
        resName: at.resName,
        resSeq: at.resSeq,
        chain: at.chain,
        segName: at.segName,
        siteLabel: at.siteLabel
    }));

    // The file's bond table is read last: it needs the expanded cell (to name
    // the image each end sits in) and the asymmetric unit (to know what its
    // site labels mean). Its warnings join the file's own, so the panel's one
    // summary line accounts for them.
    const bondTable = readCifBondTable(data, parsedSymOps, asymAtoms, baseAtoms, lattice);
    warnings.push(...bondTable.warnings);

    // The file's operations are what the picture is built from — that does not
    // change. When the file also names a group the built-in table knows, the
    // two statements are compared once; a disagreement is reported with the
    // atom count of each expansion. A name that leaves its setting open is
    // checked against every setting it allows, and the name's expansion is kept
    // for the one-time switch only when the name states which setting it is.
    let symmetryCheck: CrystalSymmetryCheck | undefined;
    let symmetryAlternative: CrystalSymmetryAlternative | undefined;
    if (scan.ops.length > 0 && spaceGroupOut !== undefined) {
        const settings = lookupSpaceGroupSettings(spaceGroupOut, cell);
        if (settings.length > 0) {
            // A name that leaves the setting open names a family, not one
            // operation list: `P n n n` fits either origin and `R -3 c` fits
            // either axis triple. The file is consistent when its own
            // operations are any member's — the member the table prefers is a
            // convention, and comparing against it alone reported a correctly
            // written origin-choice-1 file as contradicting its own name.
            let equivalent = false;
            for (const setting of settings) {
                if (symOpSetsEquivalent(parsedSymOps, setting.ops.map(parseSymOp))) {
                    equivalent = true;
                    break;
                }
            }
            if (!equivalent) {
                const hit = settings[0];
                const nameExpansion = expandCifSites(rawAtoms, hit.ops.map(parseSymOp), lattice);
                // The switch puts this file's coordinates under the name's
                // setting. That is the same structure only when the name says
                // which setting the coordinates were written in: with an
                // origin choice left open, applying the conventional one to
                // coordinates written for the other moves every atom that the
                // two operations place differently — a different structure,
                // not a correction. Such a file is reported without a switch.
                const canSwitch = settings.length === 1;
                symmetryCheck = {
                    declared: spaceGroupOut,
                    symbol: hit.symbol,
                    settingLabel: hit.settingLabel,
                    number: hit.number,
                    fileOps: symmetryOps.slice(),
                    tableOps: hit.ops.slice(),
                    fileAtoms: baseAtoms.length,
                    tableAtoms: nameExpansion.baseAtoms.length
                };
                if (canSwitch) {
                    symmetryAlternative = {
                        ops: hit.ops.slice(),
                        symbol: hit.symbol,
                        settingLabel: hit.settingLabel,
                        baseAtoms: nameExpansion.baseAtoms,
                        asymAtoms: nameExpansion.asymAtoms
                    };
                }
                // First, because the panel's warning line shows only the head
                // of the list and a self-contradicting file is the one thing
                // here that changes what the structure is.
                warnings.unshift(symmetryCheckWarning(symmetryCheck, canSwitch));
            }
        }
    }

    const crystal: CrystalData = {
        a, b, c, alpha, beta, gamma,
        latticeVectors: lattice,
        spaceGroup: spaceGroupOut,
        symmetryOps,
        symmetrySource,
        symmetryCheck,
        symmetryAlternative,
        baseAtoms: baseAtoms.map(at => ({ ...at, cellI: 0, cellJ: 0, cellK: 0 })),
        baseBonds: [] as Bond[],
        asymAtoms,
        fileBonds: bondTable.bonds.length > 0 ? bondTable.bonds : undefined
    };

    // The title chain skips missing values, so a file whose `_chemical_name_common`
    // is `?` is titled by its formula instead of by a question mark.
    const title = findItemAny(data, ['_chemical_name_common', '_chemical_formula_sum']) || 'CIF Structure';

    return {
        atoms,
        bonds: [],
        title,
        // A file whose own `_geom_bond` table supplied bonds has stated them,
        // exactly like a PDB's `CONECT` records: the flag says so, so the
        // loader merges that table instead of treating the structure as one
        // with no bond information at all.
        hasExplicitBonds: bondTable.bonds.length > 0,
        warnings,
        crystal
    };
}

// The two conversions are part of this module's published surface (callers use
// them to move between the two coordinate systems a CIF can list), but the
// arithmetic is shared with the other crystal readers.
export { cartToFrac as cartesianToFractional, fracToCart as fractionalToCartesian };
