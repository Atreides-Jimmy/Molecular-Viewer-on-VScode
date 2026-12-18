import {
    AtomGroup, VmdFrameFile, VmdMolecule, VmdRep, VmdScalarLegend, VmdScene,
    VmdWarning, VmdWarningKind
} from '../types';
import { atomicMassOf } from '../tools/periodicTable';
import {
    SelectionAtom, SelectionResult, resolveSelection as resolveSelectionExpression
} from './selectionExpression';

export { SelectionAtom, SelectionResult };

/**
 * Everything about the visualization files this toolchain produces: the VMD
 * TCL scripts that describe how a structure should be drawn, and the bare
 * coordinate files whose temperature-factor column carries the per-atom scalar
 * a visualization is made of.
 *
 * Three layers live here, in this order:
 *   1. the reference renderer's palettes and radii (colour ids, element
 *      colours, van der Waals radii, the RGB scalar gradient) — measured
 *      constants, nothing here needs the reference renderer installed;
 *   2. the resolution of a parsed script into drawing properties — which
 *      atoms and bonds a representation covers, in which colour, at which
 *      size, and which surface patches it asks for;
 *   3. the parsing of the script itself, and the recognition of a bare
 *      coordinate file that carries a scalar channel.
 */

/**
 * VMD's built-in colour table as used by `mol color ColorID <i>` (the index is
 * taken modulo 33). Entries 0-13, 16 and 17 are the measured RGB values of the
 * reference palette; the remaining indices keep the previously used colours,
 * which are close approximations rather than measurements.
 */
export const VMD_COLOR_IDS: string[] = [
    '#0000FF', // 0  blue
    '#FF0000', // 1  red
    '#595959', // 2  gray
    '#FF8000', // 3  orange
    '#FFFF00', // 4  yellow
    '#808033', // 5  tan
    '#999999', // 6  silver
    '#00FF00', // 7  green
    '#FFFFFF', // 8  white
    '#FF9999', // 9  pink
    '#40BFBF', // 10 cyan
    '#A600A6', // 11 purple
    '#80E666', // 12 lime
    '#E666B3', // 13 mauve
    '#CC7722', // 14
    '#5F9EA0', // 15
    '#000000', // 16 black
    '#E0F705', // 17 yellow2
    '#999900', // 18
    '#00CC00', // 19
    '#009900', // 20
    '#00CCCC', // 21
    '#009999', // 22
    '#0000CC', // 23
    '#000099', // 24
    '#CC00CC', // 25
    '#990099', // 26
    '#FF00FF', // 27
    '#CC0099', // 28
    '#CC0000', // 29
    '#990000', // 30
    '#CC6600', // 31
    '#996600'  // 32
];

/** Colour used for an index or element the palette does not know. */
export const VMD_FALLBACK_COLOR = '#FF1493';

/**
 * `mol color Name` / `mol color Element`: the colour the reference renderer
 * assigns to an element name. C and H are measured; the rest follow the
 * reference renderer's element colour names (alkali metals purple, alkaline
 * earths green, other metals silver, …). Elements missing here keep the
 * viewer's own element colour.
 */
export const VMD_NAME_COLORS: { [element: string]: string } = {
    H: '#FFFFFF', He: '#999999',
    Li: '#A600A6', Be: '#00FF00', B: '#FF9999', C: '#40BFBF', N: '#0000FF',
    O: '#FF0000', F: '#00FF00', Ne: '#999999',
    Na: '#A600A6', Mg: '#00FF00', Al: '#999999', Si: '#808033', P: '#808033',
    S: '#FFFF00', Cl: '#00FF00', Ar: '#999999',
    K: '#A600A6', Ca: '#00FF00', Sc: '#999999', Ti: '#999999', V: '#999999',
    Cr: '#999999', Mn: '#999999', Fe: '#FF8000', Co: '#FF8000', Ni: '#FF8000',
    Cu: '#FF8000', Zn: '#999999', Ga: '#999999', Ge: '#999999', As: '#00FF00',
    Se: '#FFFF00', Br: '#A62929', Kr: '#999999',
    Rb: '#A600A6', Sr: '#00FF00', Y: '#999999', Zr: '#999999', Nb: '#999999',
    Mo: '#999999', Ru: '#999999', Rh: '#999999', Pd: '#999999', Ag: '#999999',
    Cd: '#999999', In: '#999999', Sn: '#999999', Sb: '#999999', Te: '#FFFF00',
    I: '#A600A6', Xe: '#999999',
    Cs: '#A600A6', Ba: '#00FF00', La: '#999999', Ce: '#999999',
    Hf: '#999999', Ta: '#999999', W: '#999999', Re: '#999999', Os: '#999999',
    Ir: '#999999', Pt: '#999999', Au: '#FF8000', Hg: '#999999',
    Tl: '#999999', Pb: '#999999', Bi: '#999999', Th: '#999999', U: '#999999'
};

/**
 * van der Waals radii in Å, as reported by the reference renderer's per-atom
 * radius property. Used with the sphere scale of a CPK representation.
 */
export const VDW_RADII: { [element: string]: number } = {
    H: 1.00, He: 1.40, Li: 1.82, Be: 1.53, B: 1.92, C: 1.70, N: 1.55, O: 1.52,
    F: 1.47, Ne: 1.54, Na: 2.27, Mg: 1.73, Al: 1.84, Si: 2.10, P: 1.80,
    S: 1.80, Cl: 1.75, Ar: 1.88, K: 2.75, Ca: 2.31, Sc: 2.30, Ti: 2.15,
    V: 2.05, Cr: 2.05, Mn: 2.05, Fe: 2.05, Co: 2.00, Ni: 2.00, Cu: 2.00,
    Zn: 2.10, Ga: 1.87, Ge: 2.11, As: 1.85, Se: 1.90, Br: 1.85, Kr: 2.02,
    Rb: 3.03, Sr: 2.49, Y: 2.40, Zr: 2.30, Nb: 2.15, Mo: 2.10, Ru: 2.05,
    Rh: 2.00, Pd: 2.05, Ag: 2.10, Cd: 2.20, In: 2.20, Sn: 2.25, Sb: 2.20,
    Te: 2.06, I: 1.98, Xe: 2.16, Cs: 3.43, Ba: 2.68, La: 2.50, Ce: 2.48,
    Hf: 2.25, Ta: 2.20, W: 2.10, Re: 2.05, Os: 2.00, Ir: 2.00, Pt: 2.05,
    Au: 2.10, Hg: 2.05, Tl: 2.20, Pb: 2.30, Bi: 2.30, Th: 2.40, U: 2.30
};

export const DEFAULT_VDW_RADIUS = 1.50;

/**
 * `mol color Beta` gradient as the reference renderer actually renders it.
 * Not a plain red → green → blue ramp: the two passive channels sit on a
 * 15/255 floor and the active channel ramps at twice the nominal rate, so the
 * values here are what a rendered sphere really shows in the reference
 * renderer, not the nominal endpoints written into its colour scale.
 */
const GRADIENT_BASE = 15 / 255;
const GRADIENT_RATE = 2.0;

function toHex(channel: number): string {
    let v = Math.round(channel * 255);
    if (!isFinite(v)) v = 0;
    if (v < 0) v = 0;
    if (v > 255) v = 255;
    const s = v.toString(16).toUpperCase();
    return s.length < 2 ? '0' + s : s;
}

