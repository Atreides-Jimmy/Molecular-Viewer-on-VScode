// Load and parse one structure file the way the VMD scene and the Diff/Import
// paths consume it.
import * as vscode from 'vscode';
import * as fs from 'fs';
import { MolecularData } from '../types';
import {
    detectBinaryTrajectory, parseFile, parseLogFile, parseStructuredProgramOutput,
    parseFchk, isTrajectoryFileName, looksLikeBinaryTrajectory, FchkResult, orbitalLevelsOf,
    parseXyzTrajectory, isExtXyz, LogFrame, LogSummary, isLammpsDump, parseLammpsDumpTrajectory
} from '../parsers/index';
import { ensureBonds } from '../tools/bondDetector';
import { LoadedStructure } from './payloads';
import { buildParseOptions, applySetupWarnings } from './parseSetup';
import { loadBinaryTrajectoryDocument, loadDumpTrajectoryDocument, loadStructureStepsDocument } from './trajectoryDocuments';
import { decodeText } from './loading';

/** A checkpoint read through the workspace API is buffered whole; refuse the ones that cannot be. */
const FCHK_BUFFER_LIMIT = 256 * 1024 * 1024;

/**
 * Read a formatted checkpoint without turning it into a string.
 *
 * `loadStructureFile` follows the VMD/Diff/Import path, but a checkpoint can
 * be most of a gigabyte: it is streamed from disk exactly like the
 * direct-open reader, and only the small arrays are kept. A non-local URI has
 * no path `fs` can open, so it is read through the workspace API and refused
 * above the buffer limit rather than allocating the whole file.
 *
 * The result carries everything the file states about this structure, not
 * only its geometry: the population analyses, the headline results and the
 * orbital/cavity data travel with it, so a `mol new` naming a checkpoint
 * opens with the same cards a direct open shows (see `openFchkDocument`).
 */
export async function loadFchkStructure(
    uri: vscode.Uri,
    fileName: string,
    report?: (fraction: number, message?: string) => void
): Promise<LoadedStructure> {
    let size = 0;
    try {
        size = (await vscode.workspace.fs.stat(uri)).size || 0;
    } catch {
        size = 0;
    }
    let result: FchkResult;
    if (uri.scheme === 'file') {
        let lastPercent = -1;
        result = await parseFchk(fs.createReadStream(uri.fsPath, { highWaterMark: 1 << 16 }), {
            size,
            path: uri.fsPath,
            onProgress: (read) => {
                if (!report || size <= 0) return;
                const percent = Math.min(99, Math.floor((read / size) * 100));
                if (percent === lastPercent) return;
                lastPercent = percent;
                report(percent / 100, 'Reading the checkpoint · ' + percent + '%');
            }
        });
    } else {
        if (size > FCHK_BUFFER_LIMIT) {
            throw new Error('this formatted checkpoint is ' + Math.round(size / (1024 * 1024)) +
                ' MB and is not a local file: it can only be read through the workspace file API, ' +
                'which would hold all of it in memory at once');
        }
        const bytes = await vscode.workspace.fs.readFile(uri);
        result = await parseFchk((async function* () { yield bytes; })(), {
            size: bytes.length,
            path: ''
        });
    }
    report?.(1, 'Preparing the checkpoint');
    // The coefficients are read back one column at a time by byte offset, so a
    // checkpoint read without a local path cannot become a surface. Its levels
    // are still its own, so only the column layouts are dropped; the direct
    // open states the same limit in the same words (`openFchkDocument`).
    if (result.orbitals && !result.orbitals.path) {
        for (const spin of result.orbitals.spins) spin.layout = undefined;
        result.warnings.push('this checkpoint was read without a local file path, so its orbital ' +
            'coefficients cannot be read back: the orbital levels are shown, isosurfaces need ' +
            'the file on disk');
    }
    const data = ensureBonds({
        atoms: result.atoms,
        bonds: [],
        title: /^molecule name$/i.test(result.title.trim()) ? fileName : result.title,
        hasExplicitBonds: false,
        charge: result.charge,
        multiplicity: result.multiplicity,
        warnings: result.warnings.length > 0 ? result.warnings.slice() : undefined
    });
    data.filePath = uri.fsPath;
    // The headline results, in the shape the summary panel reads. A checkpoint
    // states no point group, no cpu time and no termination, so those lines
    // simply do not appear.
    const summary: LogSummary[] = [];
    if (result.energies.length > 0 || result.rmsGradient !== undefined) {
        summary.push({
            job: 1,
            nAtoms: result.nAtoms,
            nBasis: result.nBasis,
            charge: result.charge,
            multiplicity: result.multiplicity,
            energies: result.energies,
            rmsGradient: result.rmsGradient,
            rmsGradientLabel: result.rmsGradient !== undefined ? 'RMS Force' : undefined
        });
    }
    return {
        data,
        frames: [],
        charges: result.charges.length > 0 ? result.charges : undefined,
        summary: summary.length > 0 ? summary : undefined,
        orbitalLevels: result.orbitals ? orbitalLevelsOf(result.orbitals) : undefined,
        orbitals: result.orbitals,
        cavity: result.cavity
    };
}

