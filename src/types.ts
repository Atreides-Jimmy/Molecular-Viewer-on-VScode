export interface Atom {
    element: string;
    x: number;
    y: number;
    z: number;
    index: number;
    /**
     * A ghost atom: the coordinates of an atom without a nucleus, electrons or
     * bonds. `element` still names the atom the ghost stands for, because that
     * is what a counterpoise calculation needs (`C-Bq` in Gaussian, `C:` in
     * ORCA); a bare dummy point has `element === 'X'`.
     *
     * A ghost never carries a bond, never counts in a formula or an electron
     * count and is skipped by bond perception — every one of those rules is
     * keyed off `isGhostAtom`, so a structure cannot end up with a ghost that
     * some pass treats as a real atom and another does not.
     */
    ghost?: boolean;
    occupancy?: number;
    // PDB columns 61-66. Not a B-factor: the visualization toolchain writes an
    // arbitrary per-atom scalar (unit index, force error, …) into that column,
    // so it is kept as a plain number the viewer can colour by.
    beta?: number;
    baseIdx?: number;
    cellI?: number;
    cellJ?: number;
    cellK?: number;
    /**
     * The atom-site label the file gave the asymmetric-unit site this atom was
     * expanded from (`C12`, `O1W`). Only the CIF parser writes it — the other
     * formats have no labels — and it travels on the atom, so the passes that
     * rebuild `baseAtoms` (delete, disorder removal) keep site and label
     * together instead of relying on a parallel array staying aligned.
     */
    siteLabel?: string;
    /**
     * The asymmetric-unit site this cell atom is an image of (`asymIdx`, an
     * index into `CrystalData.asymAtoms`) and the operation that placed it
     * (`symOp`, an index into `CrystalData.symmetryOps`). The pair is what
     * answers "where did this atom come from" for a tooltip or a site table, and
     * both parsers write it while expanding, so it is exact rather than
     * reconstructed by re-running the expansion. Absent on a structure that
     * never had an asymmetric unit to begin with.
     */
    asymIdx?: number;
    symOp?: number;
    /**
     * POSCAR "Selective dynamics" flags for this atom, one letter per axis
     * (`T T F`). Kept verbatim so a read-save-read round trip states exactly
     * what the file stated; the viewer itself has no use for the constraint.
     */
    constraint?: string;
    /**
     * The file's disorder group (`_atom_site_disorder_group`), when it states
     * one. Empty/undefined means "not part of any group". The page uses it to
     * show one component of a disordered site at a time; it is never inferred
     * from occupancy, because two groups can each be fully occupied in
     * different parts of a structure and occupancy alone cannot tell them apart.
     */
    disorderGroup?: string;
    /**
     * Anisotropic displacement tensor from `_atom_site_aniso_U_*`, in the
     * Cartesian frame of the cell (Angstrom squared), as
     * `[U11, U22, U33, U12, U13, U23]`.
     *
     * The parser rotates the tensor with every symmetry operation it places an
     * image under, so the value on a cell atom describes *that image*: an atom
     * on a general position of a cubic group has a different orientation from
     * its symmetry mates, which is exactly what an ORTEP drawing shows. Absent
     * on every atom whose site the file lists no aniso record for.
     */
    uAniso?: number[];
    /**
     * The topology fields a residue-aware selection needs: the atom name as the
     * file writes it (`CA`, `H1`, `SG`), the residue name (`ALA`, `HOH`, `LIG`),
     * the residue sequence number (`42`), the chain id (`A`) and the segment
     * name (a MOL2 `SUBSTRUCTURE` name, a PDB segment when one is stated).
     *
     * These are all *optional* and are filled only by the formats that state
     * them — a PDB `ATOM`/`HETATM` record, a MOL2 atom row plus its
     * `SUBSTRUCTURE` block, a CIF `_atom_site_label` / `_atom_site_label_comp_id`
     * / `_atom_site_label_seq_id` / `_atom_site_label_asym_id` columns. A format
     * without residue structure (XYZ, Gaussian output, POSCAR) leaves them
     * undefined, and the payload carries them only when present, so nothing
     * downstream pays for a field the file never stated.
     *
     * `resSeq` is a number because VMD's `resid` compares it as one (`resid 42`
     * and `resid 42 to 50`); a PDB's blank or hybrid-36 sequence number is left
     * undefined rather than read as 0, which would make every unnumbered atom
     * answer `resid 0`.
     */
    atomName?: string;
    resName?: string;
    resSeq?: number;
    chain?: string;
    segName?: string;
}

