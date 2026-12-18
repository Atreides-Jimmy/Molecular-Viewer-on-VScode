// A small VMD command language for the viewer's command input port.
//
// The viewer reads VMD visualization scripts, but a reader often wants to *ask*
// for something the script does not say — "draw this as space-filling", "select
// the protein backbone", "turn the depth cue on" — without editing the file,
// reloading it, or hunting for the toolbar button that hides it. This module is
// the language that port accepts, and it is deliberately the reference
// renderer's own syntax wherever that syntax exists:
//
//     mol representation CPK 1.0 0.3
//     mol color ColorID 4
//     mol selection protein
//     mol material Glass
//     mol addrep
//     mol modstyle 0 top VDW 0.8
//     mol showrep 1 top off
//     display projection orthographic
//     display depthcueing on
//     color Display Background white
//     axes location off
//     scale by 1.5
//     rotate x by 45
//     translate by 0 0 2
//
// A command that changes a *view* state (the display style, the background, the
// projection, the depth cue, the axes, the camera) is applied by the page. A
// command that changes the *recipe* — a representation's style, colour,
// selection or material, or which reps are drawn — is resolved here, host-side,
// against the molecule's own atoms, and answered as the drawing properties the
// page then applies. That is the same split the script reader uses, and it is
// why `mol selection protein` in the port selects the same atoms the script's own
// `mol selection protein` does: one selection resolver, one rep resolver.
//
// Everything is parsed defensively. The input is a person typing: a command this
// module does not know, a value out of range, a rep number the molecule does not
// have, an empty line — each is answered with a message that says what was
// expected, and none of them throws. A command that is only partly understood is
// refused rather than half-applied, because a half-applied `mol modstyle` would
// leave a representation describing something nobody asked for.

import { VmdRep, VmdScene, VmdWarning, VmdScalarLegend } from '../types';
import {
    resolveSelection, resolveVmdScene, vmdColor, VDW_RADII, DEFAULT_VDW_RADIUS, VMD_COLOR_IDS
} from './vmdVisualization';
import { SelectionAtom } from './selectionExpression';
/**
 * The atom fields a command reads.
 *
 * Deliberately narrower than `Atom`: the host resolves a script's
 * representations against the *payload* it already built (`VmdAtomPayload`), and
 * a page-level selection against the document's own atoms, and both are
 * structurally this. Nothing here needs a bond table, an index or a ghost flag.
 */
export interface CommandAtom {
    element: string;
    x: number;
    y: number;
    z: number;
    beta?: number;
    occupancy?: number;
    atomName?: string;
    resName?: string;
    resSeq?: number;
    chain?: string;
    segName?: string;
}

/** One bond, as every representation resolver reads it. */
export interface CommandBond {
    atom1: number;
    atom2: number;
}

// ======================================================== the command table ===

/**
 * One command the port accepts, with the help text the page lists.
 *
 * `usage` is what a person types; `text` is what it does. Both are shipped to
 * the page so the port's help is generated from this table rather than written
 * out a second time beside it — a command added here appears in the help with no
 * other edit, and a command removed here cannot linger in a hand-written list.
 */
export interface VmdCommandHelp {
    /** The command as typed, e.g. `mol representation <style> [args]`. */
    usage: string;
    /** One line: what it does. */
    text: string;
    /** Examples a reader can paste, in the order they should be tried. */
    examples?: string[];
}

/**
 * Every command the port understands, grouped the way the reference renderer's
 * own manual groups them.
 *
 * The list is the contract: `parseCommand` refuses a verb that is not here, and
 * the page's help is built from it. The first word of each `usage` is the verb
 * the parser dispatches on.
 */
export const VMD_COMMANDS: { group: string; items: VmdCommandHelp[] }[] = [
    {
        group: 'Representations',
        items: [
            {
                usage: 'mol representation <style> [args]',
                text: 'The style new representations are added with (Lines, VDW, CPK, Licorice, ' +
                    'Ball-and-Stick, Points, Surf …).',
                examples: ['mol representation CPK 1.0 0.3', 'mol representation VDW 0.8']
            },
            {
                usage: 'mol color <mode> [arg]',
                text: 'How new representations are coloured: Name, Element, ColorID <n>, Beta, ' +
                    'Occupancy or ResName.',
                examples: ['mol color ColorID 4', 'mol color Name']
            },
            {
                usage: 'mol selection <expression>',
                text: 'The atom selection new representations draw. The reference renderer\'s ' +
                    'selection language is read (name, element, resname, resid, chain, index, ' +
                    'x/y/z comparisons, within, same … as, and/or/not, parentheses).',
                examples: ['mol selection protein', 'mol selection {element C and z > 0}']
            },
            {
                usage: 'mol material <name>',
                text: 'The material new representations are drawn with (Opaque, Transparent, Glass).',
                examples: ['mol material Glass']
            },
            {
                usage: 'mol addrep',
                text: 'Add a representation built from the representation/colour/selection/material ' +
                    'state above.',
                examples: ['mol addrep']
            },
            {
                usage: 'mol delrep <rep> [top]',
                text: 'Delete a representation.',
                examples: ['mol delrep 0 top']
            },
            {
                usage: 'mol modstyle <rep> [top] <style> [args]',
                text: 'Change an existing representation\'s style.',
                examples: ['mol modstyle 0 top VDW', 'mol modstyle 1 top CPK 0.7 0.3']
            },
            {
                usage: 'mol modcolor <rep> [top] <mode> [arg]',
                text: 'Change an existing representation\'s colour mode.',
                examples: ['mol modcolor 0 top ColorID 1']
            },
            {
                usage: 'mol modselect <rep> [top] <expression>',
                text: 'Change which atoms an existing representation draws.',
                examples: ['mol modselect 0 top element C']
            },
            {
                usage: 'mol modmaterial <rep> [top] <name>',
                text: 'Change an existing representation\'s material.',
                examples: ['mol modmaterial 0 top Transparent']
            },
            {
                usage: 'mol showrep <rep> [top] <on|off>',
                text: 'Draw or hide one representation without deleting it.',
                examples: ['mol showrep 1 top off', 'mol showrep 1 top on']
            }
        ]
    },
    {
        group: 'Display',
        items: [
            {
                usage: 'display projection <perspective|orthographic>',
                text: 'The camera\'s projection.',
                examples: ['display projection orthographic']
            },
            {
                usage: 'display depthcueing <on|off>',
                text: 'The depth cue (the fade toward the background with distance).',
                examples: ['display depthcueing on']
            },
            {
                usage: 'display depthcue start <f> / end <f>',
                text: 'Where the depth cue begins and ends, as a fraction of the view distance.',
                examples: ['display depthcue start 0.4', 'display depthcue end 0.9']
            },
            {
                usage: 'color Display Background <name|#rrggbb|r g b>',
                text: 'The background colour, by palette name, hex, or three 0-1 channels.',
                examples: ['color Display Background white', 'color Display Background #101418']
            },
            {
                usage: 'axes location <on|off>',
                text: 'Show or hide the orientation axes in the corner of the view.',
                examples: ['axes location off']
            },
            {
                usage: 'display style <Lines|VDW|CPK|Licorice|Ball-and-Stick|Points|Polyhedra>',
                text: 'The viewer\'s whole-structure display style (the View card\'s picker). Lines and ' +
                    'Points have no equivalent here and are drawn as Stick, which the answer reports.',
                examples: ['display style CPK']
            }
        ]
    },
    {
        group: 'View',
        items: [
            {
                usage: 'scale by <factor>',
                text: 'Multiply the camera distance: below 1 moves closer, above 1 further away.',
                examples: ['scale by 0.8']
            },
            {
                usage: 'rotate <x|y|z> by <degrees>',
                text: 'Turn the structure about one screen axis.',
                examples: ['rotate y by 45']
            },
            {
                usage: 'translate by <dx> <dy>',
                text: 'Pan the picture, in screen units of the view.',
                examples: ['translate by 0.5 0']
            },
            {
                usage: 'reset view',
                text: 'Put the camera, the pan and the turning point back where a fresh load has them.',
                examples: ['reset view']
            }
        ]
    },
    {
        group: 'Session',
        items: [
            {
                usage: 'frame <n>',
                text: 'Go to a frame of a trajectory (1-based), or step relative to the frame on ' +
                    'screen with `frame +1` / `frame -1`.',
                examples: ['frame 12', 'frame +1']
            },
            {
                usage: 'mol <n>',
                text: 'Switch to a molecule of a script (1-based).',
                examples: ['mol 2']
            },
            {
                usage: 'mol delete <n|top>',
                text: 'Remove a molecule from the scene (1-based, the number the selector shows; `top` ' +
                    'is the molecule on screen). The script\'s last molecule stays: an empty scene has ' +
                    'nothing to draw, and this port cannot load a structure back.',
                examples: ['mol delete 2', 'mol delete top']
            },
            {
                usage: 'select <expression>',
                text: 'Select atoms with the selection language and mark them in the view.',
                examples: ['select name CA', 'select {within 3 of element Fe}']
            },
            {
                usage: 'color <Beta|Occupancy> [range <lo> <hi>]',
                text: 'Colour the whole structure from a per-atom scalar (the PDB temperature factor ' +
                    'or occupancy column). `range` fixes the two ends of the ramp.',
                examples: ['color Beta', 'color Beta range -10 40']
            },
            {
                usage: 'help [<word>]',
                text: 'List every command, or the commands whose text mentions a word.',
                examples: ['help', 'help mol']
            }
        ]
    }
];