function clamp01(v: number): number {
    if (!isFinite(v)) return 0;
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Colour of a scalar on the reference renderer's RGB gradient, clamped to the
 * given range. A range that collapses to a single value paints everything with
 * the low end, which is what the reference renderer does.
 *
 * `method` is the script's `color scale method`: RGB (the default) and BGR are
 * the same ramp with the red and blue channels exchanged, which is exactly what
 * the reference renderer does for BGR. RYB and HSV interpolate along a
 * different path; `scaleMethodOf` reports them so `resolveVmdScene` can say the
 * ramp is drawn as RGB instead of silently drawing a different gradient.
 */
export function scalarColor(value: number, min: number, max: number, method?: string): string {
    let t: number;
    if (!isFinite(min) || !isFinite(max) || max === min) {
        t = 0;
    } else {
        t = (value - min) / (max - min);
        if (!isFinite(t)) t = 0;
        t = clamp01(t);
    }
    let r: number, g: number, b: number;
    if (t <= 0.5) {
        r = clamp01(GRADIENT_BASE + GRADIENT_RATE * (0.5 - t));
        g = clamp01(GRADIENT_BASE + GRADIENT_RATE * t);
        b = GRADIENT_BASE;
    } else {
        r = GRADIENT_BASE;
        g = clamp01(GRADIENT_BASE + GRADIENT_RATE * (1 - t));
        b = clamp01(GRADIENT_BASE + GRADIENT_RATE * (t - 0.5));
    }
    if (scaleMethodOf(method) === 'BGR') return '#' + toHex(b) + toHex(g) + toHex(r);
    return '#' + toHex(r) + toHex(g) + toHex(b);
}

/**
 * Which colour-scale method a `color scale method <name>` names.
 *
 * 'RGB' and 'BGR' are reproduced exactly; anything else ('RYB', 'HSV') is a
 * different interpolation this viewer does not implement, so it is reported as
 * 'OTHER' and drawn with the RGB ramp (with a warning) rather than drawn as if
 * it had been honoured.
 */
/**
 * The colour-scale method a script names, as the resolver reports it: 'RGB' and
 * 'BGR' are drawn exactly, anything else is drawn with the RGB ramp and said so.
 */
export type VmdScaleMethodDrawn = 'RGB' | 'BGR' | 'OTHER';

/** The colour-scale method a `color scale method <name>` names. */
function scaleMethodOf(name: string | undefined): VmdScaleMethodDrawn {
    const text = (name || '').trim().toUpperCase();
    if (text === '' || text === 'RGB') return 'RGB';
    if (text === 'BGR') return 'BGR';
    return 'OTHER';
}

/** Colour table entry for `mol color ColorID <id>`, honouring script overrides. */
export function vmdColor(colorId: number, scene?: VmdScene): string {
    let id = Math.floor(colorId);
    if (!isFinite(id)) id = 0;
    id = ((id % VMD_COLOR_IDS.length) + VMD_COLOR_IDS.length) % VMD_COLOR_IDS.length;
    if (scene && scene.colorOverrides && scene.colorOverrides[id]) {
        return scene.colorOverrides[id];
    }
    return VMD_COLOR_IDS[id] || VMD_FALLBACK_COLOR;
}

function normalizeElement(element: string): string {
    const e = (element || '').trim();
    if (!e) return 'C';
    return e.charAt(0).toUpperCase() + e.slice(1).toLowerCase();
}

/** Colour of an element under `mol color Name`, or null to keep the viewer's. */
export function vmdNameColor(element: string): string | null {
    return VMD_NAME_COLORS[normalizeElement(element)] || null;
}

export function vdwRadius(element: string): number {
    const r = VDW_RADII[normalizeElement(element)];
    return typeof r === 'number' ? r : DEFAULT_VDW_RADIUS;
}

/** How a single representation draws the selected atoms. */
export interface VmdRepKind {
    /** Draws atoms and/or bonds at all (false for pure surface styles). */
    atomic: boolean;
    /**
     * Sphere size as a multiplier on the viewer's own ball radius (0 = the
     * representation draws no spheres), which is what CPK and the relative
     * styles state: `ball-and-stick 0.5` and `CPK 0.5` are both half the
     * default ball. VDW instead multiplies the element's van der Waals radius,
     * an absolute size, and says so through `physical`.
     */
    sphereScale: number | null;
    /**
     * VDW states a *physical* sphere: the element's van der Waals radius times
     * `sphereScale`, an absolute size rather than a ratio of the viewer's ball
     * radius. CPK is not physical here: it opens at the normal ball-and-stick
     * size and `cpk` below marks it for the View card's CPK sphere scale.
     */
    physical: 'vdw' | null;
    /** CPK's ball is the normal viewer sphere at the script's scale, adjustable in the View card. */
    cpk: boolean;
    /** Bond cylinder radius in Å, rebased the same way (null = no bonds). */
    bondRadius: number | null;
    /** Surface probe radius in Å — absolute, because a probe is a physical size. */
    probe: number | null;
}

const SURFACE_STYLES: { [style: string]: boolean } = {
    surf: true, surface: true, quicksurf: true, msms: true, isosurface: true
};

/**
 * The representation styles `resolveRep` implements. A style outside this list
 * has arguments this viewer does not model (a cartoon thickness, a tube
 * resolution, a point size …): it is drawn with the honest ball-and-stick
 * fallback, and `resolveVmdScene` reports the substitution instead of presenting
 * a protein script's NewCartoon as a faithful picture.
 */
const KNOWN_STYLES: { [style: string]: boolean } = {
    '': true, cpk: true, 'ball-and-stick': true, ballandstick: true,
    vdw: true, licorice: true, lines: true, bonds: true,
    tube: true, newtube: true, dynamicbonds: true, points: true,
    surf: true, surface: true, quicksurf: true, msms: true, isosurface: true
};

/** The colour modes `makeColorResolver` implements; anything else keeps element colours. */
const KNOWN_COLOR_MODES: { [mode: string]: boolean } = {
    '': true, colorid: true, name: true, element: true, beta: true, occupancy: true,
    index: true, position: true, mass: true
};

/**
 * Tcl commands whose braced arguments are scripts of their own. This reader
 * does not interpret Tcl: executing such a body without evaluating the
 * condition would draw the wrong branch, and dropping it in silence would hide
 * a structure the script does name, so a block that carries display commands is
 * reported instead.
 */
const CONTROL_BLOCKS: { [verb: string]: boolean } = {
    if: true, elseif: true, else: true, for: true, foreach: true, while: true,
    proc: true, switch: true, catch: true, eval: true
};

/**
 * The reference renderer's materials whose meaning is "you can see through it",
 * with the opacity each one is drawn at here.
 *
 * The page has always been able to draw translucent geometry (a Surf patch, a
 * cavity, an orbital lobe, a ghost atom), but every atom and bond was drawn
 * opaque, so a script asking for `Glass` got a solid ball and a warning. The
 * opacity is now carried per atom and per bond: `Transparent` is the reference
 * renderer's own 0.45, `Glass` its 0.3, and `EdgyGlass` — the same glass with a
 * highlighted rim, which this viewer does not model — takes Glass's opacity.
 *
 * The rest of the named materials (Opaque, Glossy, Diffuse, AOShiny …) differ
 * only in shading, which this viewer does not model and which therefore changes
 * nothing a user would notice: they stay opaque and are not reported.
 */
const MATERIAL_OPACITY: { [name: string]: number } = {
    transparent: 0.45,
    glass: 0.3,
    edgyglass: 0.3
};

/** The opacity a material name stands for; 1 for everything this viewer draws opaque. */
function materialOpacity(name: string): number {
    const key = (name || '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(MATERIAL_OPACITY, key) ? MATERIAL_OPACITY[key] : 1;
}

/** The materials whose meaning is "you can see through it". */
const TRANSPARENT_MATERIALS: { [name: string]: boolean } = {
    transparent: true, glass: true, edgyglass: true
};

/**
 * Bond radius of the reference renderer's own default representation, and the
 * stick thickness this viewer uses by default: a script's bond radius is
 * rescaled by the ratio, so `CPK … 0.3` (the reference default) keeps the
 * viewer's usual sticks and `CPK … 0.1` draws thinner ones.
 */
const REFERENCE_BOND_RADIUS = 0.3;
const VIEWER_BOND_RADIUS = 0.12;

function arg(args: number[], index: number, fallback: number): number {
    const v = args[index];
    return typeof v === 'number' && isFinite(v) ? v : fallback;
}

function rebaseBondRadius(value: number): number {
    return Math.max(0, VIEWER_BOND_RADIUS * (value / REFERENCE_BOND_RADIUS));
}

/**
 * Translate `mol representation <style> <args…>` into drawing parameters.
 * Sizes are taken relative to the reference renderer's defaults (CPK: sphere
 * scale 1.0, bond radius 0.3) so an argument-less representation renders with
 * the viewer's normal ball-and-stick geometry.
 */
export function resolveRep(rep: VmdRep): VmdRepKind {
    const style = (rep.style || '').trim().toLowerCase();
    const args = rep.styleArgs || [];

    if (SURFACE_STYLES[style]) {
        return { atomic: false, sphereScale: null, physical: null, cpk: false, bondRadius: null, probe: Math.max(0.01, arg(args, 0, 1.4)) };
    }
    if (style === 'vdw') {
        // Spheres only, at the element's van der Waals radius times the
        // script's sphere scale — VDW's two numbers are a sphere scale and a
        // resolution, so its spheres are the physical surface, and there are
        // no sticks.
        return {
            atomic: true,
            sphereScale: Math.max(0, arg(args, 0, 1.0)),
            physical: 'vdw',
            cpk: false,
            bondRadius: null,
            probe: null
        };
    }
    if (style === 'licorice') {
        return { atomic: true, sphereScale: 0, physical: null, cpk: false, bondRadius: rebaseBondRadius(arg(args, 0, 0.3)), probe: null };
    }
    if (style === 'lines' || style === 'bonds') {
        // The argument of Lines/Bonds is a pixel width, not a radius.
        return { atomic: true, sphereScale: 0, physical: null, cpk: false, bondRadius: 0.03, probe: null };
    }
    if (style === 'tube' || style === 'newtube') {
        // Tube's first argument is a radius in Å, which is exactly what the
        // viewer's bond cylinders take: the tube is drawn as the bonds at that
        // radius, with no spheres. Physical sizes are not rescaled (a 0.5 Å
        // tube is a 0.5 Å cylinder here too).
        return { atomic: true, sphereScale: 0, physical: null, cpk: false, bondRadius: Math.max(0.02, arg(args, 0, 0.5)), probe: null };
    }
    if (style === 'dynamicbonds') {
        // DynamicBonds draws distance-derived bonds at a radius stated relative
        // to the renderer's own default (0.3), so it is rebased like CPK's bond
        // radius. The bonds themselves are the ones the viewer already has.
        return {
            atomic: true,
            sphereScale: 0,
            physical: null,
            cpk: false,
            bondRadius: rebaseBondRadius(arg(args, 0, REFERENCE_BOND_RADIUS)),
            probe: null
        };
    }
    if (style === 'points') {
        // Points draws pixel-sized dots: a small sphere on each atom, with no
        // bonds, is the analogue in a 3D ball-and-stick scene.
        return { atomic: true, sphereScale: 0.2, physical: null, cpk: false, bondRadius: null, probe: null };
    }
    if (style === 'cpk') {
        // CPK's two numbers are a sphere scale and a bond radius (the
        // reference renderer's uniform representation arguments). Its ball is
        // the viewer's normal sphere at that scale, so CPK 1.0 opens at the
        // same size ball-and-stick draws; the representation is marked CPK so
        // the View card's CPK scale can adjust it without touching any other
        // style. VDW is the family that states a physical surface.
        return {
            atomic: true,
            sphereScale: Math.max(0, arg(args, 0, 1.0)),
            physical: null,
            cpk: true,
            bondRadius: rebaseBondRadius(arg(args, 1, REFERENCE_BOND_RADIUS)),
            probe: null
        };
    }
    if (style === 'ball-and-stick' || style === 'ballandstick' || style === '') {
        // A ball-and-stick script (and the default recipe, which the reference
        // renderer opens in this style) sizes its spheres relative to the
        // viewer's own ball radius, not to the van der Waals surface.
        return {
            atomic: true,
            sphereScale: Math.max(0, arg(args, 0, 1.0)),
            physical: null,
            cpk: false,
            bondRadius: rebaseBondRadius(arg(args, 1, REFERENCE_BOND_RADIUS)),
            probe: null
        };
    }
    // Every other style has arguments with meanings this viewer does not
    // implement: `NewCartoon 0.3 10 4.1` is a cartoon thickness and two
    // resolutions, not a sphere scale and a bond radius. Reading those slots as
    // CPK's produced a wrong cylinder; a fixed default ball-and-stick is the
    // honest fallback (and `resolveVmdScene` reports the substitution).
    return { atomic: true, sphereScale: 1.0, physical: null, cpk: false, bondRadius: VIEWER_BOND_RADIUS, probe: null };
}

/**
 * Resolve a `mol selection` expression to atom indices.
 *
 * The expression is parsed as the boolean grammar the reference renderer uses
 * (`or` < `and` < `not` < `(...)` < an atom or geometric clause) rather than
 * simplified to its first clause, and every clause reads the atom fields the
 * parsers now carry (`atomName`, `resName`, `resSeq`, `chain`, `segName`). A
 * keyword this viewer cannot resolve widens the representation to the whole
 * molecule and says so, which is the project's rule for a substitution: report
 * it, never present it as the script's own.
 *
 * The grammar itself lives in `selectionExpression.ts`; this is the entry point
 * the rest of the parser uses, and it keeps the shape the payload builder
 * already expects.
 */
export function resolveSelection(selection: string, atoms: SelectionAtom[]): SelectionResult {
    return resolveSelectionExpression(selection, atoms);
}

/** A translucent sphere drawn around an atom's own opaque one. */
export interface VmdShell {
    /** Opacity of the shell (0.30 for Glass, 0.45 for Transparent). */
    opacity: number;
    /** Colour the shell is drawn in. */
    color: string;
    /** Shell sphere size as a multiplier on the viewer's own radius (relative styles). */
    scale?: number;
    /** Shell sphere radius in Å for a VDW shell (an absolute size). */
    radius?: number;
}

/** One sphere-drawing representation's claim on one atom. */
interface BallCandidate {
    /** The rep's sphere scale (relative styles rank on this). */
    scale: number;
    /**
     * The radius the rep actually draws, in Å: a VDW rep's physical radius, or
     * the viewer's own ball times a relative scale. The two styles are ranked
     * on *this*, because `CPK 1.0` and `VDW 1.0` are the same number and very
     * different spheres — comparing scales would draw a van der Waals shell
     * inside the ball it is supposed to enclose.
     */
    drawRadius: number;
    /** The rep's absolute sphere radius in Å, when it states one (VDW). */
    radius: number | null;
    /** Whether the winning sphere is CPK's. */
    cpk: boolean;
    /** The colour the rep paints this atom with. */
    color: string | null;
    /** The rep's material opacity: 1 for an opaque rep, less for a shell. */
    opacity: number;
    /** Position of the rep in the script, for the "later rep wins a tie" rule. */
    order: number;
}

/**
 * The radius the viewer's own ball has for an element, without any script
 * scale: the number a relative representation's scale multiplies.
 *
 * It mirrors `getR` in the page (half the covalent radius, a 1.50 Å fallback),
 * because the ranking here has to agree with the size the page will draw. The
 * exact value matters only for choosing which of two spheres is outside the
 * other, so a small disagreement shifts nothing a reader can see.
 */
const VIEWER_BALL_RADII: { [element: string]: number } = {
    H: 0.155, He: 0.14, Li: 0.64, Be: 0.48, B: 0.42, C: 0.38, N: 0.355, O: 0.33,
    F: 0.285, Ne: 0.30, Na: 0.83, Mg: 0.705, Al: 0.605, Si: 0.555, P: 0.535,
    S: 0.525, Cl: 0.51, Ar: 0.53, K: 1.015, Ca: 0.88, Fe: 0.66, Cu: 0.66,
    Zn: 0.61, Br: 0.60, I: 0.695
};
function viewerBallRadius(element: string): number {
    return Object.prototype.hasOwnProperty.call(VIEWER_BALL_RADII, element)
        ? VIEWER_BALL_RADII[element]
        : 0.75;
}

/** A translucent isosurface to build around a set of atoms. */
export interface VmdSurfaceSegment {
    color: string;
    indices: number[];
    /** Probe radius in Å: the surface sits this far outside the van der Waals surface. */
    probe: number;
    label: string;
    /** 0-based index of the representation that asks for the patch. */
    rep: number;
}

export interface VmdResolvedScene {
    /** Per-atom colour, null = keep the element colour. */
    atomColors: (string | null)[];
    /** Per-atom sphere size as a multiplier on the viewer's own radius, null = viewer default, 0 = not drawn. */
    atomScales: (number | null)[];
    /**
     * Per-atom physical sphere radius in Å for a VDW representation — the
     * element's van der Waals radius times the script's scale. Null means the
     * atom's dominant sphere is a relative style (or none), and `atomScales`
     * says what to draw.
     */
    atomRadii: (number | null)[];
    /** Whether the atom's sphere is CPK's (the View card's CPK sphere scale applies). */
    atomCpk: boolean[];
    /**
     * Per-atom opacity the winning representation's material states:
     * `Opaque` = 1, `Transparent` ≈ 0.45, `Glass` ≈ 0.3. Null means the atom
     * was not covered by any material that asks for translucency, which is the
     * same drawing as before.
     */
    atomOpacity: (number | null)[];
    /**
     * A translucent shell drawn *around* the atom's own opaque sphere, when a
     * script stacks a smaller solid rep under a larger see-through one — the
     * "solid core inside a glass shell" picture a material comparison is made
     * of. Null for every atom no such pair covers, which is the ordinary case.
     */
    atomShell: (VmdShell | null)[];
    /** Per-bond cylinder radius in Å, null = the viewer's own radius, 0 = not drawn. */
    bondRadii: (number | null)[];
    /** Per-bond opacity, as `atomOpacity` (the last rep covering both ends wins). */
    bondOpacity: (number | null)[];
    segments: VmdSurfaceSegment[];
    /** What was substituted or dropped, grouped by the family of statement. */
    warnings: VmdWarning[];
    /**
     * The scalar colour ramp the picture uses, when any representation paints
     * atoms from a scalar channel: which mode, which two values the ends of the
     * ramp stand for and where that range came from. Null when nothing on
     * screen is coloured by a scalar.
     */
    legend: VmdScalarLegend | null;
}

interface AtomLike {
    element: string;
    beta?: number;
    occupancy?: number;
    x?: number;
    y?: number;
    z?: number;
    atomName?: string;
    resName?: string;
    resSeq?: number;
    chain?: string;
    segName?: string;
}

interface BondLike {
    atom1: number;
    atom2: number;
}

type ColorResolver = (atom: AtomLike, index: number) => string | null;

/**
 * The colour function of one representation, and — for a scalar mode — the
 * value it is made from, so a surface patch can take the mean of the selection
 * instead of one arbitrary atom's colour.
 */
interface ResolvedColorMode {
    color: ColorResolver;
    scalar?: {
        valueOf: (atom: AtomLike, index: number) => number | undefined;
        colorOf: (value: number) => string;
        /** The two values the ends of the ramp stand for, and where they came from. */
        min: number;
        max: number;
        source: 'script' | 'data';
    };
}

/**
 * Build the colour function of one representation.
 *
 * `hasExplicitRange` is set when the script wrote both ends of the colour scale
 * (`mol scaleminmax`). That is an unconditional statement about the column: the
 * representation is meant to be read as a scalar channel, so the colouring is
 * applied even when every value in the column is the same — the reference
 * renderer then paints the whole molecule with the middle of the ramp. The
 * column's own values only decide *what* the layout looks like when the script
 * leaves the range open, in which case the range comes from the data the
 * representation selects.
 *
 * The scalar modes are the ones whose per-atom value needs nothing beyond what
 * the viewer keeps: `Beta` and `Occupancy` (PDB columns), `Index` (the atom
 * number), `Position <axis>` (the coordinate on X, Y or Z) and `Mass` (the
 * element's atomic weight). Colour modes that need residue, name or charge
 * metadata keep element colours and are reported by `resolveVmdScene`.
 */
function makeColorResolver(rep: VmdRep, indices: number[], atoms: AtomLike[], scene: VmdScene, hasExplicitRange: boolean): ResolvedColorMode | null {
    const mode = (rep.colorMode || '').trim().toLowerCase();

    if (mode === 'colorid') {
        const color = vmdColor(typeof rep.colorArg === 'number' ? rep.colorArg : 0, scene);
        return { color: function () { return color; } };
    }
    if (mode === 'name' || mode === 'element') {
        return { color: function (atom: AtomLike) { return vmdNameColor(atom.element); } };
    }

    let valueOf: ((atom: AtomLike, index: number) => number | undefined) | null = null;
    if (mode === 'beta') {
        valueOf = function (atom: AtomLike) { return atom.beta; };
    } else if (mode === 'occupancy') {
        valueOf = function (atom: AtomLike) { return atom.occupancy; };
    } else if (mode === 'index') {
        valueOf = function (atom: AtomLike, index: number) { return index; };
    } else if (mode === 'position') {
        // `mol color Position <axis>`: 0 = X, 1 = Y, 2 = Z. Anything else (or
        // no argument) follows the reference renderer's own default of X.
        const axis = typeof rep.colorArg === 'number' && rep.colorArg >= 0 && rep.colorArg <= 2
            ? Math.floor(rep.colorArg) : 0;
        valueOf = function (atom: AtomLike) { return axis === 0 ? atom.x : axis === 1 ? atom.y : atom.z; };
    } else if (mode === 'mass') {
        valueOf = function (atom: AtomLike) { return atomicMassOf(atom.element); };
    }
    if (!valueOf) return null;
    const readValue = valueOf;

    const writtenMin = typeof rep.scaleMin === 'number' ? rep.scaleMin : null;
    const writtenMax = typeof rep.scaleMax === 'number' ? rep.scaleMax : null;
    let min: number;
    let max: number;
    if (hasExplicitRange && writtenMin !== null && writtenMax !== null) {
        // The script's own scale, used as written — including for a column
        // whose values are all identical.
        min = writtenMin;
        max = writtenMax;
    } else {
        // No written range: the layout comes from what the selection holds.
        let lo = Infinity, hi = -Infinity;
        for (let k = 0; k < indices.length; k++) {
            const v = readValue(atoms[indices[k]], indices[k]);
            if (typeof v === 'number' && isFinite(v)) {
                if (v < lo) lo = v;
                if (v > hi) hi = v;
            }
        }
        if (lo === Infinity) return null;
        min = writtenMin === null ? lo : writtenMin;
        max = writtenMax === null ? hi : writtenMax;
    }
    const colorOf = function (value: number): string {
        return scalarColor(value, min, max, scene.colorScaleMethod);
    };
    // Where the range in use came from: a script that wrote both ends with
    // `mol scaleminmax` owns it, anything else is the selection's own data.
    const rangeSource: 'script' | 'data' =
        hasExplicitRange && writtenMin !== null && writtenMax !== null ? 'script' : 'data';
    return {
        color: function (atom: AtomLike, index: number) {
            const v = readValue(atom, index);
            if (typeof v !== 'number' || !isFinite(v)) return null;
            // Always (value - min) / (max - min) against the range in use: a
            // column that happens to be constant still sits at its own place on
            // a written scale (a written min === max is the only collapsed case,
            // and scalarColor then paints the low end).
            return colorOf(v);
        },
        scalar: {
            valueOf: readValue, colorOf: colorOf,
            min: min, max: max, source: rangeSource
        }
    };
}

/**
 * Turn one molecule's representation list into concrete drawing properties for
 * the atoms and bonds of that molecule.
 *
 * Representations are applied in file order. For an atom, the representation
 * drawing the largest sphere decides both its size and its colour — that is the
 * one visible in the composed image when two representations nest. For a bond,
 * the last representation covering both of its endpoints decides.
 */
export function resolveVmdScene(
    atoms: AtomLike[],
    bonds: BondLike[],
    molecule: VmdMolecule,
    scene: VmdScene
): VmdResolvedScene {
    const n = atoms.length;
    const atomColors: (string | null)[] = new Array(n).fill(null);
    const atomScales: (number | null)[] = new Array(n).fill(null);
    const atomRadii: (number | null)[] = new Array(n).fill(null);
    const atomCpk: boolean[] = new Array(n).fill(false);
    const atomOpacity: (number | null)[] = new Array(n).fill(null);
    const atomShell: (VmdShell | null)[] = new Array(n).fill(null);
    const bondRadii: (number | null)[] = new Array(bonds.length).fill(null);
    const bondOpacity: (number | null)[] = new Array(bonds.length).fill(null);
    const segments: VmdSurfaceSegment[] = [];
    const warnings: VmdWarning[] = [];

    const dominantScale: number[] = new Array(n).fill(-1);
    /**
     * Every sphere-drawing representation that covers each atom, collected
     * across the whole rep list and resolved into (ball, shell) afterwards. A
     * rep's own order in the script must not decide whether a stack reads:
     * `CPK … Opaque` followed by `VDW … Glass` and the same two lines the other
     * way round describe the same picture in the reference renderer.
     */
    const ballCandidates: BallCandidate[][] = new Array(n);
    for (let i = 0; i < n; i++) ballCandidates[i] = [];
    // One statement per script, not one per representation: a script that
    // colours four reps by Beta does not have four problems. The first rep that
    // triggered a report is the one it points at, so the panel can jump there.
    let reportedScaleMethod = false;
    const reportedMaterials: { [name: string]: boolean } = {};
    const reportedStyles: { [style: string]: boolean } = {};
    const reportedColorModes: { [mode: string]: boolean } = {};
    // The scalar ramp the picture actually uses: whichever representation last
    // wrote a scalar colour into the atom table owns the ramp on screen, which
    // is exactly the rep whose spheres are drawn on top (the dominance rule
    // below decides the same thing for the colours themselves).
    let legendRep = -1;
    let legendMode = '';
    // A single mutable record rather than a nullable binding: the value is
    // written from a closure inside the loop, and a `null`-initialised binding
    // would be narrowed to `null` at the point below where it is read.
    const legendRange = { min: 0, max: 0, source: 'data' as 'script' | 'data', ready: false };

    const wholeMolecule: number[] = [];
    for (let i = 0; i < n; i++) wholeMolecule.push(i);

    for (let ri = 0; ri < molecule.reps.length; ri++) {
        const rep = molecule.reps[ri];
        // `mol showrep <molid> <repid> off` removes a rep from the picture: it
        // contributes nothing (size, colour, surface), exactly as it would there.
        if (rep.hidden) continue;
        // A style or colour mode the viewer does not implement is replaced by a
        // fallback; that replacement is a difference the user has to be able to
        // see, so it is reported once per name rather than silently drawn.
        const styleKey = (rep.style || '').trim().toLowerCase();
        if (!KNOWN_STYLES[styleKey] && !reportedStyles[styleKey]) {
            reportedStyles[styleKey] = true;
            warnings.push({
                text: 'representation style "' + rep.style +
                    '" is not implemented: it is drawn as ball-and-stick',
                kind: 'style',
                rep: ri
            });
        }
        const colorKey = (rep.colorMode || '').trim().toLowerCase();
        if (!KNOWN_COLOR_MODES[colorKey] && !reportedColorModes[colorKey]) {
            reportedColorModes[colorKey] = true;
            warnings.push({
                text: 'colour mode "' + rep.colorMode +
                    '" is not implemented: atoms keep their element colours',
                kind: 'color',
                rep: ri
            });
        }
        const kind = resolveRep(rep);
        const selection = resolveSelection(rep.selection, atoms);
        if (selection.warning) {
            warnings.push({ text: 'rep ' + ri + ': ' + selection.warning, kind: 'selection', rep: ri });
        }
        const indices = selection.indices === null ? wholeMolecule : selection.indices;
        // `mol material` is part of the recipe the script states. The page can
        // draw translucent geometry, so a material that means "see-through" in
        // the reference renderer is now drawn that way: its opacity rides the
        // atom and bond tables below, and `matPool` keys on it so a
        // translucent sphere is a material of its own. The named materials that
        // differ only in shading (Glossy, Diffuse, AOShiny …) still mean
        // nothing here and stay opaque without a report, because they change
        // nothing a user would notice.
        const material = (rep.material || '').trim();
        const opacity = materialOpacity(material);
        const materialKey = material.toLowerCase();
        if (material && TRANSPARENT_MATERIALS[materialKey] && !reportedMaterials[materialKey]) {
            reportedMaterials[materialKey] = true;
            // One report per script, and it is not a complaint: it says what the
            // material became, so a `Glass` sphere that reads as 0.30 instead of
            // the reference renderer's own glass is still accounted for.
            warnings.push({
                text: 'rep ' + ri + ' asks for material "' + material +
                    '": it is drawn at ' + opacity.toFixed(2) + ' opacity',
                kind: 'material',
                rep: ri
            });
        }
        // A script that writes an explicit colour-scale range is stating that
        // the file's temperature-factor column is a scalar channel, even when
        // the values happen to be constant — the reference renderer then paints
        // the whole molecule with the middle of the ramp. The data-derived
        // range is only a fallback for a representation that leaves the range
        // open.
        const hasExplicitRange =
            typeof rep.scaleMin === 'number' && typeof rep.scaleMax === 'number';
        // Built for every representation, surfaces included: a surface patch
        // takes its colour from the representation that asks for it.
        const built = makeColorResolver(rep, indices, atoms, scene, hasExplicitRange);
        const resolver = built ? built.color : null;
        if (built && built.scalar && !reportedScaleMethod &&
            scaleMethodOf(scene.colorScaleMethod) === 'OTHER') {
            reportedScaleMethod = true;
            warnings.push({
                text: 'color scale method ' + (scene.colorScaleMethod || '').trim() +
                    ' is not implemented: the scalar colours use the RGB ramp',
                kind: 'color',
                rep: ri
            });
        }
        // A scalar colour written into the atom table is the ramp the picture is
        // painted with; the last rep that writes one is the one on top.
        const noteScalar = function (): void {
            if (!built || !built.scalar) return;
            legendRep = ri;
            legendMode = rep.colorMode || '';
            legendRange.min = built.scalar.min;
            legendRange.max = built.scalar.max;
            legendRange.source = built.scalar.source;
            legendRange.ready = true;
        };

        if (kind.atomic && kind.sphereScale !== null && kind.sphereScale > 0) {
            for (let k = 0; k < indices.length; k++) {
                const idx = indices[k];
                if (idx < 0 || idx >= n) continue;
                const scale = kind.sphereScale;
                const color = resolver ? resolver(atoms[idx], idx) : null;
                if (color !== null && resolver) noteScalar();
                // VDW states the physical surface: the element's van der Waals
                // radius times the scale, drawn as an absolute size. CPK and the
                // other styles keep their ratio of the viewer's ball radius, so
                // their atoms carry no physical radius; CPK is marked so the
                // View card's scale can adjust its ball.
                const radius = kind.physical === 'vdw' ? vdwRadius(atoms[idx].element) * scale : null;
                // The radius the sphere is actually drawn at, so two styles can
                // be compared by size rather than by their scale numbers.
                const drawRadius = radius !== null ? radius : viewerBallRadius(atoms[idx].element) * scale;
                // Every sphere-drawing rep is recorded as a candidate for this
                // atom, and the pair (the largest opaque ball, the largest
                // translucent one above it) is chosen after the loop. Doing it
                // inline would depend on the script's rep order: a script that
                // states its Glass rep before its CPK rep would lose the shell,
                // and the reference renderer draws the stack regardless of the
                // order the reps were added in.
                ballCandidates[idx].push({
                    scale: scale,
                    drawRadius: drawRadius,
                    radius: radius,
                    cpk: kind.cpk,
                    color: color,
                    opacity: opacity,
                    order: ri
                });
            }
        } else if (kind.atomic && kind.sphereScale !== null) {
            // Bond-only styles (Licorice, Lines): no spheres, but they still
            // contribute a colour where no sphere is drawn at all.
            for (let k = 0; k < indices.length; k++) {
                const idx = indices[k];
                if (idx < 0 || idx >= n) continue;
                if (dominantScale[idx] <= 0) {
                    dominantScale[idx] = 0;
                    atomScales[idx] = 0;
                    atomRadii[idx] = 0;
                    atomCpk[idx] = false;
                    // A bond-only style still states its material, and its
                    // sticks are what the material is drawn on.
                    atomOpacity[idx] = opacity < 1 ? opacity : null;
                    if (resolver) {
                        atomColors[idx] = resolver(atoms[idx], idx);
                        if (atomColors[idx] !== null) noteScalar();
                    }
                }
            }
        }

        if (kind.atomic && kind.bondRadius !== null && kind.bondRadius > 0) {
            const inSelection: { [index: number]: boolean } = {};
            for (let k = 0; k < indices.length; k++) inSelection[indices[k]] = true;
            for (let bi = 0; bi < bonds.length; bi++) {
                const b = bonds[bi];
                if (inSelection[b.atom1] && inSelection[b.atom2]) {
                    bondRadii[bi] = kind.bondRadius;
                    bondOpacity[bi] = opacity < 1 ? opacity : null;
                }
            }
        }

        if (kind.probe !== null) {
            let color = VMD_FALLBACK_COLOR;
            if (built && indices.length > 0) {
                // One colour has to stand for the whole patch. A scalar mode
                // contributes the colour of the patch's mean value; every other
                // mode is constant over the patch, so its first atom's colour is
                // the patch's colour.
                if (built.scalar) {
                    let sum = 0, count = 0;
                    for (let k = 0; k < indices.length; k++) {
                        const v = built.scalar.valueOf(atoms[indices[k]], indices[k]);
                        if (typeof v === 'number' && isFinite(v)) { sum += v; count++; }
                    }
                    if (count > 0) color = built.scalar.colorOf(sum / count);
                } else {
                    color = built.color(atoms[indices[0]], indices[0]) || color;
                }
            } else if (built && n > 0) {
                color = built.color(atoms[0], 0) || color;
            }
            segments.push({ color: color, indices: indices, probe: kind.probe, label: rep.style + ' ' + (ri + 1), rep: ri });
        }
    }

    // ----- the (ball, shell) pair every atom is drawn with -------------------
    //
    // The dominance rule that has always decided an atom's size is "the largest
    // sphere wins". It is kept exactly for the ordinary case, and extended for a
    // material stack: an atom covered by both a smaller opaque rep and a larger
    // translucent one is drawn as that solid ball *inside* that see-through
    // shell — the picture `mol representation CPK` + `mol representation VDW`
    // + `mol material Glass` asks for, and the one a material comparison is
    // read from.
    for (let i = 0; i < n; i++) {
        const list = ballCandidates[i];
        if (list.length === 0) continue;
        // The largest opaque ball, chosen by the rule this viewer has always
        // used: the largest sphere *scale* wins, and a later rep wins a tie.
        // The scale is the number the script wrote, so `VDW 1.0` and `CPK 1.0`
        // tie and the rep written last takes the atom — which is what the
        // reference renderer draws and what every existing script relies on.
        let ball: BallCandidate | null = null;
        for (const c of list) {
            if (c.opacity < 1) continue;
            if (!ball || c.scale > ball.scale || (c.scale === ball.scale && c.order >= ball.order)) {
                ball = c;
            }
        }
        // The largest translucent rep, by the same rule.
        let shell: BallCandidate | null = null;
        for (const c of list) {
            if (c.opacity >= 1) continue;
            if (!shell || c.scale > shell.scale || (c.scale === shell.scale && c.order >= shell.order)) {
                shell = c;
            }
        }
        // A translucent rep only becomes a *shell* when it is genuinely outside
        // the solid ball: the comparison is by the radius actually drawn, not by
        // the scale numbers. `CPK 1.0` (a 0.38 Å carbon ball) under `VDW 1.0`
        // (a 1.70 Å sphere) is a shell; the same two reps the other way round
        // are a solid ball with the translucent one hidden inside it.
        if (shell && ball && shell.drawRadius <= ball.drawRadius + 1e-9) shell = null;
        const winner = ball || shell;
        if (!winner) continue;
        dominantScale[i] = winner.scale;
        atomScales[i] = winner.scale;
        atomRadii[i] = winner.radius;
        atomCpk[i] = winner.cpk;
        atomColors[i] = winner.color;
        atomOpacity[i] = ball ? null : (shell ? shell.opacity : null);
        if (ball && shell) {
            const item: VmdShell = {
                opacity: shell.opacity,
                color: shell.color || VMD_FALLBACK_COLOR
            };
            if (shell.radius !== null) item.radius = shell.radius;
            else item.scale = shell.scale;
            atomShell[i] = item;
        }    }

    // What the script does not draw is not drawn: atoms no sphere-drawing
    // representation covers get scale 0 (hidden), bonds no bond-drawing
    // representation covers get radius 0 as well. A molecule without any
    // representation keeps the viewer's own defaults, so a script that only
    // names a structure still shows it.
    if (molecule.reps.length > 0) {
        for (let i = 0; i < n; i++) {
            if (dominantScale[i] < 0) {
                dominantScale[i] = 0;
                atomScales[i] = 0;
                atomRadii[i] = 0;
                atomCpk[i] = false;
                atomColors[i] = null;
                atomShell[i] = null;
            }
        }
        for (let i = 0; i < bonds.length; i++) {
            if (bondRadii[i] === null) bondRadii[i] = 0;
        }
    }

    // The legend describes the ramp the spheres on screen are painted with. A
    // scalar rep whose atoms were all hidden (or that draws only a surface) is
    // not the picture's ramp, so nothing is claimed for it.
    let legend: VmdScalarLegend | null = null;
    if (legendRep >= 0 && legendRange.ready) {
        const method = scaleMethodOf(scene.colorScaleMethod);
        legend = {
            mode: legendMode,
            min: legendRange.min,
            max: legendRange.max,
            source: legendRange.source,
            method: method,
            rep: legendRep
        };
        if (method === 'OTHER') legend.writtenMethod = (scene.colorScaleMethod || '').trim();
    }

    return {
        atomColors: atomColors,
        atomScales: atomScales,
        atomRadii: atomRadii,
        atomCpk: atomCpk,
        atomOpacity: atomOpacity,
        atomShell: atomShell,
        bondRadii: bondRadii,
        bondOpacity: bondOpacity,
        segments: segments,
        warnings: warnings,
        legend: legend
    };
}

/**
 * Parser for VMD visualization scripts (`mol new` + `mol representation` /
 * `mol color` / `mol selection` / `mol addrep` …).
 *
 * The script is a display recipe for a structure stored elsewhere, so parsing
 * produces two things: the referenced structure file(s) to load, and the full
 * scene description — every molecule, every representation with its style,
 * colour mode, selection, material and explicit colour-scale range, plus the
 * display background and any palette overrides.
 */

/**
 * The names `color Display Background <name>` accepts, as the colour ids of the
 * reference renderer's palette. The old table knew seven of them, so a script
 * that said `color Display Background ochre` (or `iceblue`, or `red3`) left the
 * background at its default while the rest of the recipe was applied. Grey and
 * gray are the same colour, as they are there.
 */
const VMD_COLOR_NAMES: { [name: string]: number } = {
    blue: 0, red: 1, gray: 2, grey: 2, orange: 3, yellow: 4, tan: 5, silver: 6,
    green: 7, white: 8, pink: 9, cyan: 10, purple: 11, lime: 12, mauve: 13,
    ochre: 14, iceblue: 15, black: 16, yellow2: 17, yellow3: 18, green2: 19,
    green3: 20, cyan2: 21, cyan3: 22, blue2: 23, blue3: 24, purple2: 25,
    purple3: 26, pink2: 27, pink3: 28, red2: 29, red3: 30, orange2: 31, orange3: 32
};

export interface TclParseResult {
    /** Structure file referenced by the first `mol new`. */
    sourceFile: string;
    /** `type` argument of the first `mol new`. */
    sourceType: string;
    /**
     * Legacy per-group colour overrides: one entry per representation that both
     * picks a ColorID colour and selects atoms by explicit index. Kept because
     * the structure-diff view colours its atoms from this list.
     */
    groups: AtomGroup[];
    /** Complete display recipe. */
    scene: VmdScene;
}

/** Compatibility accessor for the ColorID palette (modulo 33). */
export function getVmdColor(colorId: number): string {
    return vmdColor(colorId);
}

/** The escapes a double-quoted word needs: the ones that protect its own characters. */
const QUOTE_ESCAPES = '"\\$[]{};';

/**
 * Split a script into Tcl commands.
 *
 * A newline and a `;` end a command, but only outside `{…}` and `"…"`: a brace
 * group may span lines (a long `mol selection`), and a path or a selection may
 * contain the other separator. Tcl's backslash-newline is a line continuation
 * and stands for one space, which is what lets a hand-written script break a
 * command over several lines; a command whose first non-blank character is `#`
 * is a comment, including the `;#` form that follows a command on the same
 * line. Reading the script line by line (the previous model) turned
 * `mol new a.pdb; mol delrep 0 top` into a file named `a.pdb;` and dropped the
 * second half of a continued command.
 */
export function splitTclCommands(content: string): string[] {
    const out: string[] = [];
    const text = content.replace(/^\uFEFF/, '');
    let buf = '';
    let depth = 0;
    let quote = false;
    let i = 0;
    const flush = function (): void {
        const command = buf.trim();
        buf = '';
        if (command === '' || command.charAt(0) === '#') return;
        out.push(command);
    };
    while (i < text.length) {
        const ch = text[i];
        // Backslash-newline is one space, outside or inside a braced word.
        if (ch === '\\' && (text[i + 1] === '\n' || (text[i + 1] === '\r' && text[i + 2] === '\n'))) {
            buf += ' ';
            i += text[i + 1] === '\r' ? 3 : 2;
            continue;
        }
        if (quote) {
            buf += ch;
            if (ch === '\\' && i + 1 < text.length) { buf += text[i + 1]; i += 2; continue; }
            if (ch === '"') quote = false;
            i++;
            continue;
        }
        if (depth > 0) {
            buf += ch;
            if (ch === '{') depth++;
            else if (ch === '}') depth--;
            i++;
            continue;
        }
        if (ch === '{') { depth = 1; buf += ch; i++; continue; }
        if (ch === '"') { quote = true; buf += ch; i++; continue; }
        // A backslash outside braces and quotes escapes the next character, so
        // `\;` is a literal semicolon rather than a command separator.
        if (ch === '\\' && i + 1 < text.length) { buf += ch + text[i + 1]; i += 2; continue; }
        if (ch === ';' || ch === '\n') { flush(); i++; continue; }
        if (ch === '\r') { i++; continue; }
        buf += ch;
        i++;
    }
    flush();
    return out;
}

/**
 * Split a command into words, honouring `{…}` and `"…"` grouping.
 *
 * Braces and quotes are not the same thing in Tcl, and the difference is what
 * a Windows path depends on: inside braces nothing is substituted, so a
 * backslash is an ordinary character and `{C:\data\run.pdb}` is the path it
 * looks like. Inside a double-quoted word only the escapes that decide where
 * the word ends are applied (`\"`, `\\`, `\$`, `\{` …): the C-style controls
 * are deliberately *not*, because the words this parser reads are file paths
 * and selection expressions, and `\t` in `"C:\temp\x.pdb"` must not become a
 * tab. A backslash before anything else stays as written.
 *
 * `vars` holds the scalar values the script's own `set` commands stated. Tcl
 * substitutes `$name` / `${name}` in unquoted and quoted words and not in
 * braced ones, which is exactly where this is applied; an undefined variable
 * is kept as written so the warning about the unresolved path can name it.
 */
function tokenize(line: string, vars?: { [name: string]: string }): string[] {
    const out: string[] = [];
    const lookup = vars || {};
    const variableAt = function (at: number): { value: string; next: number } | null {
        if (line[at] !== '$') return null;
        let j = at + 1;
        let name = '';
        if (line[j] === '{') {
            const close = line.indexOf('}', j + 1);
            if (close < 0) return null;
            name = line.substring(j + 1, close);
            j = close + 1;
        } else {
            while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) { name += line[j]; j++; }
        }
        if (!name) return null;
        if (!Object.prototype.hasOwnProperty.call(lookup, name)) return null;
        return { value: lookup[name], next: j };
    };
    let i = 0;
    while (i < line.length) {
        const ch = line[i];
        if (ch === ' ' || ch === '\t') { i++; continue; }
        if (ch === '{' || ch === '"') {
            // Braces nest; a double-quoted word ends at the next unescaped quote.
            const braced = ch === '{';
            let depth = 1;
            let j = i + 1;
            let buf = '';
            while (j < line.length) {
                const d = line[j];
                if (braced) {
                    // No substitution inside braces: a backslash never escapes
                    // the closing brace, so `{a\}b}` ends at the first `}`.
                    if (d === '{') depth++;
                    else if (d === '}') {
                        depth--;
                        if (depth === 0) break;
                    }
                    buf += d;
                    j++;
                    continue;
                }
                if (d === '"') break;
                if (d === '\\' && j + 1 < line.length) {
                    const n = line[j + 1];
                    if (QUOTE_ESCAPES.indexOf(n) >= 0) {
                        buf += n;
                        j += 2;
                        continue;
                    }
                }
                if (d === '$') {
                    const ref = variableAt(j);
                    if (ref) {
                        buf += ref.value;
                        j = ref.next;
                        continue;
                    }
                }
                buf += d;
                j++;
            }
            out.push(buf);
            i = j + 1;
            continue;
        }
        let j = i;
        let buf = '';
        while (j < line.length && !/\s/.test(line[j])) {
            if (line[j] === '\\' && j + 1 < line.length) {
                const n = line[j + 1];
                // Tcl's own escapes: an escaped whitespace, separator or
                // metacharacter is the character itself. Every other backslash
                // is kept as written, because the words read here are Windows
                // paths and `C:\data` must not lose its separator.
                if (/\s/.test(n) || ';{}"[]$\\'.indexOf(n) >= 0) {
                    buf += n;
                    j += 2;
                    continue;
                }
            }
            if (line[j] === '$') {
                const ref = variableAt(j);
                if (ref) {
                    buf += ref.value;
                    j = ref.next;
                    continue;
                }
            }
            buf += line[j];
            j++;
        }
        out.push(buf);
        i = j;
    }
    return out;
}

function toHexByte(v: number): string {
    let n = Math.round(v * 255);
    if (!isFinite(n)) n = 0;
    if (n < 0) n = 0;
    if (n > 255) n = 255;
    const s = n.toString(16).toUpperCase();
    return s.length < 2 ? '0' + s : s;
}

/**
 * A representation with the reference renderer's own defaults — the state
 * `mol new` gives its representation 0 and `mol addrep` copies when the script
 * names no style. Lines/Name is what VMD draws a freshly loaded molecule with;
 * it is deliberately *not* CPK, because a script that never states a style is
 * asking for the reference renderer's default rather than for ball-and-stick.
 */
function newRep(): VmdRep {
    return { style: 'Lines', styleArgs: [], colorMode: 'Name', selection: 'all', material: 'Opaque' };
}

function copyRep(rep: VmdRep): VmdRep {
    const copy: VmdRep = {
        style: rep.style,
        styleArgs: rep.styleArgs.slice(),
        colorMode: rep.colorMode,
        selection: rep.selection,
        material: rep.material
    };
    if (typeof rep.colorArg === 'number') copy.colorArg = rep.colorArg;
    if (typeof rep.scaleMin === 'number') copy.scaleMin = rep.scaleMin;
    if (typeof rep.scaleMax === 'number') copy.scaleMax = rep.scaleMax;
    return copy;
}

function parseRep(rep: VmdRep, tokens: string[], from: number): void {
    rep.style = tokens[from];
    const args: number[] = [];
    for (let i = from + 1; i < tokens.length; i++) {
        const v = parseFloat(tokens[i]);
        if (!isNaN(v)) args.push(v);
    }
    rep.styleArgs = args;
}

/**
 * The `mol` subcommands this reader implements. Anything outside this list is
 * reported: either through `UNSUPPORTED_MOL_OPS` (a known display operation the
 * picture loses) or as an unknown operation, so no `mol …` line is ever dropped
 * without a word.
 */
const KNOWN_MOL_OPS: { [op: string]: boolean } = {
    new: true, addfile: true, addrep: true, delrep: true, delete: true,
    top: true, showrep: true, rename: true,
    representation: true, rep: true, default: true,
    color: true, selection: true, material: true, scaleminmax: true,
    modstyle: true, modcolor: true, modselect: true, modmaterial: true
};

/**
 * Top-level Tcl commands a visualization script may carry that this reader does
 * not interpret, and the sentence the panel shows for each.
 *
 * These used to be dropped in silence: the reader returned on anything that was
 * not `mol` or `color`, so a script whose labels, axes, graphics or measurement
 * commands were a real part of the picture opened looking complete while those
 * parts were missing. The project's rule is to report a substitution rather
 * than perform one, so every such verb is named once per script.
 *
 * The table is deliberately about *display* commands. Tcl's own control flow
 * (`if`, `proc`, `foreach` …) is a different case and is reported by
 * `CONTROL_BLOCKS`, because what is lost there is a whole branch rather than
 * one statement.
 */
const UNSUPPORTED_VERBS: { [verb: string]: string } = {
    graphics: 'the "graphics" command is not supported: primitive shapes drawn with it are not shown',
    label: 'the "label" command is not supported: atom, bond and angle labels drawn with it are not shown',
    axes: 'the "axes" command is not supported: the axes locator is not drawn',
    pbc: 'the "pbc" command is not supported: periodic images are not drawn',
    play: 'the "play" command is not supported: the trajectory is navigated with the frame stepper',
    animate: 'the "animate" command is not supported: the trajectory is navigated with the frame stepper',
    measure: 'the "measure" command is not supported: the geometry it would have printed is ' +
        'available from the measurement tools',
    material: 'the top-level "material" command is not supported: only the material a ' +
        'representation names is read',
    render: 'the "render" command is not supported: use Save Image for a snapshot',
    stage: 'the "stage" command is not supported: the scene is lit and framed by this viewer',
    light: 'the "light" command is not supported: the scene is lit by this viewer',
    mouse: 'the "mouse" command is not supported: mouse bindings are this viewer\'s own',
    colorcategory: 'the "color category" command is not supported: category colours are not applied',
    imd: 'the "imd" command is not supported: interactive MD connections are not drawn',
    menu: 'the "menu" command is not supported: menus are this viewer\'s own'
};

/**
 * `mol` subcommands the reader recognises as display operations but does not
 * implement. Each is reported once per script, naming what the picture loses.
 *
 * The list is the reference renderer's own `mol` command set minus what this
 * reader does implement (`new`, `addfile`, `addrep`, `delrep`, `delete`, `top`,
 * `showrep`, `rename`, `representation`/`rep`, `default`, `color`, `selection`,
 * `material`, `scaleminmax`, `modstyle`, `modcolor`, `modselect`,
 * `modmaterial`). Anything not listed here at all is reported as an unknown
 * operation rather than ignored.
 */
const UNSUPPORTED_MOL_OPS: { [op: string]: string } = {
    on: 'mol on/off is not supported: every loaded molecule stays visible in the selector',
    off: 'mol on/off is not supported: every loaded molecule stays visible in the selector',
    drawframes: 'mol drawframes is not supported: every representation uses the loaded frame',
    smoothrep: 'mol smoothrep is not supported: representations are not smoothed',
    showperiodic: 'mol showperiodic is not supported: periodic images are not drawn',
    clipplane: 'mol clipplane is not supported: clipping planes are not drawn',
    addvol: 'mol addvol is not supported: volumetric data is not drawn',
    delvol: 'mol delvol is not supported: volumetric data is not drawn',
    reanalyze: 'mol reanalyze is not supported: the bonds are the ones the structure states',
    bondsrecalc: 'mol bondsrecalc is not supported: bonds are perceived once when the file loads',
    ssrecache: 'mol ssrecache is not supported: secondary structure is not computed',
    fixatomorder: 'mol fixatomorder is not supported: the atom order is the file\'s own',
    modforce: 'mol modforce is not supported: forces are not read',
    modvel: 'mol modvel is not supported: velocities are not read',
    modmass: 'mol modmass is not supported: masses come from the element table',
    modcharge: 'mol modcharge is not supported: charges come from the file',
    modradius: 'mol modradius is not supported: radii come from the representation',
    modoccupancy: 'mol modoccupancy is not supported: occupancies come from the file',
    modbeta: 'mol modbeta is not supported: the scalar column comes from the file',
    addvolsets: 'mol addvolsets is not supported: volumetric data is not drawn',
    listvol: 'mol listvol is not supported: volumetric data is not drawn'
};

/** The source-file options `mol new` and `mol addfile` share. */
interface MolSourceOptions {
    type: string;
    /** `first` frame (0-based); -1 when the script states none. */
    first: number;
    /** `last` frame (0-based, -1 = the last one); -1 when the script states none. */
    last: number;
    /** `step` frame stride; 1 when the script states none. */
    step: number;
    /** `filebonds 0|1`; null when the script states none. */
    fileBonds: boolean | null;
    /** `autobonds 0|1`; null when the script states none. */
    autoBonds: boolean | null;
    /** A trailing molecule/molid token, when one is written. */
    target: string | undefined;
}

/**
 * Read the options both `mol new` and `mol addfile` accept.
 *
 * They are one grammar in the reference renderer — `type`, `first`, `last`,
 * `step`, `filebonds`, `autobonds`, `waitfor`, `volsets`, `molid` — so they are
 * read by one function. `mol new` used to look only for `type`, which is why a
 * script asking for a frame range or `autobonds 0` silently got neither while
 * the same options on `mol addfile` worked.
 *
 * A value that does not parse is left at its default rather than turning the
 * whole command into a malformed one: the reference renderer would raise an
 * error, but a viewer that opens the structure is more useful than one that
 * refuses the file, and the picture it draws is the one the rest of the line
 * asked for.
 */
function parseMolSourceOptions(tokens: string[], from: number): MolSourceOptions {
    const out: MolSourceOptions = {
        type: '', first: -1, last: -1, step: 1, fileBonds: null, autoBonds: null,
        target: undefined
    };
    const flag = function (token: string): boolean | null {
        if (/^(0|no|off|false)$/i.test(token)) return false;
        if (/^(1|yes|on|true)$/i.test(token)) return true;
        return null;
    };
    let i = from;
    while (i < tokens.length) {
        const key = tokens[i].toLowerCase();
        if (key === 'type' && i + 1 < tokens.length) {
            out.type = tokens[i + 1];
            i += 2;
            continue;
        }
        if ((key === 'first' || key === 'last' || key === 'step') && i + 1 < tokens.length) {
            const value = parseInt(tokens[i + 1], 10);
            if (!isNaN(value)) {
                if (key === 'first') out.first = value;
                else if (key === 'last') out.last = value;
                else out.step = value;
            }
            i += 2;
            continue;
        }
        if ((key === 'filebonds' || key === 'autobonds') && i + 1 < tokens.length) {
            const state = flag(tokens[i + 1]);
            if (state !== null) {
                if (key === 'filebonds') out.fileBonds = state;
                else out.autoBonds = state;
            }
            i += 2;
            continue;
        }
        if ((key === 'waitfor' || key === 'volsets') && i + 1 < tokens.length) {
            i += 2;
            continue;
        }
        if (key === 'molid' && i + 1 < tokens.length) {
            out.target = tokens[i + 1];
            i += 2;
            continue;
        }
        // A lone token after the options is the molecule, as in VMD.
        out.target = tokens[i];
        i++;
    }
    return out;
}

export function parseTcl(content: string): TclParseResult {
    // The script is split into commands, not lines: a `;` separates two commands
    // on one line, a backslash continues one on the next, and `{…}` may span
    // lines. A byte-order mark in front of the first command is dropped.
    const commands = splitTclCommands(content);
    const scene: VmdScene = { molecules: [], colorScaleMethod: 'RGB' };
    const groups: AtomGroup[] = [];
    const scriptWarnings: VmdWarning[] = [];
    // One report per statement, whatever the kind: the same verb repeated for
    // four molecules is one thing the script asked for and one thing the user
    // needs to read.
    const reportedCommands: { [key: string]: boolean } = {};
    /** Report one statement the picture cannot honour, once per key. */
    const note = function (key: string, text: string, kind: VmdWarningKind, molecule?: number): void {
        if (reportedCommands[key]) return;
        reportedCommands[key] = true;
        const item: VmdWarning = { text: text, kind: kind };
        if (typeof molecule === 'number' && molecule >= 0) item.molecule = molecule;
        scriptWarnings.push(item);
    };

    let sourceFile = '';
    let sourceType = '';
    let currentIndex = -1;
    // The drawing settings `mol representation/color/selection/material` (and
    // `mol default`) state. The reference renderer's own help defines them as
    // the settings *for new reps*: `mol addrep` copies them into one
    // representation and they never modify a representation that already
    // exists.
    let pending: VmdRep | null = null;
    // A background named from the palette is resolved once the whole script has
    // been read: `color change rgb` may come after it, and the reference
    // renderer paints the background in the colour as it ends up, not as it was
    // when the command ran.
    let backgroundId = -1;
    let backgroundHex = '';
    // The scalar variables the script's own `set` commands state, so that
    // `set f run.pdb` + `mol new $f` reaches the file it names.
    const variables: { [name: string]: string } = {};
    // `mol new` also creates one default representation, which scripts almost
    // always delete again with `mol delrep 0 top`. It is modelled explicitly —
    // a `mol modstyle 0 top …` edits it, `mol delrep 0 top` removes it, and if
    // the script leaves it in place the reference renderer draws it beside the
    // added reps. Representation indices follow the same bookkeeping: with the
    // default still present the first `addrep` is number 1, without it it is
    // number 0. The list is per molecule, because each `mol new` creates (and
    // may delete) its own default rep.
    const defaultReps: (VmdRep | null)[] = [];
    // The reference renderer numbers molecules with stable IDs, not with their
    // position in the list: deleting molecule 0 must not turn molecule 1 into
    // "0" for a later `mol modstyle 0 1 …`. The IDs stay aligned with
    // `scene.molecules` only while nothing is deleted.
    const moleculeIds: number[] = [];
    let nextMoleculeId = 0;
    // Whether the default rep is part of the picture: it was edited, or reps
    // were added beside it. A script that only names a structure still gets the
    // viewer's own default drawing rather than the renderer's bare Lines.
    const defaultTouched: boolean[] = [];
    // Whether any representation was ever added to the molecule. Deleting it
    // again must not make the script look like one that only names a structure:
    // the default rep the reference renderer keeps drawing is still there.
    const repsAdded: boolean[] = [];
    const reportedBlocks: { [verb: string]: boolean } = {};
    const repIndex = function (molIndex: number, vmdIndex: number): number {
        return defaultReps[molIndex] ? vmdIndex - 1 : vmdIndex;
    };
    /** The molecule a `mol … <rep> <mol>` command addresses. */
    const targetMolecule = function (token: string | undefined): number {
        if (token === undefined || /^top$/i.test(token)) return currentIndex;
        const id = parseInt(token, 10);
        if (!isNaN(id)) return moleculeIds.indexOf(id);
        return currentIndex;
    };
    /**
     * The representation a written rep number addresses inside one molecule:
     * number 0 is the default representation `mol new` created while it still
     * exists, the added reps follow it. `null` when the number names no rep.
     */
    const addressedRep = function (molIndex: number, written: number): VmdRep | null {
        if (molIndex < 0 || !isFinite(written)) return null;
        if (written === 0 && defaultReps[molIndex]) return defaultReps[molIndex];
        const idx = repIndex(molIndex, written);
        const target = scene.molecules[molIndex];
        if (idx >= 0 && idx < target.reps.length) return target.reps[idx];
        return null;
    };
    /** Mark the default rep as part of the picture when an edit reaches it. */
    const touchDefault = function (molIndex: number, written: number): void {
        if (written === 0 && defaultReps[molIndex]) defaultTouched[molIndex] = true;
    };

    for (let ci = 0; ci < commands.length; ci++) {
        const tokens = tokenize(commands[ci], variables);
        if (tokens.length === 0) continue;
        const verb = tokens[0].toLowerCase();

        // `set name value` is the one Tcl command a display recipe needs: the
        // file it loads and the selection it draws are commonly written once
        // and referenced by `$name`. Only a literal scalar value is remembered;
        // command substitution (`set x [atomselect …]`) is not evaluated.
        if (verb === 'set') {
            if (tokens.length >= 3 && /^[A-Za-z_][A-Za-z0-9_]*$/.test(tokens[1])) {
                variables[tokens[1]] = tokens.slice(2).join(' ');
            }
            continue;
        }

        // A control block is not a display command; if its body states one, say
        // that the body was not read rather than drawing nothing in silence.
        if (CONTROL_BLOCKS[verb] && /\b(?:mol|color)\s+/i.test(commands[ci]) && !reportedBlocks[verb]) {
            reportedBlocks[verb] = true;
            note('block|' + verb,
                'a "' + verb + '" block contains mol/color commands that were not read: ' +
                'Tcl control flow is not interpreted', 'command');
        }

        if (verb === 'color') {
            const sub = (tokens[1] || '').toLowerCase();
            let handled = false;
            if (sub === 'display' && (tokens[2] || '').toLowerCase() === 'background') {
                handled = true;
                const written = tokens[3] || '';
                const name = written.toLowerCase();
                if (Object.prototype.hasOwnProperty.call(VMD_COLOR_NAMES, name)) {
                    backgroundId = VMD_COLOR_NAMES[name];
                    backgroundHex = '';
                } else if (/^\d+$/.test(name) && parseInt(name, 10) < VMD_COLOR_IDS.length) {
                    // `color Display Background <colorID>` names a palette slot.
                    backgroundId = parseInt(name, 10);
                    backgroundHex = '';
                } else if (/^#[0-9a-f]{6}$/i.test(written)) {
                    backgroundHex = written.toUpperCase();
                    backgroundId = -1;
                } else if (tokens.length >= 6) {
                    const r = parseFloat(tokens[3]), g = parseFloat(tokens[4]), b = parseFloat(tokens[5]);
                    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
                        backgroundHex = '#' + toHexByte(r) + toHexByte(g) + toHexByte(b);
                        backgroundId = -1;
                    }
                }
            } else if (sub === 'scale' && (tokens[2] || '').toLowerCase() === 'method') {
                handled = true;
                scene.colorScaleMethod = tokens[3] || 'RGB';
            } else if (sub === 'change' && (tokens[2] || '').toLowerCase() === 'rgb') {
                handled = true;
                const id = parseInt(tokens[3], 10);
                const r = parseFloat(tokens[4]), g = parseFloat(tokens[5]), b = parseFloat(tokens[6]);
                if (!isNaN(id) && !isNaN(r) && !isNaN(g) && !isNaN(b)) {
                    if (!scene.colorOverrides) scene.colorOverrides = {};
                    const size = VMD_COLOR_IDS.length;
                    scene.colorOverrides[((id % size) + size) % size] = '#' + toHexByte(r) + toHexByte(g) + toHexByte(b);
                }
            }
            if (!handled) {
                // `color category`, `color Name <element> <rgb>` and the rest of
                // the renderer's colour command set change the picture and are
                // not applied; naming them is better than a script that looks
                // honoured.
                note('color|' + sub,
                    'color ' + (sub || '(empty)') + ' is not supported: only Display Background, ' +
                    'scale method and change rgb are applied', 'color');
            }
            continue;
        }

        // `display` states the camera and the depth cue. The two that change
        // what the picture looks like here — `projection` and `depthcueing` —
        // are read into the scene as *starting values*; the rest of the
        // renderer's display set (fog density, culling, stereo, clipping) is
        // named once so a script that asks for it is not presented as honoured.
        if (verb === 'display') {
            const sub = (tokens[1] || '').toLowerCase();
            if (sub === 'projection') {
                const written = (tokens[2] || '').toLowerCase();
                if (written === 'orthographic') scene.projection = 'orthographic';
                else if (written === 'perspective') scene.projection = 'perspective';
                else {
                    note('display|projection',
                        'display projection "' + (tokens[2] || '') + '" is not a projection this ' +
                        'viewer draws: Perspective and Orthographic are', 'command');
                }
            } else if (sub === 'depthcueing' || sub === 'depthcue') {
                // `display depthcueing 0|1`, `display depthcue 0|1` and the
                // three-word `display depthcue start <f>` / `end <f>` form all
                // reach here: the second word decides which of the two the
                // command states.
                const third = (tokens[2] || '').toLowerCase();
                if (third === 'start' || third === 'end') {
                    const fraction = parseFloat(tokens[3]);
                    if (isFinite(fraction)) {
                        if (third === 'start') scene.depthCueStart = fraction;
                        else scene.depthCueEnd = fraction;
                    } else {
                        note('display|depthcue|' + third,
                            'display ' + sub + ' ' + third + ' "' + (tokens[3] || '') +
                            '" is not a number: the depth cue keeps the viewer\'s own range', 'command');
                    }
                } else if (/^(1|on|yes|true)$/i.test(third)) scene.depthCue = true;
                else if (/^(0|off|no|false)$/i.test(third)) scene.depthCue = false;
                else {
                    note('display|depthcue',
                        'display ' + sub + ' "' + (tokens[2] || '') + '" is not a value this viewer ' +
                        'understands: depth cueing takes 0 or 1', 'command');
                }
            } else {
                note('display|' + sub,
                    'display ' + (sub || '(empty)') + ' is not applied: only projection and ' +
                    'depth cueing are read from this viewer', 'command');
            }
            continue;
        }

        if (verb !== 'mol') {
            // A display command this reader does not interpret used to be
            // dropped without a word — `display`, `graphics`, `label`, `axes`,
            // `pbc`, `measure`, `animate` and their like simply vanished, which
            // reads exactly like a script that never asked for them. Every such
            // verb is now named once per script. `set` and the control blocks
            // were handled above.
            const unsupportedVerb = UNSUPPORTED_VERBS[verb];
            if (unsupportedVerb) note('verb|' + verb, unsupportedVerb, 'command');
            else if (verb !== 'set') {
                note('verb|' + verb,
                    'the "' + verb + '" command is not a display command this reader implements: ' +
                    'it was ignored', 'command');
            }
            continue;
        }
        const op = (tokens[1] || '').toLowerCase();

        if (op === 'new') {
            // `mol new atoms <n>` creates an empty molecule: it names no file,
            // and reading "atoms" as one would send the loader after a
            // structure that does not exist.
            const writtenFile = tokens[2] || '';
            const file = /^atoms$/i.test(writtenFile) ? '' : writtenFile;
            // `mol new <file> [type t] [first n] [last n] [step n]
            // [filebonds 0|1] [autobonds 0|1] [waitfor all] [molid]` — the same
            // option set `mol addfile` carries, and the one the toolchain's own
            // scripts write (`type pdb first 0 last -1 step 1 filebonds 1
            // autobonds 1 waitfor all`). Only `type` used to be read, so a
            // script that asked for a frame range or turned bond perception off
            // got neither; the options are now recorded on the molecule and the
            // host applies them when it loads the structure.
            const options = parseMolSourceOptions(tokens, 3);
            if (file && (file.indexOf('$') >= 0 || file.indexOf('[') >= 0)) {
                // An undefined variable or a command substitution is kept as
                // written, and the path it stands for cannot be opened; say so
                // instead of reporting that a file with that odd name is
                // missing.
                note('molnew|var|' + file,
                    'mol new names "' + file + '", which still contains a Tcl variable ' +
                    'or command substitution: only a literal path is read',
                    'file', scene.molecules.length);
            }
            const molecule: VmdMolecule = {
                sourceFile: file, sourceType: options.type, label: file, reps: []
            };
            if (options.first >= 0) molecule.firstFrame = options.first;
            if (options.last >= 0) molecule.lastFrame = options.last;
            if (options.step > 0 && options.step !== 1) molecule.frameStep = options.step;
            if (options.fileBonds !== null) molecule.fileBonds = options.fileBonds;
            if (options.autoBonds !== null) molecule.autoBonds = options.autoBonds;
            scene.molecules.push(molecule);
            moleculeIds.push(nextMoleculeId++);
            currentIndex = scene.molecules.length - 1;
            defaultReps.push(newRep());
            defaultTouched.push(false);
            repsAdded.push(false);
            if (!sourceFile && file) {
                sourceFile = file;
                sourceType = options.type;
            }
            pending = null;
            continue;
        }

        if (op === 'addfile') {
            // `mol addfile <file> [type t] [first n] [last n] [step n] [molid]`:
            // the frames are appended to the molecule the script names (the top
            // one when it names none). The host loads them against that
            // molecule's own atoms, so the script's recipe applies to every
            // frame exactly as it does to the structure.
            const file = tokens[2] || '';
            if (!file) continue;
            const options = parseMolSourceOptions(tokens, 3);
            const molIndex = targetMolecule(options.target);
            if (molIndex < 0) continue;
            const molecule = scene.molecules[molIndex];
            if (!molecule.frameFiles) molecule.frameFiles = [];
            const spec: VmdFrameFile = { file: file, type: options.type };
            if (options.first >= 0) spec.first = options.first;
            if (options.last >= 0) spec.last = options.last;
            if (options.step > 0) spec.step = options.step;
            molecule.frameFiles.push(spec);
            continue;
        }

        if (op === 'addrep') {
            // `mol addrep [<molecule>]` adds to the molecule it names, not to
            // whichever one the last `mol new` opened, and it copies the
            // settings `mol representation/color/selection/material` stated —
            // VMD's own help defines those as the settings "for new reps".
            const molIndex = targetMolecule(tokens[2]);
            if (molIndex >= 0) {
                scene.molecules[molIndex].reps.push(pending ? copyRep(pending) : newRep());
                repsAdded[molIndex] = true;
            }
            pending = null;
            continue;
        }

        if (op === 'top') {
            // `mol top <molecule>` decides which molecule `top` names from here
            // on: `mol addrep top`, `mol modstyle 0 top …` and `mol scaleminmax
            // … top` all address it (the drawing settings `mol representation`
            // and friends state keep their one pending list, as before). The
            // argument is a stable molecule ID, not a list position: after a
            // `mol delete` the positions shift and the IDs do not, so resolving
            // it as a position selected the wrong molecule or none at all.
            const written = parseInt(tokens[2], 10);
            const molIndex = isNaN(written) ? -1 : moleculeIds.indexOf(written);
            if (molIndex >= 0) currentIndex = molIndex;
            continue;
        }

        if (op === 'delrep') {
            const idx = parseInt(tokens[2], 10);
            const molIndex = targetMolecule(tokens[3]);
            if (molIndex >= 0 && !isNaN(idx) && idx >= 0) {
                const target = scene.molecules[molIndex];
                if (defaultReps[molIndex]) {
                    if (idx === 0) defaultReps[molIndex] = null;
                    else if (idx - 1 < target.reps.length) target.reps.splice(idx - 1, 1);
                } else if (idx < target.reps.length) {
                    target.reps.splice(idx, 1);
                }
            }
            continue;
        }

        if (op === 'delete') {
            // `mol delete <molecule|top|all>`: the molecules are removed from
            // the scene, and the stable IDs of the rest stay what they were.
            const token = (tokens[2] || '').toLowerCase();
            const targets: number[] = [];
            if (token === 'all') {
                for (let i = 0; i < scene.molecules.length; i++) targets.push(i);
            } else if (token === 'top') {
                if (currentIndex >= 0) targets.push(currentIndex);
            } else {
                const id = parseInt(token, 10);
                const idx = isNaN(id) ? -1 : moleculeIds.indexOf(id);
                if (idx >= 0) targets.push(idx);
            }
            // Highest index first, so the remaining ones do not move underneath
            // the loop.
            targets.sort(function (a, b) { return b - a; });
            for (let t = 0; t < targets.length; t++) {
                const idx = targets[t];
                scene.molecules.splice(idx, 1);
                moleculeIds.splice(idx, 1);
                defaultReps.splice(idx, 1);
                defaultTouched.splice(idx, 1);
                repsAdded.splice(idx, 1);
                if (currentIndex === idx) {
                    currentIndex = idx < scene.molecules.length ? idx : scene.molecules.length - 1;
                } else if (currentIndex > idx) {
                    currentIndex--;
                }
            }
            // The legacy first-file fields describe the first molecule still
            // present, which is what the document title is taken from.
            sourceFile = '';
            sourceType = '';
            for (let m = 0; m < scene.molecules.length; m++) {
                if (scene.molecules[m].sourceFile) {
                    sourceFile = scene.molecules[m].sourceFile;
                    sourceType = scene.molecules[m].sourceType;
                    break;
                }
            }
            continue;
        }

        if (op === 'showrep') {
            // `mol showrep <molecule> <rep> on|off`: a rep turned off stays in
            // the recipe (and keeps its number) but contributes nothing to the
            // picture, which is what the reference renderer does.
            const molIndex = targetMolecule(tokens[2]);
            const written = parseInt(tokens[3], 10);
            const state = (tokens[4] || '').toLowerCase();
            if (molIndex >= 0 && !isNaN(written) && (state === 'on' || state === 'off')) {
                const rep = addressedRep(molIndex, written);
                if (rep) {
                    rep.hidden = state === 'off';
                    touchDefault(molIndex, written);
                }
            }
            continue;
        }

        if (op === 'rename') {
            // `mol rename <molecule> <name>`: the name the molecule selector and
            // the structure panel show.
            const molIndex = targetMolecule(tokens[2]);
            if (molIndex >= 0 && tokens.length >= 4) {
                scene.molecules[molIndex].label = tokens.slice(3).join(' ');
            }
            continue;
        }

        if (op === 'representation' || op === 'rep') {
            if (tokens.length < 3) continue;
            if (!pending) pending = newRep();
            parseRep(pending, tokens, 2);
            continue;
        }

        if (op === 'default') {
            // `mol default <style|color|selection|material> <value>` states the
            // same settings as the four commands below, for the next addrep.
            if (!pending) pending = newRep();
            const what = (tokens[2] || '').toLowerCase();
            if (what === 'style' && tokens.length >= 4) {
                parseRep(pending, tokens, 3);
            } else if (what === 'color' && tokens.length >= 4) {
                pending.colorMode = tokens[3];
                const v = parseInt(tokens[4], 10);
                if (!isNaN(v)) pending.colorArg = v;
            } else if (what === 'selection' && tokens.length >= 4) {
                pending.selection = tokens.slice(3).join(' ').trim() || 'all';
            } else if (what === 'material' && tokens.length >= 4) {
                pending.material = tokens[3];
            }
            continue;
        }

        if (op === 'color') {
            if (!pending) pending = newRep();
            pending.colorMode = tokens[2] || 'Name';
            if (tokens.length >= 4) {
                const v = parseInt(tokens[3], 10);
                if (!isNaN(v)) pending.colorArg = v;
            }
            continue;
        }

        if (op === 'selection') {
            if (!pending) pending = newRep();
            pending.selection = tokens.slice(2).join(' ').trim() || 'all';
            continue;
        }

        if (op === 'material') {
            if (!pending) pending = newRep();
            pending.material = tokens[2] || 'Opaque';
            continue;
        }

        if (op === 'scaleminmax') {
            // `mol scaleminmax <molecule> <rep> [<min> <max>|auto]`: the
            // molecule is the third word, so the range lands on that molecule's
            // rep. Rep 0 is the default representation `mol new` created when
            // the script has not deleted it, and the range must reach it too.
            const tail = tokens.slice(3);
            const molIndex = targetMolecule(tokens[2]);
            if (molIndex >= 0 && tail.length >= 2 && /^auto$/i.test(tail[tail.length - 1])) {
                // `auto` puts the rep back on the data's own range.
                const written = parseInt(tail[0], 10);
                const rep = addressedRep(molIndex, written);
                if (rep) {
                    delete rep.scaleMin;
                    delete rep.scaleMax;
                    touchDefault(molIndex, written);
                }
                continue;
            }
            if (molIndex >= 0 && tail.length >= 2) {
                const target = scene.molecules[molIndex];
                const min = parseFloat(tail[tail.length - 2]);
                const max = parseFloat(tail[tail.length - 1]);
                let rep: VmdRep | null = null;
                let written = NaN;
                if (tail.length >= 3) written = parseInt(tail[tail.length - 3], 10);
                if (isNaN(written)) {
                    const index = target.reps.length - 1;
                    if (index >= 0 && index < target.reps.length) rep = target.reps[index];
                } else {
                    rep = addressedRep(molIndex, written);
                    touchDefault(molIndex, written);
                }
                if (rep && !isNaN(min) && !isNaN(max)) {
                    rep.scaleMin = min;
                    rep.scaleMax = max;
                }
            }
            continue;
        }

        // Rep modifications address an existing representation: `mol modstyle
        // <rep> <mol> <style> args…`, `mol modcolor <rep> <mol> <mode> [arg]`,
        // `mol modselect <rep> <mol> <selection…>`, `mol modmaterial …`. The
        // molecule is the fourth word and the rep index is counted inside it,
        // so both the target and its default-representation state come from
        // that molecule.
        if (op === 'modstyle' || op === 'modcolor' || op === 'modselect' || op === 'modmaterial') {
            const written = parseInt(tokens[2], 10);
            const molIndex = targetMolecule(tokens[3]);
            if (isNaN(written) || molIndex < 0) continue;
            // Rep 0 is the default representation `mol new` created, until
            // `mol delrep 0` removes it. A hand-written script edits it far more
            // often than it adds a rep, and the edit is what makes it part of
            // the picture.
            const rep = addressedRep(molIndex, written);
            if (!rep) continue;
            touchDefault(molIndex, written);
            if (op === 'modstyle' && tokens.length >= 5) {
                parseRep(rep, tokens, 4);
            } else if (op === 'modcolor') {
                rep.colorMode = tokens[4] || rep.colorMode;
                if (tokens.length >= 6) {
                    const v = parseInt(tokens[5], 10);
                    if (!isNaN(v)) rep.colorArg = v;
                }
            } else if (op === 'modselect') {
                rep.selection = tokens.slice(4).join(' ').trim() || rep.selection;
            } else if (op === 'modmaterial' && tokens.length >= 5) {
                rep.material = tokens[4];
            }
            continue;
        }

        // A molecule command the picture would change and this viewer does not
        // implement is reported once, instead of being dropped in silence. An
        // operation the tables do not know at all is reported too: a script
        // that asks for something this reader has never heard of is exactly the
        // case where silence would look like success.
        const unsupported = UNSUPPORTED_MOL_OPS[op];
        if (unsupported) {
            // Keyed by the sentence, not by the verb: `mol on` and `mol off`
            // are one limitation of the picture and are stated once, exactly as
            // they were before the table was split up.
            note('molop|' + unsupported, unsupported, 'command', currentIndex);
        } else if (!KNOWN_MOL_OPS[op]) {
            note('molop|' + op,
                'mol ' + (op || '(empty)') + ' is not a command this reader implements: it was ignored',
                'command', currentIndex);
        }
    }

    // The default representation is drawn when the script made it part of the
    // picture: it edited it, or it added representations beside it (the
    // reference renderer draws both). A script that only names a structure
    // keeps the viewer's own default drawing.
    for (let mi = 0; mi < scene.molecules.length; mi++) {
        const def = defaultReps[mi];
        if (def && (defaultTouched[mi] || repsAdded[mi] || scene.molecules[mi].reps.length > 0)) {
            scene.molecules[mi].reps.unshift(def);
        }
    }
    if (scriptWarnings.length > 0) scene.warnings = scriptWarnings;

    // The background is resolved now that every `color change rgb` has been
    // read: a name is a palette slot, so an override written anywhere in the
    // script is what the background ends up painted in.
    if (backgroundId >= 0) scene.background = vmdColor(backgroundId, scene);
    else if (backgroundHex) scene.background = backgroundHex;

    // Legacy group list: only representations that name a ColorID colour and
    // select atoms by explicit index, in file order. Selections that need
    // residue metadata are skipped here (they are handled by the scene path).
    for (let mi = 0; mi < scene.molecules.length; mi++) {
        const molecule = scene.molecules[mi];
        for (let ri = 0; ri < molecule.reps.length; ri++) {
            const rep = molecule.reps[ri];
            if (rep.hidden) continue;
            if ((rep.colorMode || '').toLowerCase() !== 'colorid') continue;
            const indices = parseRawIndexList(rep.selection);
            if (indices === null || indices.length === 0) continue;
            const colorId = typeof rep.colorArg === 'number' ? rep.colorArg : 0;
            groups.push({ colorId: colorId, color: vmdColor(colorId, scene), indices: indices });
        }
    }

    return { sourceFile: sourceFile, sourceType: sourceType, groups: groups, scene: scene };
}