export interface Bond {
    atom1: number;
    atom2: number;
    order: number;
    crossCell?: boolean;
    shift?: [number, number, number];
    /**
     * `_geom_bond_valence` as the file states it, when it states one. A bond
     * valence is not a bond order — it is the share of an atom's valence this
     * bond carries, so a single bond is 1 and a delocalised one can be 1.5 —
     * and it is kept verbatim so a read-save-read round trip says what the
     * file said instead of a number the viewer guessed.
     */
    valence?: number;
}

/**
 * One atom site exactly as the file lists it — the asymmetric unit — together
 * with the symmetry operations that actually placed an image of it.
 *
 * `baseAtoms` is the *expanded* cell: every site multiplied by every operation
 * and deduplicated. That is what the viewer draws, but it cannot answer "what
 * does the file itself contain", which is the question a save-back to CIF has
 * to answer (writing the expanded cell under the full operation list would
 * expand it again on the next read). Keeping the original sites alongside makes
 * that answerable without re-reading the file.
 *
 * Nothing but the parser writes this. Every other pass may read it; a pass that
 * edits coordinates must keep editing `baseAtoms`, because the asymmetric unit
 * is a record of the file, not of the session.
 */
export interface AsymAtom {
    element: string;
    /** Site label as written (`C12`, `O1W`); empty when the file has none. */
    label: string;
    /** Cartesian position of the site (the identity image), in Angstrom. */
    x: number;
    y: number;
    z: number;
    /** Fractional position as listed, wrapped into [0, 1). */
    frac: [number, number, number];
    /** Position in `asymAtoms` — the index an `asymBonds` entry refers to. */
    index: number;
    occupancy?: number;
    /**
     * Indices into `CrystalData.symmetryOps` whose image of this site survived
     * deduplication, in increasing order. A site on a special position lists
     * fewer operations than the file declares; a site whose images all landed
     * on atoms already placed (a duplicate site) lists none. Identity is index 0
     * only when the file happens to list it first.
     */
    symmetryOps: number[];
    /** `_atom_site_disorder_group` for this site, when the file states one. */
    disorderGroup?: string;
    /**
     * The site's residue topology as the file lists it (`label_comp_id`,
     * `label_seq_id`, `label_asym_id`), when it states one. Kept on the
     * asymmetric unit as well as on every image, so a save-back writes the
     * residue a selection names and the switch between expansions does not
     * lose it.
     */
    resName?: string;
    resSeq?: number;
    chain?: string;
    /**
     * The site's anisotropic displacement tensor as the file lists it
     * (`[U11, U22, U33, U12, U13, U23]`, Cartesian Angstrom squared), before
     * any symmetry rotation. Every image in `baseAtoms` carries its own rotated
     * copy; this is the one a save-back can write verbatim.
     */
    uAniso?: number[];
}

/**
 * What a file's space-group *name* says against what its own symmetry table
 * says, when the two disagree.
 *
 * The file's operations stay authoritative — they are what the coordinates were
 * written for — so this is a report, not a correction. Both counts are the
 * expansion each statement produces from the same sites, which is what makes
 * the disagreement visible as a number (`P 1 21/c 1` gives 4 ops and 24 atoms,
 * the file's 1 op gives 12).
 */