/** Every verb the parser will accept, in the order the table lists them. */
function knownVerbs(): string[] {
    const out: string[] = [];
    for (const group of VMD_COMMANDS) {
        for (const item of group.items) {
            const verb = item.usage.split(' ')[0];
            if (out.indexOf(verb) < 0) out.push(verb);
        }
    }
    return out;
}

// ============================================================== the effects ===

/** The view states a command can set. */
export interface VmdViewChange {
    style?: string;
    projection?: 'perspective' | 'orthographic';
    depthCue?: boolean;
    depthCueStart?: number;
    depthCueEnd?: number;
    background?: string;
    axes?: boolean;
}

/** The camera moves a command can ask for. */
export interface VmdCameraChange {
    scaleBy?: number;
    rotate?: { axis: 'x' | 'y' | 'z'; degrees: number };
    translate?: { dx: number; dy: number };
    reset?: boolean;
}

/** One representation's new drawing properties, or its visibility. */
export interface VmdRepEntry {
    /** Position in the molecule's rep list this entry addresses. */
    index: number;
    /** The rep's new state; absent when the entry only toggles visibility. */
    rep?: VmdRep;
    /** Whether the page should draw it (`mol showrep … off` sets true). */
    hidden?: boolean;
}

/**
 * The representation table a command produces.
 *
 * `added` is a rep that did not exist and is appended; `changed` names existing
 * reps by index; `removed` is a list of indices, given in the order they must be
 * deleted (descending), because each deletion renumbers the ones after it.
 */
export interface VmdRepChange {
    added?: VmdRep;
    changed?: VmdRepEntry[];
    removed?: number[];
}

/**
 * The molecules a `mol delete` line removes.
 *
 * The conversation this answer has to carry is three facts the page cannot work
 * out for itself without guessing: *which* molecules go, *which* ones survive,
 * and *which* one is on screen afterwards.
 *
 * `molecules` is given descending, for the same reason `VmdRepChange.removed`
 * is: each removal renumbers the ones after it, so a caller that splices a list
 * has to walk it from the end.
 *
 * `surviving` is stated in the numbering the list has *now*, so the caller can
 * filter with it rather than splicing; the host adds `survivingIds` — the same
 * molecules by the payload's stable index — because the page's own list is
 * filtered by identity, which cannot drift when an answer is applied twice or
 * not at all.
 */
export interface VmdMoleculeDelete {
    /** Positions to remove, descending, in the numbering the list has now. */
    molecules: number[];
    /** Positions that survive, in the numbering the list has now. */
    surviving: number[];
    /** Molecules that survive the deletion. */
    remaining: number;
    /** The position (in the surviving list) to show afterwards. */
    molecule: number;
    /**
     * The same survivors by stable id: the payload's own molecule index, which
     * never changes. Filled by the host on the answer; the interpreter cannot
     * know it, because it only ever sees how many molecules there are.
     */
    survivingIds?: number[];
}

/** A scalar colouring request. */
export interface VmdScalarChange {
    mode: 'Beta' | 'Occupancy';
    min?: number;
    max?: number;
}

/**
 * What the page should do with one command.
 *
 * `kind` is the only field every answer has; the rest are read by the case that
 * handles the kind. The shapes are separate members of one union rather than one
 * loose record, so a handler cannot read a field its kind does not set.
 */
export type VmdCommandEffect =
    /** A view state the page owns: `display style`, `projection`, `axes`, … */
    | { kind: 'view'; view: VmdViewChange }
    /** A camera move: `scale by`, `rotate`, `translate by`, `reset view`. */
    | { kind: 'camera'; camera: VmdCameraChange }
    /** A representation table the page applies over the molecule on screen. */
    | { kind: 'reps'; reps: VmdRepChange }
    /** A frame to go to: a 0-based index, or a step relative to the one on screen. */
    | { kind: 'frame'; frame: number | { step: number } }
    /** A molecule to switch to (0-based). */
    | { kind: 'molecule'; molecule: number }
    /** Molecules a `mol delete` line removes, and how many are left. */
    | { kind: 'moleculeDelete'; molecules: VmdMoleculeDelete }
    /** Atoms the page should select. */
    | { kind: 'select'; indices: number[] | null; expression: string; warning: string | null }
    /** A scalar colouring of the whole structure. */
    | { kind: 'scalar'; scalar: VmdScalarChange }
    /** The help request; the page answers it from the table above. */
    | { kind: 'help'; word: string }
    /** Nothing to apply: the answer is the message alone. */
    | { kind: 'none' };

/** The answer to one line of input. */
export interface VmdCommandResult {
    /** The line as the user typed it, trimmed. */
    command: string;
    /** Whether the command was understood and can be applied. */
    ok: boolean;
    /**
     * What to say: a short confirmation for a command that worked, or the
     * reason it did not. Always present for a non-empty command, and always a
     * full sentence, because it is the port's only feedback.
     */
    message: string;
    /** What the page has to do, when the command changes something. */
    effect: VmdCommandEffect;
    /** What the command needs that the viewer could not resolve (a selection
     *  keyword it does not read, a style it substitutes). */
    warnings?: string[];
}

// ================================================================ the parser ===

/** Raised for a command this module refuses; the message is user-facing. */
class CommandError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CommandError';
    }
}

/**
 * The viewer's own display styles, by every name a person might type for them.
 *
 * `display style` is the port's spelling of the View card's picker, so it takes
 * the reference renderer's style names and maps them onto the styles this
 * viewer really draws. A name that maps to nothing is refused rather than
 * silently drawn as ball-and-stick.
 *
 * The map has exactly one entry per `DISPLAY_STYLES` key in the page
 * (`ball`, `spacefill`, `stick`, `polyhedra`). The viewer has no wireframe
 * style, so `Lines`/`Points` — which have no equivalent either — are *not*
 * mapped: the previous `lines` value was accepted here and then dropped by
 * `setDisplayStyle`, which checks the key against the page's own table. A
 * command that answers "display style Lines" and changes nothing is exactly the
 * silent no-op the port must not produce, so those two names are refused with
 * the style the reader probably meant.
 */
const VIEW_STYLES: { [name: string]: string } = {
    vdw: 'spacefill',
    spacefill: 'spacefill',
    cpk: 'ball',
    'ball-and-stick': 'ball',
    ballandstick: 'ball',
    ball: 'ball',
    licorice: 'stick',
    stick: 'stick',
    polyhedra: 'polyhedra'
};