/**
 * Atom indices written literally in an `index …` selection, without an atom
 * count to validate against (the structure is not loaded yet when the script is
 * parsed). Returns null when the expression is not an index list.
 */
function parseRawIndexList(selection: string): number[] | null {
    const body = (selection || '').trim();
    // `not index 1 to 5` selects the atoms *outside* that range, which a list
    // of indices cannot express without the atom count. Stripping the `not`
    // (as this did) reported the complement's opposite: the five atoms the
    // script excluded were the ones the group coloured.
    if (/^not\b/i.test(body)) return null;
    const clause = body.match(/^index\s+([\s\S]+)$/i);
    if (!clause) return null;
    const tokens = clause[1].replace(/,/g, ' ').split(/\s+/).filter(function (t) { return t !== ''; });
    const picked: number[] = [];
    let i = 0;
    while (i < tokens.length) {
        const start = parseInt(tokens[i], 10);
        if (isNaN(start)) return null;
        if (i + 1 < tokens.length && /^to$/i.test(tokens[i + 1])) {
            const end = i + 2 < tokens.length ? parseInt(tokens[i + 2], 10) : NaN;
            if (isNaN(end)) return null;
            // No atom count to clamp against here, so an absurd range is
            // rejected outright instead of being expanded.
            const lo = Math.min(start, end), hi = Math.max(start, end);
            if (hi - lo > 1000000) return null;
            for (let k = lo; k <= hi; k++) picked.push(k);
            i += 3;
        } else {
            picked.push(start);
            i += 1;
        }
    }
    return picked;
}