export interface CrystalSymmetryCheck {
    /** The name the file states, as written. */
    declared: string;
    /** The table's Hermann-Mauguin symbol for the setting it matched. */
    symbol: string;
    /** The setting the table chose, described (`origin choice 2`). */
    settingLabel: string;
    /** The space-group number of that setting. */
    number: number;
    /** The operations the file itself lists. */
    fileOps: string[];
    /** The operations the declared name stands for. */
    tableOps: string[];
    /** Atoms the file's operations expand the listed sites to. */
    fileAtoms: number;
    /** Atoms the name's operations would expand the same sites to. */
    tableAtoms: number;
}

/**
 * The cell the declared name stands for, expanded from the same asymmetric
 * unit, kept so the page can offer a one-time switch when `CrystalSymmetryCheck`
 * finds the file and its name inconsistent. `baseAtoms`/`asymAtoms` are a
 * complete alternative expansion, not a transform of the file's.
 */
export interface CrystalSymmetryAlternative {
    ops: string[];
    symbol: string;
    settingLabel: string;
    baseAtoms: Atom[];
    asymAtoms: AsymAtom[];
}

export interface CrystalData {
    a: number;
    b: number;
    c: number;
    alpha: number;
    beta: number;
    gamma: number;
    latticeVectors: number[][];
    spaceGroup?: string;
    symmetryOps: string[];
    /**
     * Where the operations came from: the file's own symmetry table, or the
     * built-in space-group table consulted because the file stated only a
     * space-group name. Absent on formats that carry no operations at all.
     */
    symmetrySource?: 'file' | 'builtin';
    /** Set when the file states operations *and* a name the table knows, and
     * the two expansions disagree. The file's operations are still used. */
    symmetryCheck?: CrystalSymmetryCheck;
    /** The name's expansion, offered by the page as a one-time switch. */
    symmetryAlternative?: CrystalSymmetryAlternative;
    baseAtoms: Atom[];
    baseBonds: Bond[];
    /**
     * The asymmetric unit the file lists (see `AsymAtom`). Optional because
     * only the formats that state symmetry fill it: a POSCAR or a VESTA file is
     * already one cell with no operations, and a cube file has no cell at all.
     */
    asymAtoms?: AsymAtom[];
    /**
     * Bonds among `asymAtoms`, by their `index`. Present only when a format
     * states bonds for the asymmetric unit itself; a CIF's `_geom_bond` loop is
     * expanded into the base cell instead (see `fileBonds`), so this stays
     * undefined rather than being invented.
     */
    asymBonds?: Bond[];
    /**
     * The bonds the file itself states (`_geom_bond` in a CIF, the `Bonds`
     * section of a LAMMPS data file), already expanded into `baseAtoms` indices
     * with the periodic image each bond points at.
     *
     * This is evidence, not the session's bond list: `baseBonds` stays the
     * geometry-perceived list, and the page merges this table over it once, on
     * the first rebuild. The table states which of the detected bonds the file
     * agrees with and with what order; a bond the table lists that perception
     * did not find is reported, not drawn, because a single bad row must not
     * replace the picture the structure's geometry supports.
     *
     * An entry's `order` is 0 when the table lists the bond but states no order
     * (`_geom_bond_order` absent or missing for that row): the file has said
     * nothing about the order, and the perceived one stands.
     */
    fileBonds?: Bond[];
    /**
     * How many whole molecules (finite connected components) the unit cell
     * contains — the crystallographic Z for a molecular crystal. Written only
     * by the page's `rebuildCrystal` as a session observation on its own copy;
     * it is never part of the payload and the host never reads it. A cell whose
     * only component is an infinite network (a framework, diamond) stays
     * without a meaningful Z, which the page shows by omitting the line.
     */
    moleculeCount?: number;
}

