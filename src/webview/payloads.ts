// Payload shapes exchanged between the host and the webview page, and the
// element colours both sides use.
import {
    MolecularData, NormalMode, OptStep, OptThresholds, LogPathways, VmdScalarLegend, VmdWarning,
    OrbitalLevels, SolventCavity
} from '../types';
import { LogFrame, OrcaFrame, RouteSection, LogChargeSet, LogSummary, FchkOrbitals } from '../parsers/index';

export const ATOM_COLORS: { [key: string]: string } = {
    H: '#FFFFFF', He: '#D9FFFF', Li: '#CC80FF', Be: '#C2FF00', B: '#FFB5B5',
    C: '#909090', N: '#3050F8', O: '#FF0D0D', F: '#90E050', Ne: '#B3E3F5',
    Na: '#AB5CF2', Mg: '#8AFF00', Al: '#BFA6A6', Si: '#F0C8A0', P: '#FF8000',
    S: '#FFFF30', Cl: '#1FF01F', Ar: '#80D1E3', K: '#8F40D4', Ca: '#3DFF00',
    Sc: '#E6E6E6', Ti: '#BFC2C7', V: '#A6A6AB', Cr: '#8A99C7', Mn: '#9C7AC7',
    Fe: '#E06633', Co: '#F090A0', Ni: '#50D050', Cu: '#C88033', Zn: '#7D80B0',
    Ga: '#C28F8F', Ge: '#668F8F', As: '#BD80E3', Se: '#FFA100', Br: '#A62929',
    Kr: '#5CB8D1', Rb: '#702EB0', Sr: '#00FF00', Y: '#94FFFF', Zr: '#94E0E0',
    Nb: '#73C2C9', Mo: '#54B5B5', Tc: '#3B9E9E', Ru: '#248F8F', Rh: '#0A7D8C',
    Pd: '#006985', Ag: '#C0C0C0', Cd: '#FFD98F', In: '#A67573', Sn: '#668080',
    Sb: '#9E63B5', Te: '#D47A00', I: '#940094', Xe: '#429EB0', Cs: '#57178F',
    Ba: '#00C900', La: '#70D4FF', Ce: '#FFFFC7', Pr: '#D9FFC7', Nd: '#C7FFC7',
    Pm: '#A3FFC7', Sm: '#8FFFC7', Eu: '#61FFC7', Gd: '#45FFC7', Tb: '#30FFC7',
    Dy: '#1FFFC7', Ho: '#00FF9C', Er: '#00E675', Tm: '#00D452', Yb: '#00BF38',
    Lu: '#00AB24', Hf: '#4DC2FF', Ta: '#4DA6FF', W: '#2194D6', Re: '#267DAB',
    Os: '#266696', Ir: '#175487', Pt: '#D0D0E0', Au: '#FFD123', Hg: '#B8B8D0',
    Tl: '#A6544D', Pb: '#575961', Bi: '#9E4FB5', Po: '#AB5C00', At: '#754F45',
    Rn: '#428296', Fr: '#420066', Ra: '#007D00', Ac: '#70ABFA', Th: '#00BAFF',
    Pa: '#00A1FF', U: '#008FFF', Np: '#0080FF', Pu: '#006BFF', Am: '#545CF2',
    Cm: '#785CE3', Bk: '#8A4FE3', Cf: '#A136D4', Es: '#B31FD4', Fm: '#B31FBA',
    Md: '#B30DA6', No: '#BD0D87', Lr: '#C70066', Rf: '#CC0059', Db: '#D9004F',
    Sg: '#E00045', Bh: '#E6002E', Hs: '#EB0026',
    // Jmol's table ends at Hs and most copies of it stop at Mt. The remaining
    // ten follow the same transactinide ramp (Avogadro's continuation), so a
    // superheavy atom keeps a real element colour instead of the magenta
    // "unknown element" fallback - both when a file is opened and when one is
    // imported, which read the same table.
    Mt: '#E80026', Ds: '#EA0023', Rg: '#ED0021', Cn: '#EF001E', Nh: '#F2001C',
    Fl: '#F40019', Mc: '#F70016', Lv: '#F90014', Ts: '#FC0011', Og: '#FF000F'
};

/** 导入消息里的原子载荷 (客户端 importStructure 逐项写入 MD.atoms)。 */
export interface ImportAtomPayload {
    element: string;
    x: number;
    y: number;
    z: number;
    color: string;
    /** 该原子是 ghost/哑点 (见 Atom.ghost); 多份拷贝时也必须保留。 */
    ghost?: boolean;
}