/**
 * The style names this viewer cannot draw, and the one that stands in for each.
 *
 * A name here is answered rather than refused: the request is understood, so
 * "I do not draw Lines, use Stick" is more useful than "not a style". The
 * substitution is reported as a warning, the way a script's own unimplemented
 * style is.
 */
const SUBSTITUTED_VIEW_STYLES: { [name: string]: string } = {
    lines: 'stick',
    line: 'stick',
    wireframe: 'stick',
    points: 'stick'
};

/**
 * A number out of a token, or a refusal naming the token.
 *
 * `parseFloat` alone would accept `1.5abc` as 1.5; the whole token has to be a
 * number, because every number in this language is one a person typed and a
 * half-read token is a typo, not a value.
 */
function number(token: string | undefined, what: string): number {
    if (token === undefined || token === '') {
        throw new CommandError('expected a number for ' + what);
    }
    const v = Number(token);
    if (!isFinite(v)) {
        throw new CommandError('"' + token + '" is not a number, which ' + what + ' needs');
    }
    return v;
}

/** An on/off token, in every spelling the reference renderer accepts. */
function toggle(token: string | undefined, what: string): boolean {
    const t = (token || '').toLowerCase();
    if (t === 'on' || t === '1' || t === 'yes' || t === 'true' || t === 'up') return true;
    if (t === 'off' || t === '0' || t === 'no' || t === 'false' || t === 'down') return false;
    throw new CommandError('"' + (token || '') + '" is not on or off, which ' + what + ' needs');
}

/** One word of a command, and whether it was written as a `{…}` group. */
interface Word {
    /** The word with its delimiters removed. */
    text: string;
    /**
     * True for a `{…}` group. Braces are *grouping*, not quoting: they keep the
     * expression inside them together, which is what makes
     * `select {element C} and {element O}` mean the intersection of the two
     * groups instead of one flat line. A quoted `"…"` name is not a group — it
     * only keeps its spaces.
     */
    group: boolean;
}

/**
 * The words of one command, honouring `{…}` and `"…"` grouping.
 *
 * A group is closed by the brace that matches the one it opened on, so a
 * selection that nests braces (`{same residue as {element O}}`) is one word and
 * not two. Backslash escapes the next character, as it does in a Tcl script the
 * line is copied from. An unterminated group is the whole rest of the line: the
 * command is refused by the case that reads it, with a message about the value
 * rather than about the quoting.
 */
function splitWords(line: string): Word[] {
    const out: Word[] = [];
    let i = 0;
    while (i < line.length) {
        const ch = line[i];
        if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { i++; continue; }
        if (ch === '{' || ch === '"') {
            // Braces nest, quotes do not: `{a {b} c}` is one group, while `"a b"`
            // ends at the first closing quote (there is no `""` escaping in this
            // language). Scanning for a matching close by brace depth alone
            // would never terminate on a quote, because its opening and closing
            // characters are the same.
            let end = -1;
            if (ch === '"') {
                for (let j = i + 1; j < line.length; j++) {
                    if (line[j] === '\\' && j + 1 < line.length) { j++; continue; }
                    if (line[j] === '"') { end = j; break; }
                }
            } else {
                let depth = 0;
                for (let j = i; j < line.length; j++) {
                    const c = line[j];
                    if (c === '\\' && j + 1 < line.length) { j++; continue; }
                    if (c === '{') depth++;
                    else if (c === '}') { depth--; if (depth === 0) { end = j; break; } }
                }
            }
            if (end < 0) {
                out.push({ text: line.slice(i + 1).trim(), group: ch === '{' });
                break;
            }
            out.push({ text: line.slice(i + 1, end).trim(), group: ch === '{' });
            i = end + 1;
            continue;
        }
        let j = i;
        let buf = '';
        while (j < line.length && !/\s/.test(line[j])) { buf += line[j]; j++; }
        out.push({ text: buf, group: false });
        i = j;
    }
    return out;
}

/** The text of every word, for the cases that read single scalar arguments. */
function words(line: string): string[] {
    return splitWords(line).map(function (w) { return w.text; });
}

/**
 * The rest of a command as one selection expression.
 *
 * A `{…}` group keeps its meaning by becoming a parenthesised one: the
 * selection grammar has parentheses and precedence but no braces, so dropping
 * the braces (as the port used to) turned `{a} and {b}` into `a and b` — a
 * narrower selection than the one that was written — and turned
 * `{a or b} and c` into `a or b and c`, which `and` binds tighter than, i.e.
 * the opposite precedence. The conversion is exactly the grammar's own.
 */
function asExpression(list: Word[], from: number): string {
    const parts: string[] = [];
    for (let i = from; i < list.length; i++) {
        const w = list[i];
        if (w.text === '') continue;
        parts.push(w.group ? '(' + w.text + ')' : w.text);
    }
    return parts.join(' ').trim();
}

/** Three decimals, without a trailing `.000`. */
function round3(v: number): string {
    return String(Math.round(v * 1000) / 1000);
}

// ============================================================ the interpreter ===

/** What the interpreter needs to know about the structure on screen. */
export interface VmdCommandContext {
    /** The atoms the selections resolve against. */
    atoms: CommandAtom[];
    /** The bonds the representations' drawing is resolved against. */
    bonds?: CommandBond[];
    /** The molecule's representations, when the document is a VMD script. */
    reps?: VmdRep[];
    /** The state the next `mol addrep` copies, as the previous commands set it. */
    defaults?: VmdRep;
    /** How many molecules the document has (1 for anything but a script). */
    molecules: number;
    /** The molecule on screen, 0-based. */
    molecule: number;
    /** The frame on screen (0-based) and how many there are. */
    frame: number;
    frames: number;
    /** Whether the document is a VMD script at all. */
    isScript: boolean;
    /** The colour-scale method the document states, for a scalar ramp. */
    colorScaleMethod?: string;
}

/** A fresh rep, at the reference renderer's own defaults. */
function newRep(): VmdRep {
    return { style: 'Lines', styleArgs: [], colorMode: 'Name', selection: 'all', material: 'Opaque' };
}

/** A rep, copied so a command never edits the caller's record. */
function copyRep(rep: VmdRep): VmdRep {
    const copy: VmdRep = {
        style: rep.style,
        styleArgs: rep.styleArgs ? rep.styleArgs.slice() : [],
        colorMode: rep.colorMode,
        selection: rep.selection,
        material: rep.material
    };
    if (rep.colorArg !== undefined) copy.colorArg = rep.colorArg;
    if (rep.scaleMin !== undefined) copy.scaleMin = rep.scaleMin;
    if (rep.scaleMax !== undefined) copy.scaleMax = rep.scaleMax;
    if (rep.hidden === true) copy.hidden = true;
    return copy;
}

/** A rep's numeric style arguments, in the order they were written. */
function styleArgsOf(tokens: string[], from: number): number[] {
    const out: number[] = [];
    for (let i = from; i < tokens.length; i++) {
        const v = Number(tokens[i]);
        if (isFinite(v)) out.push(v);
    }
    return out;
}