export interface GjfMeta {
    link0Lines: string[];
    routeLine: string;
    titleLines: string[];
    chargeMultLine: string;
    afterConnectContent: string;
    /**
     * Which file the header was read from.
     *
     * A Gaussian input states its own Link 0 section and route card, and a save
     * hands them back exactly as they stood — that is `'gjf'`, the default when
     * the field is absent. A LOG carries the same two things as an *echo*: the
     * `%mem`/`%nproc`/`%chk` lines Gaussian printed back and the route card of
     * the job it ran. They are inherited for a save so a re-run starts from the
     * resources and keywords the job actually used, but the echo is a
     * description of a job that has already finished, not an input file, so the
     * two cases differ in what a reader may do with them: a log's `%chk` names a
     * file on the machine that ran the job, and the save dialog says so.
     */
    origin?: 'gjf' | 'log';
}

export interface AtomGroup {
    colorId: number;
    color: string;
    indices: number[];
}

/** One `mol addrep` block of a VMD visualization script. */
export interface VmdRep {
    /** `mol representation <style>` — CPK, Surf, Licorice, VDW, Lines, … */
    style: string;
    /** Numeric arguments of the representation (sphere scale, bond radius, …). */
    styleArgs: number[];
    /** `mol color <mode>` — Beta, ColorID, Name, Element, … */
    colorMode: string;
    /** Argument of the color mode (the ColorID index when colorMode is ColorID). */
    colorArg?: number;
    /** Raw `mol selection` expression. */
    selection: string;
    /** `mol material` — Opaque, Transparent, … */
    material: string;
    /** `mol scaleminmax <mol> <rep> <min> <max>` colour-scale range, if written. */
    scaleMin?: number;
    scaleMax?: number;
    /** `mol showrep <mol> <rep> off` — kept in the recipe, not drawn. */
    hidden?: boolean;
}

/**
 * What a reported difference between a script and the picture is about.
 *
 * A script states a drawing recipe; where this viewer cannot reproduce a part
 * of it, the substitution is reported instead of applied in silence (the
 * project's rule: report, never silently replace). The kind is what lets the
 * panel group the reports — every unimplemented style is one group, every
 * unread command is another — and jump from a report to the representation or
 * the molecule it is about.
 */
export type VmdWarningKind =
    | 'style'
    | 'color'
    | 'material'
    | 'selection'
    | 'command'
    | 'file';

/** One statement of a script this viewer could not honour, and what it is about. */
export interface VmdWarning {
    /** The sentence the panel shows. */
    text: string;
    /** Which family of statement was substituted or dropped. */
    kind: VmdWarningKind;
    /**
     * 0-based index of the representation the report is about, in the
     * molecule's `reps` list — the row the representations card selects.
     */
    rep?: number;
    /** 0-based index of the molecule the report is about, in `scene.molecules`. */
    molecule?: number;
}

/** One trajectory file a script appends with `mol addfile`. */
export interface VmdFrameFile {
    /** File as written (`traj.dcd`), resolved against the script. */
    file: string;
    /** `type` argument, when the script states one. */
    type: string;
    /** `first` frame of the file to load (0-based); absent = the first. */
    first?: number;
    /** `last` frame (0-based, -1 = the last frame); absent = the last. */
    last?: number;
    /** `step` frame stride; absent = every frame. */
    step?: number;
}

/** One `mol new` molecule of a VMD visualization script. */
export interface VmdMolecule {
    /** File the script loads (`mol new <file>`). */
    sourceFile: string;
    /** `mol new … type <t>`, empty when the script relies on the extension. */
    sourceType: string;
    /** Display label (source file name, plus the molecule ordinal). */
    label: string;
    reps: VmdRep[];
    /** `mol addfile` files, in the order the script appends their frames. */
    frameFiles?: VmdFrameFile[];
    /**
     * `mol new … first <n> last <n> step <n>`: the frame range of a structure
     * file that itself holds several frames. A single-frame file ignores it,
     * exactly as the reference renderer does.
     */
    firstFrame?: number;
    lastFrame?: number;
    frameStep?: number;
    /**
     * `mol new … filebonds <0|1>`: whether the file's own bond records (PDB
     * `CONECT`, a MOL2 bond block, a CIF `_geom_bond` loop) are used. Absent
     * means the reference renderer's default, which is to use them.
     */
    fileBonds?: boolean;
    /**
     * `mol new … autobonds <0|1>`: whether bonds are perceived from the
     * geometry when the file states none. Absent means the default, which is to
     * perceive them.
     */
    autoBonds?: boolean;
}