/** 导入消息里的键载荷 (索引相对本次导入的原子数组)。 */
export interface ImportBondPayload {
    atom1: number;
    atom2: number;
    order: number;
}

/**
 * Payload of one molecule of a VMD visualization script: the structure the
 * script loads plus every drawing property the script's representations imply.
 * Everything a representation decides is resolved host-side (colours, sphere
 * radii, bond radii, surface patches) so the webview only has to draw it.
 */
export interface VmdAtomPayload {
    element: string;
    x: number;
    y: number;
    z: number;
    color: string;
    beta?: number;
    occupancy?: number;
    /** A ghost/dummy atom of the loaded structure (see `Atom.ghost`). */
    ghost?: boolean;
    /** Sphere size as a multiplier on the viewer's own radius; 0 = not drawn. */
    vmdScale?: number;
    /**
     * Sphere radius in Å from a VDW representation (van der Waals radius times
     * the script's sphere scale), already an absolute size. It takes
     * precedence over `vmdScale`; undefined means the script's sphere is a
     * relative style (or there is none).
     */
    vmdRadius?: number;
    /** The winning rep is CPK: its ball is a normal-sized sphere the View card's CPK scale multiplies. */
    vmdCpk?: boolean;
    /** van der Waals radius in Å — the reference length a `Surf` probe adds to. */
    vdw: number;
    /**
     * Opacity the winning representation's material states: `Opaque` = 1,
     * `Transparent` ≈ 0.45, `Glass` ≈ 0.3. Absent means fully opaque, which is
     * what every material the viewer does not model means.
     */
    vmdOpacity?: number;
    /**
     * A translucent shell drawn around this atom's own opaque sphere, when the
     * script stacks a smaller solid rep under a larger see-through one. Absent
     * on every atom no such pair covers.
     */
    vmdShell?: VmdShellPayload;
    /** The residue topology of the atom, present only when the file states it. */
    atomName?: string;
    resName?: string;
    resSeq?: number;
    chain?: string;
    segName?: string;
}

/** A translucent shell the page draws around an atom's own opaque sphere. */
export interface VmdShellPayload {
    /** Opacity the shell is drawn at (0.30 for Glass, 0.45 for Transparent). */
    opacity: number;
    color: string;
    /** Sphere size as a multiplier on the viewer's own radius (relative styles). */
    scale?: number;
    /** Sphere radius in Å for a VDW shell (an absolute size). */
    radius?: number;
}

export interface VmdBondPayload {
    atom1: number;
    atom2: number;
    order: number;
    /** Cylinder radius in Å from the script; undefined = the viewer's own. */
    vmdR?: number;
    /** Opacity the bond's own material states (see `VmdAtomPayload.vmdOpacity`). */
    vmdOpacity?: number;
}

/** One translucent surface patch (a `Surf` representation). */
export interface VmdSegmentPayload {
    color: string;
    indices: number[];
    probe: number;
    /** The representation that draws the patch ("Surf 3"), the row name the
     *  list falls back to when the patch matches no egg. */
    label?: string;
    /** 0-based index of the representation in the molecule's `reps` list. */
    rep?: number;
    /** The egg this patch draws, when the structure sits next to an egg/unit file. */
    egg?: { name: string; units: number[]; level?: string };
}

export interface VmdRepPayload {
    style: string;
    /** Numeric arguments of the style (`CPK 0.7 0.3 12 12` → [0.7, 0.3, 12, 12]). */
    styleArgs: number[];
    colorMode: string;
    colorArg?: number;
    scaleMin?: number;
    scaleMax?: number;
    material: string;
    selection: string;
    /** Number of atoms this representation selects. */
    atoms: number;
    /**
     * The atoms this representation selects, when it is a proper subset of the
     * molecule. Absent means "every atom", which is what a rep that selects all
     * of them does; the page then highlights the whole structure instead of
     * shipping a list that repeats the atom count.
     */
    indices?: number[];
    /** `mol showrep … off`: kept in the recipe, not drawn. */
    hidden?: boolean;
}