/** The colour mode a `mol color`/`mol modcolor` command states. */
function colorModeOf(tokens: string[], from: number): { mode: string; arg?: number } {
    const raw = tokens[from] || '';
    if (raw === '') throw new CommandError('expected a colour mode (Name, Element, ColorID, Beta …)');
    const lower = raw.toLowerCase();
    // `ColorID` (and the reference renderer's `colorid`) take a palette index.
    // `ColorID <n>` alone takes a palette index. `index` is *not* an alias for
    // it: the reference renderer's `mol color Index` is a scalar mode (atom
    // ordinal → ramp, see makeColorResolver), and reading it as "palette entry
    // 0" would paint the whole molecule one flat colour instead of a ramp.
    if (lower === 'colorid') {
        const id = number(tokens[from + 1], 'ColorID');
        if (id < 0 || id >= VMD_COLOR_IDS.length) {
            throw new CommandError('ColorID ' + id + ' is outside the palette (0-' +
                (VMD_COLOR_IDS.length - 1) + ')');
        }
        return { mode: 'ColorID', arg: Math.round(id) };
    }
    // `mol color Position <axis>`: the axis is 0/1/2 (X/Y/Z), which is what the
    // resolver reads out of `colorArg`.
    if (lower === 'position') {
        const written = (tokens[from + 1] || '').trim();
        if (written === '') return { mode: 'Position', arg: 0 };
        const axis = axisIndex(written);
        return { mode: 'Position', arg: axis };
    }
    // Exactly the modes `makeColorResolver` implements. A mode it does not
    // implement is refused here rather than accepted and then drawn with
    // element colours: this port is a request, and a request answered "yes"
    // that changes nothing is worse than one answered "no".
    const known: { [name: string]: string } = {
        name: 'Name', element: 'Element', beta: 'Beta', occupancy: 'Occupancy',
        index: 'Index', mass: 'Mass'
    };
    const mode = known[lower];
    if (!mode) {
        throw new CommandError('"' + raw + '" is not a colour mode this port reads (Name, Element, ' +
            'ColorID, Beta, Occupancy, Index, Mass, Position)');
    }
    return { mode: mode };
}

/**
 * The axis a `mol color Position` argument names: `0`/`X`, `1`/`Y`, `2`/`Z`.
 *
 * Anything else is refused rather than defaulted, for the same reason a wrong
 * rep number is: silently colouring by X when the reader wrote something else
 * shows a ramp that is not the one they asked for.
 */
function axisIndex(token: string): number {
    const t = token.trim().toLowerCase();
    if (t === '0' || t === 'x') return 0;
    if (t === '1' || t === 'y') return 1;
    if (t === '2' || t === 'z') return 2;
    throw new CommandError('"' + token + '" is not an axis: `mol color Position` takes X, Y or Z ' +
        '(or 0, 1, 2)');
}

/** The material a `mol material`/`mol modmaterial` command states. */
function materialOf(token: string | undefined): string {
    const raw = (token || '').trim();
    if (raw === '') throw new CommandError('expected a material name (Opaque, Transparent, Glass)');
    // The reference renderer's own spellings are capitalised; the resolver
    // compares case-insensitively, so the name is only tidied here.
    const known: { [lower: string]: string } = {
        opaque: 'Opaque', transparent: 'Transparent', glass: 'Glass', edgyglass: 'EdgyGlass',
        glossy: 'Glossy', diffuse: 'Diffuse', aoshiny: 'AOShiny', aomatte: 'AOMatte',
        aoshrink: 'AOShrink', aoedgy: 'AOEdgy'
    };
    return known[raw.toLowerCase()] || raw;
}

/**
 * The rep index a `mol … <rep>` command names.
 *
 * The reference renderer numbers a molecule's reps from 0, in the order they
 * were added. A written rep number the molecule does not have is refused here
 * rather than silently clamped: `mol modstyle 4 top VDW` on a two-rep molecule is
 * a typo, and applying it to rep 1 would be worse than saying so.
 */
function repTarget(tokens: string[], ctx: VmdCommandContext, what: string): number {
    const written = number(tokens[2], 'the ' + what + ' representation number');
    if (written < 0) throw new CommandError('a representation number starts at 0, not ' + written);
    const index = Math.round(written);
    const reps = ctx.reps || [];
    if (index >= reps.length) {
        throw new CommandError('representation ' + index + ' does not exist: this molecule has ' +
            (reps.length === 0 ? 'none' : (reps.length === 1 ? '1 (0)' : '0-' + (reps.length - 1))));
    }
    return index;
}

/**
 * The argument that follows a rep number, past the optional molecule name.
 *
 * The reference renderer's own form is `mol modstyle <rep> <molid> <style>`, and
 * `<molid>` may be written `top` for "the molecule on screen" or omitted
 * entirely. Both spellings are accepted here, so `mol modstyle 0 top VDW` and
 * `mol modstyle 0 VDW` mean the same thing — which is what a person typing from
 * memory expects, and what a script's own `mol modstyle 0 top VDW` copies into
 * the box without an edit.
 */
function argAfterRep(tokens: string[], at: number): string | undefined {
    const candidate = tokens[at];
    if (candidate === undefined) return undefined;
    if (/^top$/i.test(candidate) || /^\d+$/.test(candidate)) return tokens[at + 1];
    return candidate;
}

/** The index of the argument that follows a rep number and its optional molecule. */
function argIndexAfterRep(tokens: string[], at: number): number {
    const candidate = tokens[at];
    if (candidate === undefined) return at;
    if (/^top$/i.test(candidate) || /^\d+$/.test(candidate)) return at + 1;
    return at;
}

/**
 * Turn one line of input into an effect the page applies.
 *
 * Every branch either produces a complete effect or throws a `CommandError`; the
 * entry point turns the throw into the message the port shows. Nothing here
 * touches the document, the page or any global: the interpreter is a pure
 * function of (line, context), which is what lets it be tested by feeding it
 * lines and comparing the effects.
 */