/**
 * Record types that mark a real crystallographic PDB (deposited structures,
 * files exported with an experimental header). A file containing any record
 * outside the bare coordinate set below is treated as such.
 */
const COORDINATE_ONLY_RECORDS: { [record: string]: boolean } = {
    ATOM: true, HETATM: true, CONECT: true, TER: true, END: true,
    MODEL: true, ENDMDL: true, MASTER: true
};

/**
 * True when a PDB is a bare coordinate file whose temperature-factor column
 * carries a per-atom scalar rather than a crystallographic B-factor.
 *
 * The visualization output of this toolchain is exactly that: a PDB with no
 * header records at all, holding a unit index, a per-atom force error or a
 * round-to-round difference in columns 61-66 (see `test/samples/SPEC.md`), so
 * that opening the file — with or without the script that wrote it — shows the
 * structure coloured by that scalar. A file that does carry header records, or
 * whose column is constant, is left alone.
 */
export function hasScalarChannel(content: string, atoms: { beta?: number }[]): boolean {
    const lines = content.split(/\r?\n/);
    let sawAtom = false;
    let chain: string | null = null;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const record = line.substring(0, 6).trim().toUpperCase();
        if (record === '') continue;
        if (!COORDINATE_ONLY_RECORDS[record]) return false;
        if (record !== 'ATOM' && record !== 'HETATM') continue;
        // A stronger marker than "no header" is the toolchain's own numbering:
        // its exports write the atom serial into the residue-number field
        // (`resid` == `serial`) and use one chain. A PDB written by a structure
        // tool or a converter keeps real residue numbering, so a bare file with
        // genuine B-factors is not mistaken for a scalar channel.
        const serial = parseInt(line.substring(6, 11).trim(), 10);
        const resid = parseInt(line.substring(22, 26).trim(), 10);
        if (!isFinite(serial) || !isFinite(resid) || resid !== serial) return false;
        const rowChain = line.substring(21, 22);
        if (chain === null) chain = rowChain;
        else if (rowChain !== chain) return false;
        sawAtom = true;
    }
    if (!sawAtom) return false;
    let min = Infinity;
    let max = -Infinity;
    let count = 0;
    for (let i = 0; i < atoms.length; i++) {
        const beta = atoms[i].beta;
        if (typeof beta !== 'number' || !isFinite(beta)) continue;
        count++;
        if (beta < min) min = beta;
        if (beta > max) max = beta;
    }
    return count >= 2 && max > min;
}