/**
 * The file formats a VMD script's `mol new -type <t>` can name, mapped to the
 * extension this loader already dispatches on.
 *
 * The reference renderer's type names are its own (`pdb`, `mol2`, `xyz`,
 * `lammps`, `cube`, `dcd` — and mostly match the extension, but not always:
 * `gromacs` is a `.gro`, `lammpstrj` is a LAMMPS dump, `parm7`/`parm` are
 * Amber topologies this viewer does not read at all. The table is what turns a
 * stated type into the extension the readers below recognise.
 */
const TYPE_EXTENSIONS: { [type: string]: string } = {
    pdb: 'pdb', ent: 'pdb',
    mol2: 'mol2', mol: 'mol', sdf: 'mol',
    xyz: 'xyz', trr: 'trr', xtc: 'xtc', dcd: 'dcd', trj: 'trj',
    gro: 'gro', gromacs: 'gro',
    cube: 'cube', cub: 'cube',
    cif: 'cif',
    vasp: 'vasp', poscar: 'vasp', contcar: 'vasp',
    fchk: 'fchk', fch: 'fchk',
    coord: 'coord', turbomole: 'coord',
    vesta: 'vesta',
    lammps: 'lammpstrj', lammpstrj: 'lammpstrj', dump: 'lammpstrj',
    outcar: 'outcar', xdatcar: 'xdatcar', vasprun: 'xml',
    gjf: 'gjf', com: 'gjf', gaussian: 'gjf',
    inp: 'inp', orca: 'inp',
    pwi: 'pwi', pwo: 'pwo',
    stru: 'stru', abacus: 'stru',
    abi: 'abi', abo: 'abo',
    mop: 'mop', mopac: 'mop',
    molden: 'molden', npy: 'npy', raw: 'raw',
    extxyz: 'extxyz'
};

/**
 * The extension a `mol new -type <t>` should be read as, or '' when the type
 * names no format this loader knows.
 *
 * An empty answer is not a failure: the loader then falls back to the file's
 * own extension and, failing that, to content detection - which is what every
 * path did before the type was read at all.
 */
export function extensionForType(type: string): string {
    const key = (type || '').trim().toLowerCase();
    if (key === '') return '';
    return TYPE_EXTENSIONS[key] || '';
}

/**
 * Load and parse one structure file (any supported format).
 *
 * `formatHint` is the `type` a VMD script's `mol new` stated for this file. It
 * is a *hint*: a type this loader knows selects the reader for that format even
 * when the file's extension says something else (`mol new run.out type pdb`
 * reads it as a PDB), and a type it does not know is reported and the file is
 * detected by its extension and content exactly as before. That is the
 * reference renderer's own precedence - the stated type wins - without letting a
 * mistyped script turn a readable file into an empty canvas.
 */