export function parseCommand(line: string, ctx: VmdCommandContext): VmdCommandResult {
    const raw = (line || '').replace(/^\uFEFF/, '').trim();
    if (raw === '') {
        return { command: '', ok: false, message: '', effect: { kind: 'none' } };
    }
    const parts = splitWords(raw);
    const tokens = parts.map(function (w) { return w.text; });
    const verb = (tokens[0] || '').toLowerCase();
    const done = function (
        message: string, effect: VmdCommandEffect, warnings?: string[]
    ): VmdCommandResult {
        const result: VmdCommandResult = { command: raw, ok: true, message: message, effect: effect };
        if (warnings && warnings.length > 0) result.warnings = warnings;
        return result;
    };

    try {
        // ------------------------------------------------------------ help ---
        if (verb === 'help' || verb === '?') {
            return done('', { kind: 'help', word: (tokens[1] || '').toLowerCase() });
        }

        // ------------------------------------------------------------ axes ---
        if (verb === 'axes') {
            if ((tokens[1] || '').toLowerCase() !== 'location') {
                throw new CommandError('axes takes one form here: `axes location <on|off>`');
            }
            const on = toggle(tokens[2], 'axes location');
            return done('axes ' + (on ? 'shown' : 'hidden'), { kind: 'view', view: { axes: on } });
        }

        // ----------------------------------------------------------- scale ---
        if (verb === 'scale') {
            if ((tokens[1] || '').toLowerCase() !== 'by') {
                throw new CommandError('scale takes one form here: `scale by <factor>`');
            }
            const factor = number(tokens[2], 'scale by');
            if (factor <= 0) throw new CommandError('scale by needs a factor above 0, not ' + factor);
            return done('camera distance x' + round3(factor), {
                kind: 'camera', camera: { scaleBy: factor }
            });
        }

        // ---------------------------------------------------------- rotate ---
        if (verb === 'rotate') {
            const axis = (tokens[1] || '').toLowerCase();
            if (axis !== 'x' && axis !== 'y' && axis !== 'z') {
                throw new CommandError('rotate takes one axis: x, y or z');
            }
            if ((tokens[2] || '').toLowerCase() !== 'by') {
                throw new CommandError('rotate takes one form here: `rotate <x|y|z> by <degrees>`');
            }
            const degrees = number(tokens[3], 'rotate by');
            return done('rotated ' + round3(degrees) + ' degrees about ' + axis, {
                kind: 'camera', camera: { rotate: { axis: axis as 'x' | 'y' | 'z', degrees: degrees } }
            });
        }

        // ------------------------------------------------------- translate ---
        if (verb === 'translate') {
            if ((tokens[1] || '').toLowerCase() !== 'by') {
                throw new CommandError('translate takes one form here: `translate by <dx> <dy>`');
            }
            const dx = number(tokens[2], 'translate by');
            const dy = number(tokens[3], 'translate by');
            return done('panned by ' + round3(dx) + ', ' + round3(dy), {
                kind: 'camera', camera: { translate: { dx: dx, dy: dy } }
            });
        }

        // ------------------------------------------------------------ reset ---
        if (verb === 'reset') {
            const what = (tokens[1] || '').toLowerCase();
            if (what !== 'view' && what !== '') {
                throw new CommandError('reset takes one form here: `reset view`');
            }
            return done('view reset', { kind: 'camera', camera: { reset: true } });
        }

        // ------------------------------------------------------------ frame ---
        if (verb === 'frame') {
            if (ctx.frames <= 1) {
                throw new CommandError('this structure has one frame: there is nothing to step through');
            }
            const token = tokens[1] || '';
            if (/^[+-]\d+$/.test(token)) {
                return done('stepped ' + token + ' frame(s)', {
                    kind: 'frame', frame: { step: parseInt(token, 10) }
                });
            }
            const n = number(token, 'frame');
            if (n < 1 || n > ctx.frames) {
                throw new CommandError('frame ' + n + ' is outside 1-' + ctx.frames);
            }
            return done('frame ' + Math.round(n), { kind: 'frame', frame: Math.round(n) - 1 });
        }

        // ----------------------------------------------------------- select ---
        if (verb === 'select') {
            // The expression keeps the meaning its braces give it (see
            // asExpression): a braced group is a clause of its own, so
            // `select {element C} and {element O}` is the intersection of the
            // two, not one flat line.
            const expression = asExpression(parts, 1);
            if (expression === '') throw new CommandError('select needs a selection expression');
            const resolved = resolveSelection(expression, selectionAtomsOf(ctx.atoms));
            const count = resolved.indices === null ? ctx.atoms.length : resolved.indices.length;
            return done(
                count === 0
                    ? 'the selection "' + expression + '" covers no atom of this structure'
                    : 'selected ' + count + ' atom' + (count === 1 ? '' : 's') +
                    ' (' + expression + ')',
                {
                    kind: 'select', indices: resolved.indices, expression: expression,
                    warning: resolved.warning
                },
                resolved.warning ? [resolved.warning] : undefined
            );
        }

        // ------------------------------------------------------------ color ---
        if (verb === 'color') {
            const sub = (tokens[1] || '').toLowerCase();
            // `color Display Background …` is a view state, not a scalar map.
            if (sub === 'display') {
                if ((tokens[2] || '').toLowerCase() !== 'background') {
                    throw new CommandError('color display takes one form here: ' +
                        '`color Display Background <name|#rrggbb|r g b>`');
                }
                const hex = backgroundOf(tokens, 3);
                return done('background ' + hex, { kind: 'view', view: { background: hex } });
            }
            let mode: 'Beta' | 'Occupancy';
            if (sub === 'beta') mode = 'Beta';
            else if (sub === 'occupancy') mode = 'Occupancy';
            else if (sub === 'scale') {
                throw new CommandError('color scale method is a script setting, not a port command: ' +
                    'the ramp follows the structure\'s own file');
            } else {
                throw new CommandError('color takes `color Beta` or `color Occupancy` here (a scalar ' +
                    'map), or `color Display Background …`');
            }
            const change: VmdScalarChange = { mode: mode };
            // `color Beta range <lo> <hi>`: the reference renderer has no such
            // form, but a reader who wants to fix the ends of the ramp has no
            // other way to say it, and the numbers are the only two it needs.
            if ((tokens[2] || '').toLowerCase() === 'range') {
                const lo = number(tokens[3], 'the low end of the range');
                const hi = number(tokens[4], 'the high end of the range');
                if (!(hi > lo)) throw new CommandError('the range needs a high end above its low end');
                change.min = lo;
                change.max = hi;
            }
            return done(mode + ' colouring' + (change.min !== undefined && change.max !== undefined
                ? ' over ' + round3(change.min) + ' to ' + round3(change.max) : ''), {
                kind: 'scalar', scalar: change
            });
        }

        // ---------------------------------------------------------- display ---
        if (verb === 'display') {
            const sub = (tokens[1] || '').toLowerCase();
            if (sub === 'projection') {
                const written = (tokens[2] || '').toLowerCase();
                if (written !== 'perspective' && written !== 'orthographic') {
                    throw new CommandError('display projection takes perspective or orthographic, not "' +
                        (tokens[2] || '') + '"');
                }
                return done(written + ' projection', {
                    kind: 'view', view: { projection: written as 'perspective' | 'orthographic' }
                });
            }
            if (sub === 'depthcueing' || sub === 'depthcue') {
                const third = (tokens[2] || '').toLowerCase();
                if (third === 'start' || third === 'end') {
                    const fraction = number(tokens[3], 'the depth cue ' + third);
                    if (fraction < 0 || fraction > 1) {
                        throw new CommandError('the depth cue ' + third + ' is a fraction of the view ' +
                            'distance, between 0 and 1, not ' + fraction);
                    }
                    const view: VmdViewChange = {};
                    if (third === 'start') view.depthCueStart = fraction;
                    else view.depthCueEnd = fraction;
                    return done('depth cue ' + third + ' ' + round3(fraction), { kind: 'view', view: view });
                }
                const on = toggle(tokens[2], 'display depthcueing');
                return done('depth cue ' + (on ? 'on' : 'off'), {
                    kind: 'view', view: { depthCue: on }
                });
            }
            if (sub === 'style') {
                const written = (tokens[2] || '').toLowerCase();
                const style = VIEW_STYLES[written];
                if (style) {
                    return done('display style ' + tokens[2], { kind: 'view', view: { style: style } });
                }
                // A name the viewer has no drawing for is *substituted*, not
                // accepted-and-dropped: the answer says which style is really
                // drawn, and the substitution is reported the way a script's
                // own unimplemented style is.
                const stand = SUBSTITUTED_VIEW_STYLES[written];
                if (stand) {
                    return done(
                        'display style ' + tokens[2] + ' is drawn as ' + stand,
                        { kind: 'view', view: { style: stand } },
                        ['this viewer has no "' + tokens[2].trim() + '" style: it is drawn as ' +
                            stand + ', which is the closest picture it builds']);
                }
                throw new CommandError('display style takes VDW, CPK, Licorice, Ball-and-Stick, ' +
                    'Lines or Points, not "' + (tokens[2] || '') + '"');
            }
            throw new CommandError('display takes projection, depthcueing or style here');
        }

        // -------------------------------------------------------------- mol ---
        if (verb === 'mol') {
            const sub = (tokens[1] || '').toLowerCase();
            // `mol <n>` on its own switches molecule.
            if (/^\d+$/.test(sub)) {
                const n = parseInt(sub, 10);
                if (n < 1 || n > ctx.molecules) {
                    throw new CommandError('molecule ' + n + ' is outside 1-' + ctx.molecules);
                }
                return done('molecule ' + n, { kind: 'molecule', molecule: n - 1 });
            }
            if (sub === '') {
                throw new CommandError('mol needs a sub-command: representation, color, selection, ' +
                    'material, addrep, delrep, modstyle, modcolor, modselect, modmaterial, showrep, ' +
                    'or `mol <n>` to switch molecule');
            }
            if (!ctx.isScript) {
                throw new CommandError('`mol ' + sub + '` needs a VMD script: this document is a ' +
                    'structure file, so it has no script representations to change. ' +
                    '`display style` changes how it is drawn');
            }
            return molCommand(sub, tokens, parts, ctx, done);
        }

        // ----------------------------------------------------------- unknown ---
        throw new CommandError('"' + (tokens[0] || '') + '" is not a command this port reads. ' +
            'Type `help` for the list (' + knownVerbs().join(', ') + ')');
    } catch (e) {
        const message = e instanceof CommandError
            ? e.message
            : 'the command could not be read: ' + (e instanceof Error ? e.message : String(e));
        return { command: raw, ok: false, message: message, effect: { kind: 'none' } };
    }
}