/**
 * The colour-scale range a script's scalar colouring actually uses, and where
 * that range came from.
 *
 * A `mol color Beta` (or Occupancy/Index/Position/Mass) representation paints
 * every atom from one number, and the picture is unreadable without knowing
 * which numbers the two ends of the ramp stand for. The host resolves the range
 * while it resolves the colours, so the page can draw the same ramp it painted
 * the atoms with instead of guessing one.
 */
export interface VmdScalarLegend {
    /** `mol color <mode>` the range belongs to (Beta, Occupancy, Index, …). */
    mode: string;
    /** Low end of the ramp in use. */
    min: number;
    /** High end of the ramp in use. */
    max: number;
    /** `script` when `mol scaleminmax` stated it, `data` when the selection did. */
    source: 'script' | 'data';
    /**
     * The `color scale method` the ramp was drawn with: 'RGB', 'BGR', or
     * 'OTHER' when the script asked for a method this viewer does not
     * implement (RYB, HSV) and the RGB ramp was drawn in its place.
     */
    method: 'RGB' | 'BGR' | 'OTHER';
    /** The method the script wrote, when it is not the one drawn. */
    writtenMethod?: string;
    /** The representation that owns the range (its scalar colour wins). */
    rep: number;
}

/** Everything a VMD visualization script says about how to draw the structure. */
export interface VmdScene {
    molecules: VmdMolecule[];
    /** `color Display Background <name>` — a colour name or #rrggbb. */
    background?: string;
    /** `color scale method <name>` — RGB is the only one implemented. */
    colorScaleMethod: string;
    /** `color change rgb <id> <r> <g> <b>` overrides, keyed by colour id. */
    colorOverrides?: { [id: number]: string };
    /**
     * `display projection Perspective|Orthographic` — the camera the script
     * opened its scene in. Absent when the script never states one, in which
     * case the viewer's own default (perspective) stands and the View card's
     * control starts there.
     */
    projection?: 'perspective' | 'orthographic';
    /**
     * `display depthcueing <0|1>` (and the `display depthcue <0|1>` spelling some
     * scripts use) — whether the reference renderer fades distant geometry
     * toward the background. Absent when the script states none.
     */
    depthCue?: boolean;
    /**
     * `display depthcue start <f>` / `end <f>`: the near and far fractions of
     * the view distance where the fade begins and completes. Absent when the
     * script states neither, in which case the reference renderer's own defaults
     * (0.5 and 1.0) are used.
     */
    depthCueStart?: number;
    depthCueEnd?: number;
    /**
     * Statements in the script this viewer cannot honour (a trajectory appended
     * with `mol addfile`, a molecule hidden with `mol off`, an unresolved Tcl
     * variable in a path …). Reported in the panel and the status bar instead
     * of being dropped in silence.
     *
     * Structured since 1.0.6: each entry names what family of statement it is
     * about and, where it is about one, the representation and the molecule,
     * so the panel can group the reports and jump to what they describe.
     */
    warnings?: VmdWarning[];
}

export interface OptStep {
    step: number;
    energy?: number;
    maxForce?: number;
    rmsForce?: number;
    maxDisplacement?: number;
    rmsDisplacement?: number;
}

/**
 * The convergence targets the program itself states in its output.
 *
 * The convergence panel draws them as dashed target lines. They are read from
 * the file instead of being hard-coded per program, because the same program
 * can be told to converge tighter (ORCA's `TolMaxG`/`TolRMSD`, a Gaussian
 * `opt=(tight)` route) and a chart that drew the default tolerances would then
 * show a curve crossing the wrong line. A program that states none gets no
 * lines at all rather than a borrowed scale.
 */