// ============================================================ egg / unit files
// The toolchain writes two metadata files next to a structure it draws eggs
// for: a `unitfile` listing the atoms of every unit (one line per unit, after
// a first line holding the atom count; the unit's atoms are the last
// `:`-separated field, 1-based), and an `eggFile*` whose [eggs] section names
// each egg and the unit numbers it wraps ("U12F1 : 1,10-15") and whose
// [levels] section tags each one. A script's Surf representations select the
// atoms of one egg each, so matching atom sets attaches the names to the
// drawn patches.

/** One egg of an egg file. */
export interface VmdEgg {
    name: string;
    /** The unit numbers the egg wraps, 1-based, in file order. */
    units: number[];
    /** The egg's [levels] tag, when the file carries one. */
    level?: string;
}

/** Parse a `unitfile` into the atoms of every unit (index k = unit k+1,
 *  0-based atom indices), or null when the file holds no units. */
export function parseUnitFile(content: string): number[][] | null {
    const lines = content.split(/\r?\n/);
    const units: number[][] = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line === '') continue;
        const colon = line.lastIndexOf(':');
        if (colon < 0) continue;                       // the leading atom-count line
        const atoms: number[] = [];
        line.substring(colon + 1).split(',').forEach(function (t) {
            const n = parseInt(t.trim(), 10);
            if (!isNaN(n) && n >= 1) atoms.push(n - 1);
        });
        if (atoms.length > 0) units.push(atoms);
    }
    return units.length > 0 ? units : null;
}