/** `mol <sub> …`, the representation commands. */
function molCommand(
    sub: string,
    tokens: string[],
    parts: Word[],
    ctx: VmdCommandContext,
    done: (message: string, effect: VmdCommandEffect, warnings?: string[]) => VmdCommandResult
): VmdCommandResult {
    // The state `mol representation/color/selection/material` sets, starting
    // from the molecule's current defaults (which the host seeds from the last
    // rep the script resolved, or from the renderer's own defaults).
    const pending = function (): VmdRep {
        return ctx.defaults ? copyRep(ctx.defaults) : newRep();
    };

    if (sub === 'representation') {
        const style = tokens[2];
        if (!style) throw new CommandError('mol representation needs a style (Lines, VDW, CPK …)');
        const rep = pending();
        rep.style = style;
        rep.styleArgs = styleArgsOf(tokens, 3);
        return done('new representations will be ' + describeRep(rep), { kind: 'none' });
    }
    if (sub === 'color') {
        const colour = colorModeOf(tokens, 2);
        const rep = pending();
        rep.colorMode = colour.mode;
        if (colour.arg !== undefined) rep.colorArg = colour.arg;
        else delete rep.colorArg;
        return done('new representations will be coloured by ' + describeColor(rep), { kind: 'none' });
    }
    if (sub === 'selection') {
        const expression = asExpression(parts, 2);
        if (expression === '') throw new CommandError('mol selection needs a selection expression');
        const resolved = resolveSelection(expression, selectionAtomsOf(ctx.atoms));
        const rep = pending();
        rep.selection = expression;
        const n = resolved.indices === null ? ctx.atoms.length : resolved.indices.length;
        return done('new representations will draw ' + n + ' atom' + (n === 1 ? '' : 's') +
            ' (' + expression + ')', { kind: 'none' },
            resolved.warning ? [resolved.warning] : undefined);
    }
    if (sub === 'material') {
        const rep = pending();
        rep.material = materialOf(tokens[2]);
        return done('new representations will use ' + rep.material, { kind: 'none' });
    }
    if (sub === 'addrep') {
        // The rep the port adds is built from the state the four commands above
        // set, which the host tracks as the molecule's pending rep.
        const rep = pending();
        const resolved = resolveSelection(rep.selection || 'all', selectionAtomsOf(ctx.atoms));
        if (resolved.indices !== null && resolved.indices.length === 0) {
            throw new CommandError('the selection "' + (rep.selection || 'all') + '" covers no atom of ' +
                'this molecule: the representation would draw nothing');
        }
        return done('added ' + describeRep(rep), { kind: 'reps', reps: { added: rep } });
    }
    if (sub === 'delrep') {
        const index = repTarget(tokens, ctx, 'delrep');
        return done('deleted representation ' + index, {
            kind: 'reps', reps: { removed: [index] }
        });
    }
    if (sub === 'delete') {
        return deleteMolecule(tokens, ctx, done);
    }
    if (sub === 'showrep') {
        const index = repTarget(tokens, ctx, 'showrep');
        const state = argAfterRep(tokens, 3);
        if (state === undefined) {
            throw new CommandError('mol showrep needs on or off: `mol showrep <rep> [top] <on|off>`');
        }
        const on = toggle(state, 'mol showrep');
        return done('representation ' + index + (on ? ' shown' : ' hidden'), {
            kind: 'reps', reps: { changed: [{ index: index, hidden: !on }] }
        });
    }
    if (sub === 'modstyle' || sub === 'modcolor' || sub === 'modselect' || sub === 'modmaterial') {
        const index = repTarget(tokens, ctx, sub);
        const existing = (ctx.reps || [])[index];
        const rep = copyRep(existing || newRep());
        // The value follows the optional molecule argument (`top` or a number),
        // so `mol modstyle 0 top VDW` and `mol modstyle 0 VDW` are one command.
        const at = argIndexAfterRep(tokens, 3);
        if (sub === 'modstyle') {
            const style = tokens[at];
            if (!style) throw new CommandError('mol modstyle needs a style');
            rep.style = style;
            rep.styleArgs = styleArgsOf(tokens, at + 1);
            return done('representation ' + index + ' is now ' + describeRep(rep), {
                kind: 'reps', reps: { changed: [{ index: index, rep: rep }] }
            });
        }
        if (sub === 'modcolor') {
            const colour = colorModeOf(tokens, at);
            rep.colorMode = colour.mode;
            if (colour.arg !== undefined) rep.colorArg = colour.arg;
            else delete rep.colorArg;
            return done('representation ' + index + ' is now ' + describeRep(rep), {
                kind: 'reps', reps: { changed: [{ index: index, rep: rep }] }
            });
        }
        if (sub === 'modmaterial') {
            rep.material = materialOf(tokens[at]);
            return done('representation ' + index + ' is now ' + describeRep(rep), {
                kind: 'reps', reps: { changed: [{ index: index, rep: rep }] }
            });
        }
        const expression = asExpression(parts, at);
        if (expression === '') throw new CommandError('mol modselect needs a selection expression');
        const resolved = resolveSelection(expression, selectionAtomsOf(ctx.atoms));
        if (resolved.indices !== null && resolved.indices.length === 0) {
            throw new CommandError('the selection "' + expression + '" covers no atom of this ' +
                'molecule: the representation would draw nothing');
        }
        rep.selection = expression;
        return done('representation ' + index + ' draws ' + expression, {
            kind: 'reps', reps: { changed: [{ index: index, rep: rep }] }
        }, resolved.warning ? [resolved.warning] : undefined);
    }
    throw new CommandError('mol ' + sub + ' is not a representation command this port reads');
}

/**
 * `mol delete <molecule|top|all>`, the one command that removes what the
 * viewer is showing rather than changing how it is drawn.
 *
 * The reference renderer's own form names a molecule id; the port is addressed
 * from the selector's own numbering (1-based, the numbers the molecule list
 * writes beside each row), so `mol delete 2` is the molecule the list calls 2,
 * and `top` is "the molecule on screen". Both are accepted because a script
 * pasted into the box writes the renderer's id form while a reader looking at
 * the list types what they see.
 *
 * Two refusals are deliberate rather than incidental:
 *
 *   * the last molecule cannot be deleted. A viewer with no structure has
 *     nothing to draw, nothing to save and no page state that describes it, and
 *     this port cannot load one back (`mol new` is not a port command). Saying
 *     so is honest; an empty picture would look like a crash.
 *   * `all` is refused for the same reason, and the message names the reason,
 *     so a script that ends with `mol delete all` is answered rather than
 *     half-applied.
 *
 * A number past the end is a typo and refused, exactly as a rep number is: the
 * message names the range the document really has.
 */
function deleteMolecule(
    tokens: string[],
    ctx: VmdCommandContext,
    done: (message: string, effect: VmdCommandEffect, warnings?: string[]) => VmdCommandResult
): VmdCommandResult {
    const token = (tokens[2] || '').trim();
    const written = token.toLowerCase();
    if (written === '') {
        throw new CommandError(ctx.molecules <= 1
            ? 'this document has one molecule, so there is nothing to delete'
            : 'mol delete needs a molecule: `mol delete <n>` (1-' + ctx.molecules + ') or `mol delete top`');
    }
    if (written === 'all') {
        throw new CommandError('mol delete all would leave no molecule to draw: this port cannot load ' +
            'a structure back, so at least one must stay. Delete the others one at a time');
    }
    let index: number;
    if (written === 'top') {
        index = ctx.molecule;
    } else {
        const n = Number(token);
        if (!isFinite(n)) {
            throw new CommandError('"' + token + '" is not a molecule: give a number 1-' +
                ctx.molecules + ', `top`, or `all`');
        }
        if (n < 1 || n > ctx.molecules) {
            throw new CommandError('molecule ' + n + ' is outside 1-' + ctx.molecules);
        }
        index = Math.round(n) - 1;
    }
    const remaining = ctx.molecules - 1;
    if (remaining < 1) {
        throw new CommandError('molecule ' + (index + 1) + ' is the only one: deleting it would leave ' +
            'nothing to draw, and this port cannot load a structure back');
    }
    // The survivors, in the numbering they have now, and a suggestion of which
    // one to show: the entry after the deleted one, or the last one when the
    // deletion was the end of the list. The host overrides `molecule` with the
    // molecule that is really on screen — a deletion elsewhere must not move the
    // picture — so this is only the answer for a caller that has no view state.
    const surviving: number[] = [];
    for (let i = 0; i < ctx.molecules; i++) if (i !== index) surviving.push(i);
    const shown = index < surviving.length ? index : surviving.length - 1;
    return done('deleted molecule ' + (index + 1) + ' (' + remaining + ' left)', {
        kind: 'moleculeDelete',
        molecules: {
            molecules: [index], surviving: surviving,
            remaining: remaining, molecule: shown
        }
    });
}