export interface OptThresholds {
    /** Hartree/Bohr — largest single force component allowed at convergence. */
    maxForce?: number;
    /** Hartree/Bohr — RMS force allowed at convergence. */
    rmsForce?: number;
    /** Bohr — largest single displacement of the last step. */
    maxDisplacement?: number;
    /** Bohr — RMS displacement of the last step. */
    rmsDisplacement?: number;
}

/**
 * One point of a relaxed potential-energy-surface scan.
 *
 * A scan drives one internal coordinate through a series of values and lets the
 * optimiser relax everything else at each of them, so a point is not an
 * optimisation step: it is the *converged* geometry of one scan value, with the
 * energy and the forces printed at that geometry. The intermediate steps a
 * point took are counted (`steps`) and the frames are kept in the viewer, but
 * the number that belongs to a point is the one its own optimisation ended on.
 */
export interface ScanPoint {
    /** 1-based scan point, as the file numbers it. */
    point: number;
    /** Total energy of the optimized geometry, Hartree. */
    energy?: number;
    /** Largest force component at that geometry, Hartree/Bohr. */
    maxForce?: number;
    /** RMS force at that geometry, Hartree/Bohr. */
    rmsForce?: number;
    /** Largest displacement of the point's last step, Bohr. */
    maxDisplacement?: number;
    /** RMS displacement of the point's last step, Bohr. */
    rmsDisplacement?: number;
    /** Optimizer steps this point needed (absent when the file printed none). */
    steps?: number;
    /** 0-based index of the frame holding the point's optimized geometry. */
    frame?: number;
    /** True when the point's own optimisation reached its stationary point. */
    converged?: boolean;
    /** Value of the scanned coordinate at this point (see `ScanResult.coord`). */
    coord?: number;
}

/** The scanned coordinate a run drives, as the file names it. */
export interface ScanCoordinate {
    /** `R(1,6)` or `D(4,3,5,6)` — the internal coordinate, as printed. */
    label: string;
    /** Angstrom for a bond length, degrees for an angle or a dihedral. */
    unit: 'A' | 'deg';
}

/** A relaxed scan: its points, in the order the file took them. */
export interface ScanResult {
    points: ScanPoint[];
    /** How many points the run set out to take, when it said so. */
    total?: number;
    /** The coordinate the scan drives, when the file names it. */
    coord?: ScanCoordinate;
}

/** The half of an IRC path a sequence of points was computed along. */
export type IrcDirection = 'forward' | 'reverse';

/** One point of one IRC path. */
export interface IrcPoint {
    /** Path series, 1-based in file order: the file's own `Path Number` for a
     *  single IRC job; sequential when a `--Link1--` file runs the analysis
     *  twice and both runs would otherwise claim path 1. */
    path: number;
    /** 0-based point number on that path, as printed (`Point Number`). */
    point: number;
    /** Energy at that point, Hartree. */
    energy?: number;
    /** 0-based index of the frame holding the point's geometry. */
    frame?: number;
}

/**
 * One IRC calculation: the path halves it printed and the transition state the
 * path starts from. A file can hold several (`--Link1--`), and each is shown as
 * one joined reaction path rather than one chart per half.
 */
export interface IrcRun {
    /** Path series numbers of this run, in the order the file printed them. */
    paths: number[];
    /** 0-based frame index of the transition-state geometry printed before the
     *  path began, when the file printed one. It is the barrier both halves
     *  start from, so the joined path passes through it once. */
    tsFrame?: number;
    /** Energy of that geometry, Hartree. */
    tsEnergy?: number;
}

/** An intrinsic-reaction-coordinate run: every point of every path. */
export interface IrcResult {
    points: IrcPoint[];
    /** One entry per path, in the order the file printed them. */
    paths: { path: number; count: number; dir?: IrcDirection }[];
    /** One entry per IRC calculation, in file order. */
    runs: IrcRun[];
}