/** Parse an `eggFile` ([eggs] names each egg and the unit numbers it wraps as
 *  single indices or inclusive ranges; [levels] tags each egg), or null when
 *  the file has no [eggs] section. */
export function parseEggFile(content: string): VmdEgg[] | null {
    const lines = content.split(/\r?\n/);
    const eggs: VmdEgg[] = [];
    const levels: { [name: string]: string } = {};
    let section = '';
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line === '') continue;
        const head = line.match(/^\[(\w+)\]$/);
        if (head) { section = head[1].toLowerCase(); continue; }
        const sep = line.indexOf(':');
        if (sep < 0) continue;
        const name = line.substring(0, sep).trim();
        const value = line.substring(sep + 1).trim();
        if (!name) continue;
        if (section === 'eggs') {
            const units: number[] = [];
            value.split(',').forEach(function (part) {
                const range = part.trim().match(/^(\d+)\s*-\s*(\d+)$/);
                if (range) {
                    const lo = Math.min(+range[1], +range[2]), hi = Math.max(+range[1], +range[2]);
                    for (let k = lo; k <= hi; k++) units.push(k);
                } else if (/^\d+$/.test(part.trim())) {
                    units.push(parseInt(part.trim(), 10));
                }
            });
            if (units.length > 0) eggs.push({ name: name, units: units });
        } else if (section === 'levels') {
            levels[name] = value;
        }
    }
    if (eggs.length === 0) return null;
    for (let i = 0; i < eggs.length; i++) {
        if (levels[eggs[i].name] !== undefined) eggs[i].level = levels[eggs[i].name];
    }
    return eggs;
}