/**
 * A molecule list with some entries removed, in place.
 *
 * `change.surviving` names the entries in the numbering the list has *now*, so
 * the caller states what it keeps rather than what it drops: an entry the list
 * does not have is ignored instead of taking the caller down, and the removals
 * are applied from the highest position down so each splice cannot renumber a
 * later one.
 *
 * Returns the removed positions, for a caller that has to say what happened.
 */
export function applyMoleculeDelete<T>(list: T[], change: VmdMoleculeDelete): {
    removed: number[];
} {
    const removed: number[] = [];
    if (!change.surviving) {
        for (const idx of change.molecules || []) {
            if (idx >= 0 && idx < list.length && removed.indexOf(idx) < 0) removed.push(idx);
        }
    } else {
        for (let i = 0; i < list.length; i++) {
            if (change.surviving.indexOf(i) < 0) removed.push(i);
        }
    }
    removed.sort(function (a, b) { return b - a; });
    for (const idx of removed) list.splice(idx, 1);
    return { removed: removed };
}

/**
 * A background colour from `color Display Background …`.
 *
 * The reference renderer accepts a palette name, the viewer's own card accepts a
 * hex colour, and the renderer also takes three 0-1 channels; all three are
 * accepted here. The answer is always a `#RRGGBB` string, which is what the
 * page's background state is.
 */