/**
 * The two dimensional analyses a Gaussian output can carry beside its
 * optimisation series: a relaxed scan and an IRC path.
 *
 * Both are sequences of *structures along a coordinate*, which is why they are
 * carried together and shown instead of the convergence panel — the panel that
 * plots optimiser steps would plot every step of every scan point as one
 * series, which is not a convergence at all.
 */
export interface LogPathways {
    scan?: ScanResult;
    irc?: IrcResult;
}

export interface NormalMode {
    index: number;
    frequency: number;
    symmetry?: string;
    reducedMass?: number;
    forceConstant?: number;
    irIntensity?: number;
    displacements: number[][];
}

/**
 * One sphere of a solvation cavity, in Angstrom: the centre the program placed
 * it at and the radius it gave it.
 */
export interface CavitySphere {
    x: number;
    y: number;
    z: number;
    r: number;
}

/**
 * The solvent cavity a file states.
 *
 * A formatted checkpoint lists the spheres themselves (`PCM-SphereRadii` and
 * `PCM-SphereLoc`), which is what the viewer draws. A log states the *cavity*,
 * not its spheres: the type, the solvent, how many spheres the algorithm used
 * and the area and volume it measured. Both are kept in this one shape so the
 * panel can describe either without asking which file it came from, and
 * `spheres` absent is what tells it that nothing can be drawn.
 */
export interface SolventCavity {
    spheres?: CavitySphere[];
    /**
     * The solvation model the job ran: `SMD`, `PCM`, `CPCM`, `IEFPCM`, … — from
     * the route's `SCRF=(…)` or, when the route names none, the model named by
     * the continuum banner the file prints.
     */
    model?: string;
    /** `Scaled VdW (van der Waals Surface) (Alpha=1.100)` — the file's own words. */
    type?: string;
    solvent?: string;
    /** The scaling factor the cavity type states, when it states one. */
    alpha?: number;
    /** Surface area in Angstrom squared, when the file states it. */
    area?: number;
    /** Volume in Angstrom cubed, when the file states it. */
    volume?: number;
    /** How many spheres the file says the cavity has. */
    sphereCount?: number;
    /** Where the numbers came from — a checkpoint lists the spheres, a log does not. */
    source: 'fchk' | 'log';
}

/**
 * A set of orbital energies with the occupation the file implies.
 *
 * A log prints an eigenvalue dump per SCF and never the coefficients; a
 * formatted checkpoint prints the coefficients and no occupations. Both arrive
 * in this shape so the level diagram can be drawn from either, and only the
 * checkpoint's orbitals can become a surface.
 */
export interface OrbitalSpinLevels {
    /** `Alpha` or `Beta`, as the file names it. */
    label: string;
    /** Orbital energies in Hartree, in the file's own order. */
    energies: number[];
    /** Per-orbital occupation (2, 1 or 0). */
    occupations: number[];
    /** How many of the orbitals are occupied. */
    occupied: number;
}

/** What a file says about its orbitals, without the coefficients. */
export interface OrbitalLevels {
    spins: OrbitalSpinLevels[];
    /** True when the file printed no beta block. */
    closedShell: boolean;
    /** 0-based index of the frame whose SCF the eigenvalues describe, in the
     *  final frame list. A log prints one dump per SCF and the panel draws the
     *  last, so this is the geometry the run ended on; a checkpoint states no
     *  frame (its orbitals belong to its one geometry). */
    frame?: number;
}

/**
 * One geometry of a multi-step output, before the host turns it into a frame.
 *
 * A CP2K molecular-dynamics run, an ABACUS `MD_dump` and a Quantum ESPRESSO
 * output that prints one `ATOMIC_POSITIONS` block per ionic step all describe
 * one system over time. The parser keeps those geometries here — Cartesian
 * coordinates only, because every frame of a document shares the elements and
 * bonds of the structure itself — and the host gives them the frame list a
 * binary trajectory already has. A file that states a single geometry carries
 * no array at all, so nothing downstream changes for it.
 */