/**
 * Attach the egg each surface patch draws to that patch, by atom set: an egg's
 * atoms are the union of its units' atoms, and a script's Surf representation
 * selects exactly one egg's atoms. Returns one entry per segment — the matched
 * egg, or null when the patch matches no egg (an egg the script does not draw,
 * such as a whole-structure "full" surface, or no metadata at all).
 */
export function matchEggsToSegments(segments: { indices: number[] }[], eggs: VmdEgg[] | null, units: number[][] | null): (VmdEgg | null)[] {
    const result: (VmdEgg | null)[] = new Array(segments.length).fill(null);
    if (!eggs || !units || eggs.length === 0) return result;
    const eggAtoms: (Set<number> | null)[] = eggs.map(function (e) {
        const set = new Set<number>();
        for (let i = 0; i < e.units.length; i++) {
            const unit = units[e.units[i] - 1];
            if (!unit) return null;                    // a unit number the unitfile does not define
            for (let k = 0; k < unit.length; k++) set.add(unit[k]);
        }
        return set;
    });
    const used: boolean[] = new Array(eggs.length).fill(false);
    for (let s = 0; s < segments.length; s++) {
        const set = new Set<number>(segments[s].indices);
        for (let e = 0; e < eggs.length; e++) {
            const ea = eggAtoms[e];
            if (used[e] || !ea || ea.size !== set.size) continue;
            let same = true;
            ea.forEach(function (a) { if (!set.has(a)) same = false; });
            if (same) { result[s] = eggs[e]; used[e] = true; break; }
        }
    }
    return result;
}