export async function loadStructureFile(uri: vscode.Uri, formatHint?: string): Promise<LoadedStructure> {
    const hinted = extensionForType(formatHint || '');
    const unknownHint = !!(formatHint || '').trim() && hinted === '';
    const fileName = uri.path.split('/').pop() || 'unknown.xyz';
    const ext = fileName.toLowerCase().split('.').pop() || '';
    // The extension every dispatch below reads: the hinted one when the script
    // named a format this loader knows, the file's own otherwise.
    const readExt = hinted || ext;
    // A formatted checkpoint is streamed by its own reader, not read as text:
    // it is what keeps a VMD script naming a large `.fchk` from allocating it
    // twice before the parser sees it. Everything the file states about the
    // structure (charges, the summary, the orbital and cavity data) travels in
    // the returned shape, exactly as a direct open of the same file.
    if (readExt === 'fchk' || readExt === 'fch') {
        return loadFchkStructure(uri, fileName);
    }
    const content = await vscode.workspace.fs.readFile(uri);
    const binaryFormat = detectBinaryTrajectory(content);
    const binaryUnsupported = !binaryFormat &&
        (isTrajectoryFileName(fileName) || readExt === 'trj') &&
        looksLikeBinaryTrajectory(content);
    if (binaryUnsupported) {
        return {
            data: {
                atoms: [], bonds: [], title: fileName, hasExplicitBonds: false,
                warnings: ['this trajectory file is binary but is not an XTC, TRR or DCD file: ' +
                    'it cannot be read as coordinates (export it as DCD/XTC/TRR or as a text trajectory)']
            },
            frames: [],
            error: 'unsupported binary trajectory'
        };
    }
    if (binaryFormat) {
        // The frames travel with the structure: a `mol new` that names an
        // XTC/TRR/DCD used to keep only the first geometry, while opening the
        // same file directly got a frame stepper. They are xyz-only and drawn
        // with the topology the loader pairs, exactly like `mol addfile`.
        const loaded = await loadBinaryTrajectoryDocument(uri, fileName, content, binaryFormat);
        loaded.data.filePath = uri.fsPath;
        return { data: loaded.data, frames: [], trajectoryFrames: loaded.trajectoryFrames };
    }
    const text = decodeText(content);
    const setup = await buildParseOptions(uri, fileName, content, text);
    const options = setup && setup.options;

    // A `.log`/`.out` is a Gaussian/ORCA/xTB trajectory only when a program
    // this reader knows has not written it: QE, CP2K, PySCF, ABINIT, VASP
    // (xml/OUTCAR), LAMMPS and ABACUS all use the same extensions. The
    // structured result is kept and used below instead of being probed here
    // and parsed again by `parseFile`.
    let structuredData: MolecularData | undefined;
    if (readExt === 'log' || readExt === 'out') {
        structuredData = parseStructuredProgramOutput(text, options) || undefined;
    }
    if ((readExt === 'log' || readExt === 'out') && !structuredData) {
        const logResult = parseLogFile(text, fileName);
        if (logResult.frames.length === 0) {
            return { data: { atoms: [], bonds: [], title: 'No structures found', hasExplicitBonds: false,
                             warnings: ['no Gaussian, ORCA or xTB structure frame was found in this log: ' +
                                        'open the output file that holds the geometry'] },
                     frames: [], error: 'no structure found' };
        }
        const f = logResult.frames[0];
        const logData = ensureBonds({
            atoms: f.atoms, bonds: f.bonds, title: f.title,
            hasExplicitBonds: f.hasExplicitBonds, charge: f.charge, multiplicity: f.multiplicity
        });
        // A Gaussian log echoes the header the job ran with; keeping it lets a
        // Save As of this molecule write an input for the same system instead
        // of a fixed default. A script that names the file gets what a direct
        // open does.
        if (logResult.gjfMeta) logData.gjfMeta = logResult.gjfMeta;
        // The host's own findings (an include it followed, a companion it
        // could not read, a charge or multiplicity the setup had to state)
        // and the file's identity are part of what a direct open states; a
        // script that names the log must not lose them.
        applySetupWarnings(logData, setup);
        logData.filePath = setup && setup.reference ? setup.reference.uri.fsPath : uri.fsPath;
        return {
            data: logData,
            frames: logResult.frames,
            optSteps: logResult.optSteps,
            normalModes: logResult.normalModes,
            routes: logResult.routes,
            optThresholds: logResult.optThresholds,
            charges: logResult.charges,
            summary: logResult.summary,
            // The eigenvalue dump the level diagram draws and the cavity the
            // solvation model states: the direct-open path keeps both, and a
            // log that arrives through a script used to drop them.
            orbitalLevels: logResult.orbitals,
            cavity: logResult.cavity,
            // A relaxed scan or an IRC path is a sequence of structures the
            // file states, not a series of optimizer steps: the page draws
            // them in the convergence card's place, so they travel with the
            // rest of what a log states.
            pathways: logResult.pathways,
            logSource: logResult.source
        };
    }

    const parsedText = setup && setup.text !== undefined ? setup.text : text;
    // A LAMMPS dump states one system over time, and opening it directly gets
    // the frame stepper (molecularViewer.ts). Through a script it was read as a
    // single structure — the parser itself warned that it showed the first
    // frame — so `mol new dump.lammpstrj` could not step. The same file now
    // travels with its frame table, exactly as it does when opened alone.
    if (isLammpsDump(parsedText)) {
        const dumpOptions = options && options.lammps ? options.lammps : undefined;
        const dumpTrajectory = parseLammpsDumpTrajectory(parsedText, dumpOptions);
        if (dumpTrajectory.frameCount > 1) {
            const loaded = await loadDumpTrajectoryDocument(uri, fileName, dumpTrajectory, dumpOptions);
            loaded.data.filePath = setup && setup.reference ? setup.reference.uri.fsPath : uri.fsPath;
            if (unknownHint) {
                loaded.data.warnings = (loaded.data.warnings || []).concat(hintWarning(formatHint || ''));
            }
            return { data: loaded.data, frames: [], trajectoryFrames: loaded.trajectoryFrames };
        }
    }
    // A multi-frame XYZ is a trajectory, exactly as the direct-open path reads
    // it: the first frame is the structure and every frame travels with it, so
    // `mol new traj.xyz` (and a script naming one) gets the same frame stepper
    // an appended `mol addfile` gets.
    if ((readExt === 'xyz' || readExt === 'trj') && !isExtXyz(parsedText)) {
        const trajectory = parseXyzTrajectory(parsedText);
        if (trajectory.frames.length > 1) {
            const frames: LogFrame[] = trajectory.frames.map(function (frame, k) {
                const item: LogFrame = {
                    atoms: frame.atoms,
                    bonds: [],
                    title: frame.title,
                    hasExplicitBonds: false,
                    stepLabel: 'Frame ' + (k + 1)
                };
                if (frame.energy !== undefined) item.energy = frame.energy;
                return item;
            });
            const data = ensureBonds({
                atoms: frames[0].atoms,
                bonds: [],
                title: frames[0].title,
                hasExplicitBonds: false
            });
            data.filePath = uri.fsPath;
            const result: LoadedStructure = { data: data, frames: frames };
            if (unknownHint) {
                data.warnings = (data.warnings || []).concat(hintWarning(formatHint || ''));
            }
            return result;
        }
    }
    const parsed = structuredData || parseFile(parsedText, parseNameFor(fileName, readExt, ext), options);
    let data: MolecularData;
    if (parsed.crystal) {
        parsed.bonds = [];
        parsed.crystal.baseBonds = [];
        data = parsed;
    } else {
        data = ensureBonds(parsed);
    }
    applySetupWarnings(data, setup);
    // A reader that states several geometries (a CP2K molecular-dynamics
    // output, an ABACUS `MD_dump`, a Quantum ESPRESSO relax or MD) opens as a
    // trajectory document when read directly. Through a script it used to
    // arrive as its first geometry; the frame table now travels here too.
    if (data.steps && data.steps.length > 1 && data.atoms.length > 0) {
        const document = loadStructureStepsDocument(
            fileName, data, data.steps, data.stepsInFile || data.steps.length
        );
        const stepsData = document.data;
        stepsData.filePath = setup && setup.reference ? setup.reference.uri.fsPath : uri.fsPath;
        if (unknownHint) {
            stepsData.warnings = (stepsData.warnings || []).concat(hintWarning(formatHint || ''));
        }
        return { data: stepsData, frames: [], trajectoryFrames: document.trajectoryFrames };
    }
    // A `type` this loader does not know is reported on the structure it names:
    // the file was still read (by extension and content), so the picture is
    // there, but the user has to be able to see that the script's own statement
    // was not honoured.
    if (unknownHint) data.warnings = (data.warnings || []).concat(hintWarning(formatHint || ''));
    data.filePath = setup && setup.reference ? setup.reference.uri.fsPath : uri.fsPath;
    return { data: data, frames: [] };
}

/** The sentence a `mol new -type <t>` this loader cannot read produces. */
function hintWarning(type: string): string {
    return 'mol new states type "' + String(type).trim() + '", which is not a format this viewer ' +
        'reads: the file was detected from its extension and content instead';
}

/**
 * The name `parseFile` dispatches on when a `type` was stated.
 *
 * `parseFile` picks its reader from the extension of the name it is given, so a
 * hinted format reaches the right reader by handing it a name carrying that
 * extension. The rest of the name is kept (a `.pdb` read as `mol2` still says
 * which file it came from in its title and its warnings), and a file whose
 * extension already matches keeps its own name to the character, so nothing
 * about the unhinted path changes.
 */
function parseNameFor(fileName: string, readExt: string, ownExt: string): string {
    if (readExt === ownExt || readExt === '') return fileName;
    const stem = ownExt === '' ? fileName : fileName.slice(0, -(ownExt.length + 1));
    return stem + '.' + readExt;
}