export interface StructureStep {
    /** The step the file names (`MD step 12`, `Step 3`), for the frame list. */
    label: string;
    /** Cartesian coordinates in Angstrom, `3 * atoms.length` numbers. */
    xyz: number[];
    /** The cell that geometry was computed in, in Angstrom, when the file states one. */
    lattice?: number[][];
}

export interface MolecularData {
    atoms: Atom[];
    bonds: Bond[];
    title: string;
    hasExplicitBonds: boolean;
    /**
     * Bonds the file states *beside* the table `bonds` holds, where the table
     * is not the whole truth about the structure.
     *
     * A PDB's `SSBOND` records are the case this exists for: they name a
     * disulfide by residue, not the structure's bond list, so they must be
     * added to what bond perception finds instead of replacing it — stating
     * them as `hasExplicitBonds` would have claimed the file lists every bond,
     * and a protein would have opened with two bonds. `ensureBonds` merges them
     * over the perceived set and clears the field, so nothing downstream ever
     * sees a half-stated structure.
     */
    statedBonds?: Bond[];
    filePath?: string;
    gjfMeta?: GjfMeta;
    charge?: number;
    multiplicity?: number;
    atomGroups?: AtomGroup[];
    /**
     * Things the parser had to work around, in the file's own terms ("no
     * symmetry operations in the file: read as P1"). The viewer shows them as
     * one line in the structure panel; they are never a substitute for the
     * structure itself, only an explanation of what it is.
     *
     * A parser reports a problem here instead of throwing or silently
     * substituting a default: a CIF whose cell is missing comes back as an
     * empty structure with a warning, not as a structure with a 1 A cube.
     */
    warnings?: string[];
    /** Present when the structure was loaded through a VMD visualization script. */
    vmd?: VmdScene;
    crystal?: CrystalData;
    /**
     * Present when the structure was read together with a molecular-dynamics
     * trajectory. The frames themselves live on the document (the viewer's
     * frame list), not here; this only records where they came from and what
     * the reader had to assume or leave out.
     */
    trajectory?: TrajectoryInfo;
    /**
     * The further geometries a multi-step output states, in file order, when it
     * states more than one (a molecular-dynamics run, a variable-cell
     * relaxation). Absent on every file whose geometry is one structure.
     *
     * `atoms` is the geometry the parser chose to show — the last complete step
     * for CP2K and ABACUS, the converged block for Quantum ESPRESSO — and the
     * host opens the first of these steps as frame 1, exactly as it does for a
     * binary trajectory.
     */
    steps?: StructureStep[];
    /** How many geometries the file holds, before the sampling above. */
    stepsInFile?: number;
}

/** What a trajectory file contributes, beside the frames themselves. */
export interface TrajectoryInfo {
    /** `xtc`, `trr`, `dcd` or `lammps-dump`. */
    format: string;
    /** The trajectory file's base name. */
    source: string;
    /** The topology file that named the elements and bonds, when one was paired. */
    topology?: string;
    /** Frames the file states, before the viewer's sampling limit. */
    framesInFile: number;
    /** Whether the viewer kept only an evenly spaced subset of the frames. */
    sampled: boolean;
    /** Whether the file ended in an incomplete record. */
    truncated: boolean;
}

/**
 * Whether an atom is a ghost (a position with no nucleus, electrons or bonds).
 *
 * Two spellings mean the same thing, and every pass in the extension and in the
 * page asks this one question rather than testing either: the `ghost` flag, and
 * the dummy element `X` that every file format without a ghost concept writes
 * (`X`, `Bq`, `Du`, `DA`, `Xx`, `q` — the parsers all normalise to `X`). The
 * page carries the same predicate in its own script (the viewer's client code
 * is inlined, so it cannot import this one); the two are kept identical.
 */
export function isGhostAtom(a: { element?: unknown; ghost?: unknown } | null | undefined): boolean {
    if (!a) return false;
    if (a.ghost === true) return true;
    return a.element === 'X';
}