function backgroundOf(tokens: string[], from: number): string {
    const first = tokens[from];
    if (first === undefined || first === '') {
        throw new CommandError('color Display Background needs a colour (a name, #rrggbb, or r g b)');
    }
    // A hex colour: the form the View card's own picker writes.
    if (/^#[0-9a-f]{6}$/i.test(first)) return first.toUpperCase();
    if (/^#[0-9a-f]{3}$/i.test(first)) {
        return ('#' + first[1] + first[1] + first[2] + first[2] + first[3] + first[3]).toUpperCase();
    }
    // Three channels: `color Display Background 1.0 0.5 0.0`.
    if (tokens.length >= from + 3) {
        const r = Number(tokens[from]), g = Number(tokens[from + 1]), b = Number(tokens[from + 2]);
        if (isFinite(r) && isFinite(g) && isFinite(b)) {
            return '#' + channel(r) + channel(g) + channel(b);
        }
    }
    // A palette name, from the reference renderer's own table.
    const named = BACKGROUND_NAMES[first.toLowerCase()];
    if (named) return named;
    throw new CommandError('"' + first + '" is not a background colour this port reads: give a ' +
        'palette name (black, white, grey, blue …), #rrggbb, or three 0-1 channels');
}

/** The palette names a background can be written with, as hex. */
const BACKGROUND_NAMES: { [name: string]: string } = {
    black: '#000000', white: '#FFFFFF', grey: '#808080', gray: '#808080',
    blue: '#0000FF', red: '#FF0000', green: '#00FF00', yellow: '#FFFF00',
    orange: '#FF8000', purple: '#A600A6', cyan: '#40BFBF', pink: '#FF9999',
    silver: '#999999', tan: '#808033', lime: '#80E666', mauve: '#E666B3',
    ochre: '#CC7722', iceblue: '#5F9EA0'
};

/** One 0-1 colour channel as two hex digits. */
function channel(v: number): string {
    const n = Math.max(0, Math.min(255, Math.round(v * 255)));
    const s = n.toString(16).toUpperCase();
    return s.length < 2 ? '0' + s : s;
}

/** A rep as one readable phrase: `CPK 0.70 0.30, coloured by Name, all atoms`. */
export function describeRep(rep: VmdRep): string {
    const args = (rep.styleArgs || []).map(function (v) {
        return String(Math.round(v * 1000) / 1000);
    });
    return rep.style + (args.length > 0 ? ' ' + args.join(' ') : '') +
        ', ' + describeColor(rep) + ', ' + (rep.selection || 'all') +
        (rep.material && rep.material !== 'Opaque' ? ', ' + rep.material : '');
}

/** A rep's colour mode as it is written: `ColorID 4`, `Name`, `Beta`. */
export function describeColor(rep: VmdRep): string {
    const mode = rep.colorMode || 'Name';
    if (rep.colorArg !== undefined && /^colorid$/i.test(mode)) return 'ColorID ' + rep.colorArg;
    return mode;
}

/** The atom fields a selection can read, from the structure's own atoms. */
export function selectionAtomsOf(atoms: CommandAtom[]): SelectionAtom[] {
    return atoms.map(function (a, i) {
        const item: SelectionAtom = { element: a.element, x: a.x, y: a.y, z: a.z, index: i };
        if (a.atomName !== undefined) item.atomName = a.atomName;
        if (a.resName !== undefined) item.resName = a.resName;
        if (typeof a.resSeq === 'number') item.resSeq = a.resSeq;
        if (a.chain !== undefined) item.chain = a.chain;
        if (a.segName !== undefined) item.segName = a.segName;
        if (typeof a.beta === 'number') item.beta = a.beta;
        if (typeof a.occupancy === 'number') item.occupancy = a.occupancy;
        return item;
    });
}

/**
 * How many atoms a selection expression covers, and which ones when it is a
 * proper subset: exactly what the payload's own `atoms`/`indices` pair states.
 *
 * A rep the port changed has to be answered with the same two fields the script
 * reader's payload carries, because the Reps card prints the count and its row
 * highlights the indices. Resolving it here — once, with the one resolver — is
 * what keeps a rep added by `mol addrep` reading like the same rep in a script.
 */
export function repAtomCoverage(selection: string, atoms: CommandAtom[]): {
    atoms: number; indices?: number[];
} {
    const list = selectionAtomsOf(atoms);
    const resolved = resolveSelection(selection || 'all', list);
    if (resolved.indices === null) return { atoms: atoms.length };
    const out: { atoms: number; indices?: number[] } = { atoms: resolved.indices.length };
    if (resolved.indices.length !== atoms.length) out.indices = resolved.indices.slice();
    return out;
}

// ============================================================ applying a rep ===

/**
 * Apply one representation change to a molecule's rep list, in place.
 *
 * The list is mutated as the reference renderer's own `mol` commands would:
 * `delrep` renumbers what follows it, `addrep` appends, and a
 * `modstyle`/`modcolor`/`modselect`/`modmaterial` replaces the one rep it names.
 * Returns what happened, so a caller that has to redraw can say why.
 */
export function applyRepChange(reps: VmdRep[], change: VmdRepChange): {
    added: number; changed: number[]; removed: number[];
} {
    const result = { added: -1, changed: [] as number[], removed: [] as number[] };
    if (change.removed) {
        // Descending order, so each splice is the last index first and no
        // earlier removal renumbers a later one.
        const sorted = change.removed.slice().sort(function (a, b) { return b - a; });
        for (const idx of sorted) {
            if (idx >= 0 && idx < reps.length) {
                reps.splice(idx, 1);
                result.removed.push(idx);
            }
        }
    }
    if (change.changed) {
        for (const entry of change.changed) {
            const target = reps[entry.index];
            if (!target) continue;
            if (entry.rep) {
                target.style = entry.rep.style;
                target.styleArgs = entry.rep.styleArgs ? entry.rep.styleArgs.slice() : [];
                target.colorMode = entry.rep.colorMode;
                target.selection = entry.rep.selection;
                target.material = entry.rep.material;
                if (entry.rep.colorArg !== undefined) target.colorArg = entry.rep.colorArg;
                else delete target.colorArg;
                if (entry.rep.scaleMin !== undefined) target.scaleMin = entry.rep.scaleMin;
                if (entry.rep.scaleMax !== undefined) target.scaleMax = entry.rep.scaleMax;
            }
            if (entry.hidden !== undefined) {
                if (entry.hidden) target.hidden = true;
                else delete target.hidden;
            }
            result.changed.push(entry.index);
        }
    }
    if (change.added) {
        reps.push(copyRep(change.added));
        result.added = reps.length - 1;
    }
    return result;
}

/** The drawing properties a rep list resolves to, per atom and per bond. */
export interface VmdRepDraw {
    /** Per atom: the sphere scale as a multiplier (0 = not drawn by any rep). */
    atomScales: number[];
    /** Per atom: the resolved colour, or null for "keep the element colour". */
    atomColors: (string | null)[];
    /** Per atom: an absolute sphere radius in Angstrom (a VDW rep), or null. */
    atomRadii: (number | null)[];
    /** Per atom: the CPK flag (the View card's slider multiplies its ball). */
    atomCpk: boolean[];
    /** Per atom: the material's opacity, or null for opaque. */
    atomOpacity: (number | null)[];
    /**
     * Per atom: the translucent shell a material stack draws around the ball,
     * or null. It travels with the rest of the drawing because a rep command
     * can add or remove one, exactly as the script's own list can.
     */
    atomShell: (VmdShellDraw | null)[];
    /** Per bond: the cylinder radius in Angstrom, or null for the viewer's own. */
    bondRadii: (number | null)[];
    /** Per bond: the material's opacity, or null for opaque. */
    bondOpacity: (number | null)[];
    /** The scalar ramp the picture uses, when a rep colours from a scalar. */
    legend: VmdScalarLegend | null;
    /** What the resolution had to substitute, as the panel reports it. */
    warnings: VmdWarning[];
}

/** The shell payload the page draws around an atom's own ball. */
export interface VmdShellDraw {
    opacity: number;
    color: string;
    scale?: number;
    radius?: number;
}

/**
 * The parts of a script's own state a rep list is resolved against, beyond the
 * reps themselves: the colour-scale method and the `color change rgb` overrides.
 */
export interface VmdSceneState {
    colorScaleMethod?: string;
    colorOverrides?: { [id: number]: string };
}

/** One rep of the payload the page holds. */
export interface VmdRepPayload {
    style: string;
    styleArgs: number[];
    colorMode: string;
    material: string;
    selection: string;
    atoms: number;
    colorArg?: number;
    scaleMin?: number;
    scaleMax?: number;
    hidden?: boolean;
    indices?: number[];
}

/**
 * The answer to a representation command: the rep list it produces, and the
 * drawing properties that list resolves to.
 *
 * Both travel because the page needs both: the list is what the representation
 * card shows, and the drawing is what the spheres and sticks become. Resolving
 * it host-side is what makes a port command mean the same thing as the same
 * line in a script.
 */
export interface VmdRepsApplied {
    kind: 'reps';
    /** The molecule's whole rep list, after the command. */
    reps: VmdRepPayload[];
    /** The drawing those reps describe, per atom and per bond. */
    draw: VmdRepDraw;
    /** Which molecule the list belongs to (0-based). */
    molecule: number;
}

/**
 * The fields a `mol representation/color/selection/material` line sets.
 *
 * Only the fields the line *names* are present, so a caller can layer several
 * of these lines on top of each other — that is exactly how the reference
 * renderer builds the recipe the next `mol addrep` copies. Reading the same line
 * here and in the interpreter means the pending state and the answer cannot
 * describe two different reps, which is what a second hand-rolled tokenizer
 * (`split(/\s+/)`, no braces, no quotes) did: it stored `element C}` for a
 * braced selection and kept the quotes of a quoted material name.
 *
 * Returns undefined for a line that is not one of the four.
 */
export function pendingRepFromLine(line: string): Partial<VmdRep> | undefined {
    const parts = splitWords((line || '').replace(/^\uFEFF/, '').trim());
    const tokens = parts.map(function (w) { return w.text; });
    if ((tokens[0] || '').toLowerCase() !== 'mol') return undefined;
    const sub = (tokens[1] || '').toLowerCase();
    if (sub === 'representation') {
        const style = tokens[2];
        if (!style) return undefined;
        return { style: style, styleArgs: styleArgsOf(tokens, 3) };
    }
    if (sub === 'color') {
        if (!tokens[2]) return undefined;
        // The same table `mol color` itself uses, so a mode this port refuses is
        // never stored as the pending one either.
        let colour: { mode: string; arg?: number };
        try {
            colour = colorModeOf(tokens, 2);
        } catch (e) {
            return undefined;
        }
        const out: Partial<VmdRep> = { colorMode: colour.mode };
        if (colour.arg !== undefined) out.colorArg = colour.arg;
        return out;
    }
    if (sub === 'selection') {
        const expression = asExpression(parts, 2);
        if (expression === '') return undefined;
        return { selection: expression };
    }
    if (sub === 'material') {
        if (!tokens[2]) return undefined;
        return { material: materialOf(tokens[2]) };
    }
    return undefined;
}

/**
 * Resolve a rep list into the drawing properties the page applies.
 *
 * The port needs the same answer the script reader produces — an atom's sphere
 * size, its colour, a bond's radius — because a `mol modstyle` that only changed
 * the card's text would not change the picture. `resolveVmdScene` is that one
 * resolver, so this is a thin adapter over it rather than a second implementation
 * that could drift.
 *
 * `scene` carries the parts of the *script's* own state that colour a rep and
 * are not in the rep records: `color change rgb <id> <r> <g> <b>` overrides and
 * the colour-scale method. Leaving them out re-resolved every ColorID rep to the
 * palette's built-in colour, so the first `mol …` command in a script that
 * redefined a palette entry repainted the molecule in colours the file does not
 * name.
 */
export function resolveRepDraw(
    atoms: CommandAtom[], bonds: CommandBond[], reps: VmdRep[], scene?: VmdSceneState
): VmdRepDraw {
    const state = scene || {};
    const resolved = resolveVmdScene(
        atoms,
        bonds,
        { sourceFile: '', sourceType: '', label: '', reps: reps },
        {
            molecules: [],
            colorScaleMethod: state.colorScaleMethod || 'RGB',
            colorOverrides: state.colorOverrides
        }
    );
    return {
        atomScales: resolved.atomScales.map(function (v) { return v === null ? 0 : v; }),
        atomColors: resolved.atomColors.slice(),
        atomRadii: resolved.atomRadii.slice(),
        atomCpk: resolved.atomCpk.slice(),
        atomOpacity: resolved.atomOpacity.slice(),
        // The stacked "solid core inside a glass shell" picture is part of what
        // a rep list describes: a `mol modmaterial … Glass` that adds one, or a
        // `mol modstyle` that removes the inner rep, has to reach the page's
        // shells — and a shell left over from the script's own list has to be
        // cleared when no rep asks for it any more.
        atomShell: resolved.atomShell.slice(),
        bondRadii: resolved.bondRadii.slice(),
        bondOpacity: resolved.bondOpacity.slice(),
        legend: resolved.legend,
        warnings: resolved.warnings
    };
}

/** The colour the reference renderer gives a palette id, for a rep that uses one. */
export function repPaletteColor(colorId: number): string {
    return vmdColor(colorId);
}

/**
 * The van der Waals radius of an element, which a `VDW` rep's own arguments
 * multiply. Exported so the page's port can describe a size it is about to draw
 * without carrying a second table.
 */
export function elementVdwRadius(element: string): number {
    const r = VDW_RADII[element];
    return typeof r === 'number' && isFinite(r) ? r : DEFAULT_VDW_RADIUS;
}

/** The last rep of a script's first molecule, as the pending state's seed. */
export function defaultRepOf(scene: VmdScene | undefined): VmdRep | undefined {
    const molecule = scene && scene.molecules.length > 0 ? scene.molecules[0] : undefined;
    return molecule && molecule.reps.length > 0 ? molecule.reps[molecule.reps.length - 1] : undefined;
}