export interface VmdMoleculePayload {
    label: string;
    /** Resolved absolute path of the structure file the script loads. */
    sourceFile: string;
    atoms: VmdAtomPayload[];
    bonds: VmdBondPayload[];
    segments: VmdSegmentPayload[];
    reps: VmdRepPayload[];
    /** What the script asked for that this viewer substituted or dropped. */
    warnings: VmdWarning[];
    /**
     * The scalar colour ramp the molecule's spheres are painted with, when a
     * representation colours them from a scalar channel. The page draws the
     * ramp from it, so the numbers the two ends of the gradient stand for are
     * visible instead of being implied by the colours.
     */
    legend?: VmdScalarLegend;
    /** The molecule's own electronic state, as its file states it. */
    charge?: number;
    multiplicity?: number;
    /** Whether the molecule's bonds were authored rather than perceived. */
    hasExplicitBonds: boolean;
    /** The route and title card of a Gaussian input, for a later Save As. */
    gjfMeta?: MolecularData['gjfMeta'];
    /** Parser warnings of the molecule's file (distinct from `warnings`). */
    parseWarnings?: string[];
    /**
     * Frames the script appended with `mol addfile` (and, when the structure
     * file itself is a multi-frame output, its frames), xyz-only and read
     * against this molecule's atoms — the same table a trajectory document
     * carries, so the page's frame navigation and the script's recipe coexist.
     */
    frames?: TrajectoryFramePayload[];
    /** The files the frames came from, for the panel. */
    frameSource?: string;
}

export interface VmdPayload {
    molecules: VmdMoleculePayload[];
    colorScaleMethod: string;
    /**
     * `color change rgb <id> <r> <g> <b>` overrides, keyed by palette id.
     *
     * The script's own palette edits: the resolved per-atom colours already have
     * them applied, but a representation command re-resolves the rep list, and
     * without these the re-resolved ColorID reps would fall back to the built-in
     * palette. Held here so the port can hand them back to the same resolver.
     */
    colorOverrides?: { [id: number]: string };
    /**
     * The camera and depth settings the script states, so the page opens on the
     * projection and the depth cue the script wrote instead of on this viewer's
     * own default. Both are only a starting value: the View card's controls
     * change them afterwards and the script is never re-read.
     */
    projection?: 'perspective' | 'orthographic';
    depthCue?: boolean;
    depthCueStart?: number;
    depthCueEnd?: number;
    /** What the script itself asked for that this viewer substituted or dropped. */
    warnings: VmdWarning[];
}

/** Everything one structure file contributes, whichever way it was reached. */
export interface LoadedStructure {
    data: MolecularData;
    frames: (LogFrame | OrcaFrame)[];
    /**
     * The xyz-only frame table of a file that is itself a trajectory (a binary
     * XTC/TRR/DCD, a multi-frame LAMMPS dump). A VMD `mol new` naming such a
     * file gets the same frame stepper an appended `mol addfile` gets; without
     * this field the scene kept only the first geometry.
     */
    trajectoryFrames?: TrajectoryFramePayload[];
    optSteps?: OptStep[];
    normalModes?: NormalMode[];
    routes?: RouteSection[];
    optThresholds?: OptThresholds;
    /** The population analyses and the job results a log states (see
     *  `LogChargeSet` / `LogSummary`); absent for every other format. */
    charges?: LogChargeSet[];
    summary?: LogSummary[];
    /** The last eigenvalue dump a log states and the solvation cavity a log or
     *  a checkpoint describes: what the level diagram and the cavity card
     *  draw. A log states energies only, so `orbitals` (the coefficients
     *  included) is set by a formatted checkpoint alone. */
    orbitalLevels?: OrbitalLevels;
    orbitals?: FchkOrbitals;
    cavity?: SolventCavity;
    /** A relaxed scan and/or an IRC path: the structures along one coordinate,
     *  which take the convergence card's place. */
    pathways?: LogPathways;
    logSource?: string;
    error?: string;
}

/**
 * One frame of a binary trajectory, compact enough to inline in the page.
 *
 * The frames of a log or an XYZ carry a whole atom object list because they can
 * change composition. A trajectory cannot: every frame has the atoms of the
 * topology, so only the coordinates travel and the page pairs them with the
 * element template it already has. That keeps a 500-frame run from being
 * serialised as half a million element names.
 */
export interface TrajectoryFramePayload {
    stepLabel: string;
    /** `[x0, y0, z0, x1, …]`, Angstrom. */
    xyz: number[];
    cell?: number[][];
    time?: number;
    step?: number;
    /** Single-point energy of a frame that came from a program output, for the
     *  convergence charts; absent for a binary trajectory's frames. */
    energy?: number;
    /** The optimizer step an output frame belongs to (1-based), when it states one. */
    optStep?: number;
    /** The scan point a frame belongs to, when the output is a relaxed scan. */
    scanPoint?: number;
}

/** A trajectory and the template structure its frames are drawn with. */
export interface TrajectoryDocument {
    data: MolecularData;
    trajectoryFrames: TrajectoryFramePayload[];
}
