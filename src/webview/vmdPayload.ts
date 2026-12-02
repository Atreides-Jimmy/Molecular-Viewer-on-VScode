// VMD scene resolution: egg metadata and the drawable payload of one script
// molecule.
import * as vscode from 'vscode';
import * as path from 'path';
import { MolecularData, VmdFrameFile, VmdMolecule, VmdScene } from '../types';
import {
    VmdEgg, parseUnitFile, parseEggFile, matchEggsToSegments, resolveVmdScene,
    resolveSelection, vdwRadius, detectBinaryTrajectory, readBinaryTrajectory,
    looksLikeBinaryTrajectory, parseFile, parseLogFile, parseXyzTrajectory,
    isExtXyz, isLammpsDump, parseLammpsDumpTrajectory
} from '../parsers/index';
import {
    VmdAtomPayload, VmdBondPayload, VmdSegmentPayload, VmdRepPayload, VmdMoleculePayload,
    VmdShellPayload, TrajectoryFramePayload
} from './payloads';
import { decodeText } from './loading';

/** Egg metadata read from the directory next to a structure file. */
export interface EggMeta { eggFile?: string; unitFile?: string }

/** What the automatic eggFile choice scores each candidate against. */
export interface EggMatchContext {
    atoms: MolecularData['atoms'];
    bonds: MolecularData['bonds'];
    molecule: VmdMolecule;
    scene: VmdScene;
}

/**
 * Read the toolchain's egg metadata from the directory of a structure file: a
 * `unitfile` (every unit's atoms) and an `eggFile*` (the eggs and the unit
 * numbers they wrap). Either file is optional; anything unreadable or absent
 * yields undefined, which just leaves the surface patches unlabelled.
 *
 * When several eggFile* candidates sit next to the structure, usually only one
 * of them describes it. Each candidate is scored against the structure's own
 * surface segments and the best match is used; a tie keeps the first name in
 * sorted order, so the choice is deterministic and the user is never asked. If
 * there is no unitfile or no surface patch to score against, the first sorted
 * name is used — the same fallback a cancelled choice used to leave behind.
 * The (directory, structure) pair is cached by the caller so a multi-molecule
 * script reads the metadata once instead of once per molecule.
 */
export async function readEggMetadata(
    sourceUri: vscode.Uri | undefined,
    cache?: Map<string, Promise<EggMeta | undefined>>,
    matchContext?: EggMatchContext
): Promise<EggMeta | undefined> {
    if (!sourceUri) return undefined;
    const dirPath = path.dirname(sourceUri.fsPath);
    if (cache) {
        const key = dirPath + '|' + sourceUri.fsPath;
        let pending = cache.get(key);
        if (!pending) {
            pending = readEggMetadataFromDir(dirPath, matchContext);
            cache.set(key, pending);
        }
        return pending;
    }
    return readEggMetadataFromDir(dirPath, matchContext);
}

export async function readEggMetadataFromDir(dirPath: string, matchContext?: EggMatchContext): Promise<EggMeta | undefined> {
    try {
        const dir = vscode.Uri.file(dirPath);
        const entries = await vscode.workspace.fs.readDirectory(dir);
        let unitName: string | undefined;
        const eggNames: string[] = [];
        for (const [name, type] of entries) {
            if ((type & vscode.FileType.File) === 0) continue;
            if (/^unitfile$/i.test(name)) unitName = name;
            else if (/^eggfile/i.test(name)) eggNames.push(name);
        }
        if (!unitName && eggNames.length === 0) return undefined;
        const readText = async (name: string): Promise<string | undefined> => {
            try {
                return decodeText(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(dir, name)));
            } catch {
                return undefined;
            }
        };
        let eggName: string | undefined;
        if (eggNames.length === 1) {
            eggName = eggNames[0];
        } else if (eggNames.length > 1) {
            eggNames.sort();
            // Best-scoring candidate wins; `>` keeps the first sorted name on a
            // tie, so the same directory always yields the same choice.
            eggName = eggNames[0];
            if (matchContext) {
                const unitText = unitName ? await readText(unitName) : undefined;
                const units = unitText !== undefined ? parseUnitFile(unitText) : null;
                const segments = resolveVmdScene(matchContext.atoms, matchContext.bonds,
                    matchContext.molecule, matchContext.scene).segments;
                if (units && segments.length > 0) {
                    let best = -1;
                    for (const name of eggNames) {
                        const text = await readText(name);
                        const eggs = text !== undefined ? parseEggFile(text) : null;
                        const matched = eggs
                            ? matchEggsToSegments(segments, eggs, units).filter(function (e) { return e; }).length
                            : 0;
                        if (matched > best) {
                            best = matched;
                            eggName = name;
                        }
                    }
                }
            }
        }
        const meta: EggMeta = {};
        if (eggName) meta.eggFile = await readText(eggName);
        if (unitName) meta.unitFile = await readText(unitName);
        return meta;
    } catch {
        return undefined;
    }
}

/**
 * Resolve one molecule of a VMD script into a drawable payload. The source file
 * path is relative to the script unless it is absolute, exactly as in VMD.
 */
export function resolveVmdSource(scriptUri: vscode.Uri, sourceFile: string): vscode.Uri | undefined {
    if (!sourceFile) return undefined;
    if (path.isAbsolute(sourceFile)) return vscode.Uri.file(sourceFile);
    return vscode.Uri.file(path.resolve(path.dirname(scriptUri.fsPath), sourceFile));
}

/** Frames one `mol addfile` source contributes, in file order. */
export interface VmdFramesResult {
    frames: TrajectoryFramePayload[];
    warnings: string[];
}

function atomsToXyz(atoms: { x: number; y: number; z: number }[]): number[] {
    const xyz: number[] = new Array(atoms.length * 3);
    for (let i = 0; i < atoms.length; i++) {
        xyz[i * 3] = atoms[i].x;
        xyz[i * 3 + 1] = atoms[i].y;
        xyz[i * 3 + 2] = atoms[i].z;
    }
    return xyz;
}

/** A frame file whose atom count is not the structure's cannot be paired with it. */
function atomCountWarning(file: string, got: number, want: number): string {
    return file + ' holds ' + got + ' atoms but the structure has ' + want +
        ': its frames were skipped';
}

/**
 * Read a text trajectory source into the xyz-only frame table. The formats a
 * VMD script appends beside its topology are the ones the direct-open path
 * already reads: an XYZ sequence (ORCA/xTB), a LAMMPS dump, a program output
 * with several geometries, or a file whose reader states `steps`. A single
 * geometry appended with `addfile` is one frame.
 */
function readTextVmdFrames(
    text: string, fileName: string, ext: string, natoms: number, warnings: string[]
): TrajectoryFramePayload[] {
    if (isLammpsDump(text)) {
        const trajectory = parseLammpsDumpTrajectory(text);
        warnings.push(...trajectory.warnings);
        if (trajectory.sampled) {
            warnings.push(fileName + ': ' + trajectory.frameCount + ' frames in the dump: showing ' +
                trajectory.frames.length + ' sampled evenly');
        }
        if (trajectory.natoms !== natoms) {
            warnings.push(atomCountWarning(fileName, trajectory.natoms, natoms));
            return [];
        }
        return trajectory.frames.map(function (frame, k) {
            const xyz: number[] = [];
            for (let i = 0; i < frame.sites.length; i++) {
                const cart = frame.sites[i].cart;
                if (!cart || cart.length < 3) continue;
                xyz.push(cart[0], cart[1], cart[2]);
            }
            return {
                stepLabel: frame.timestep ? 'Step ' + frame.timestep : 'Frame ' + (k + 1),
                xyz: xyz,
                cell: frame.lattice
            };
        });
    }
    if ((ext === 'xyz' || ext === 'trj') && !isExtXyz(text)) {
        const trajectory = parseXyzTrajectory(text);
        if (trajectory.frames.length === 0) return [];
        if (trajectory.frames[0].atoms.length !== natoms) {
            warnings.push(atomCountWarning(fileName, trajectory.frames[0].atoms.length, natoms));
            return [];
        }
        return trajectory.frames.map(function (frame, k) {
            return { stepLabel: 'Frame ' + (k + 1), xyz: atomsToXyz(frame.atoms) };
        });
    }
    if (ext === 'log' || ext === 'out') {
        const log = parseLogFile(text, fileName);
        if (log.frames.length === 0) return [];
        if (log.frames[0].atoms.length !== natoms) {
            warnings.push(atomCountWarning(fileName, log.frames[0].atoms.length, natoms));
            return [];
        }
        return log.frames.map(function (frame, k) {
            const timed = frame as { cell?: number[][]; time?: number; step?: number };
            const item: TrajectoryFramePayload = {
                stepLabel: frame.stepLabel || ('Frame ' + (k + 1)),
                xyz: atomsToXyz(frame.atoms)
            };
            if (timed.cell) item.cell = timed.cell;
            if (typeof timed.time === 'number') item.time = timed.time;
            if (typeof timed.step === 'number') item.step = timed.step;
            return item;
        });
    }
    let data: MolecularData;
    try {
        data = parseFile(text, fileName);
    } catch (e) {
        warnings.push(fileName + ' could not be read: ' + (e instanceof Error ? e.message : String(e)));
        return [];
    }
    if (data.steps && data.steps.length > 0) {
        return data.steps.map(function (step, k) {
            return { stepLabel: step.label || ('Frame ' + (k + 1)), xyz: step.xyz, cell: step.lattice };
        });
    }
    if (data.atoms.length === natoms && natoms > 0) {
        return [{ stepLabel: 'Frame 1', xyz: atomsToXyz(data.atoms) }];
    }
    if (data.atoms.length > 0) warnings.push(atomCountWarning(fileName, data.atoms.length, natoms));
    return [];
}

/**
 * Read one `mol addfile` source into the frames the viewer navigates.
 *
 * The structure `mol new` loaded supplies the elements and bonds, so only the
 * positions (and a cell, when the file states one) are read here — the same
 * xyz-only table a trajectory document carries. `first`, `last` and `step` are
 * the frame numbers the script wrote, and a file whose atom count differs from
 * the structure's is dropped with a warning rather than paired with the wrong
 * atoms.
 */
export async function loadVmdFrames(
    scriptUri: vscode.Uri,
    spec: VmdFrameFile,
    natoms: number
): Promise<VmdFramesResult> {
    const result: VmdFramesResult = { frames: [], warnings: [] };
    const sourceUri = resolveVmdSource(scriptUri, spec.file);
    if (!sourceUri) return result;
    let bytes: Uint8Array;
    try {
        bytes = await vscode.workspace.fs.readFile(sourceUri);
    } catch (e) {
        result.warnings.push('could not read trajectory ' + spec.file + ': ' +
            (e instanceof Error ? e.message : String(e)));
        return result;
    }
    const fileName = path.basename(sourceUri.fsPath);
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    let raw: TrajectoryFramePayload[] = [];
    try {
        const format = detectBinaryTrajectory(bytes);
        if (format) {
            const trajectory = readBinaryTrajectory(bytes);
            result.warnings.push(...trajectory.warnings);
            if (trajectory.sampled) {
                result.warnings.push(spec.file + ': ' + trajectory.frameCount +
                    ' frames in the file: showing ' + trajectory.frames.length + ' sampled evenly');
            }
            if (trajectory.natoms !== natoms) {
                result.warnings.push(atomCountWarning(spec.file, trajectory.natoms, natoms));
                return result;
            }
            raw = trajectory.frames.map(function (frame, k) {
                return {
                    stepLabel: 'Frame ' + (k + 1),
                    xyz: Array.from(frame.positions),
                    cell: frame.cell,
                    time: frame.time,
                    step: frame.step
                };
            });
        } else if (looksLikeBinaryTrajectory(bytes)) {
            result.warnings.push(spec.file +
                ' is binary but is not an XTC, TRR or DCD file: its frames were skipped');
            return result;
        } else {
            raw = readTextVmdFrames(decodeText(bytes), fileName, ext, natoms, result.warnings);
        }
    } catch (e) {
        result.warnings.push('could not read trajectory ' + spec.file + ': ' +
            (e instanceof Error ? e.message : String(e)));
        return result;
    }
    if (raw.length === 0) return result;
    // `first`, `last` and `step` name frames of this file, as in VMD.
    const first = spec.first !== undefined && spec.first >= 0 ? spec.first : 0;
    let last = spec.last !== undefined && spec.last >= 0 ? spec.last : raw.length - 1;
    if (last >= raw.length) last = raw.length - 1;
    const stride = spec.step !== undefined && spec.step > 0 ? spec.step : 1;
    for (let i = first; i <= last; i += stride) {
        const frame = raw[i];
        if (!frame || frame.xyz.length !== natoms * 3) continue;
        result.frames.push(frame);
    }
    if (result.frames.length === 0) {
        result.warnings.push(spec.file + ' holds no frame in the requested range');
    }
    return result;
}

/** Build the webview payload for one already-loaded VMD molecule. */
export function buildVmdMoleculePayload(
    molecule: VmdMolecule,
    data: MolecularData,
    scene: VmdScene,
    colorOf: (element: string) => string,
    eggMeta?: { eggFile?: string; unitFile?: string },
    frames?: TrajectoryFramePayload[],
    frameSource?: string
): VmdMoleculePayload {
    const resolved = resolveVmdScene(data.atoms, data.bonds, molecule, scene);

    // A script that draws eggs usually sits next to the toolchain's egg/unit
    // files; matching atom sets attaches each egg's name and unit numbers to
    // the patch that draws it. Files that are missing or malformed simply
    // leave the patches unlabelled.
    let eggs: (VmdEgg | null)[] | null = null;
    if (eggMeta && resolved.segments.length > 0) {
        eggs = matchEggsToSegments(resolved.segments,
            eggMeta.eggFile ? parseEggFile(eggMeta.eggFile) : null,
            eggMeta.unitFile ? parseUnitFile(eggMeta.unitFile) : null);
    }

    const atoms: VmdAtomPayload[] = data.atoms.map(function (a, i) {
        const item: VmdAtomPayload = {
            element: a.element, x: a.x, y: a.y, z: a.z,
            color: resolved.atomColors[i] || colorOf(a.element),
            vdw: vdwRadius(a.element)
        };
        if (typeof a.beta === 'number') item.beta = a.beta;
        if (typeof a.occupancy === 'number') item.occupancy = a.occupancy;
        if (a.ghost === true) item.ghost = true;
        if (typeof resolved.atomScales[i] === 'number') item.vmdScale = resolved.atomScales[i] as number;
        if (typeof resolved.atomRadii[i] === 'number') item.vmdRadius = resolved.atomRadii[i] as number;
        if (resolved.atomCpk[i]) item.vmdCpk = true;
        // The material's opacity, only for an atom whose winning rep asks for
        // one: an opaque structure ships no key at all, exactly as before.
        if (typeof resolved.atomOpacity[i] === 'number') item.vmdOpacity = resolved.atomOpacity[i] as number;
        // A translucent shell around the atom's own ball, for the stacked
        // "solid core inside glass" picture a material comparison is read from.
        const shell = resolved.atomShell[i];
        if (shell) {
            const shellItem: VmdShellPayload = { opacity: shell.opacity, color: shell.color };
            if (typeof shell.scale === 'number') shellItem.scale = shell.scale;
            if (typeof shell.radius === 'number') shellItem.radius = shell.radius;
            item.vmdShell = shellItem;
        }
        // The residue topology, present only when the file states it. The page
        // needs it for the atom tooltip and for a selection it re-resolves.
        if (a.atomName !== undefined) item.atomName = a.atomName;
        if (a.resName !== undefined) item.resName = a.resName;
        if (a.resSeq !== undefined) item.resSeq = a.resSeq;
        if (a.chain !== undefined) item.chain = a.chain;
        if (a.segName !== undefined) item.segName = a.segName;
        return item;
    });

    // The first frame of an appended trajectory is the geometry the molecule
    // shows, exactly as it replaces the coordinates `mol new` read.
    if (frames && frames.length > 0) {
        const xyz = frames[0].xyz;
        for (let i = 0; i < atoms.length && i * 3 + 2 < xyz.length; i++) {
            atoms[i].x = xyz[i * 3];
            atoms[i].y = xyz[i * 3 + 1];
            atoms[i].z = xyz[i * 3 + 2];
        }
    }

    const bonds: VmdBondPayload[] = data.bonds.map(function (b, i) {
        const item: VmdBondPayload = { atom1: b.atom1, atom2: b.atom2, order: b.order };
        if (typeof resolved.bondRadii[i] === 'number') item.vmdR = resolved.bondRadii[i] as number;
        if (typeof resolved.bondOpacity[i] === 'number') item.vmdOpacity = resolved.bondOpacity[i] as number;
        return item;
    });

    const segments: VmdSegmentPayload[] = resolved.segments.map(function (s, i) {
        const item: VmdSegmentPayload = {
            color: s.color, indices: s.indices.slice(), probe: s.probe, label: s.label, rep: s.rep
        };
        const egg = eggs ? eggs[i] : null;
        if (egg) {
            item.egg = { name: egg.name, units: egg.units.slice() };
            if (egg.level !== undefined) item.egg.level = egg.level;
        }
        return item;
    });

    const total = data.atoms.length;
    const reps: VmdRepPayload[] = molecule.reps.map(function (rep) {
        const selection = resolveSelection(rep.selection, data.atoms);
        const item: VmdRepPayload = {
            style: rep.style,
            styleArgs: rep.styleArgs ? rep.styleArgs.slice() : [],
            colorMode: rep.colorMode,
            material: rep.material,
            selection: rep.selection,
            atoms: selection.indices === null ? total : selection.indices.length
        };
        if (typeof rep.colorArg === 'number') item.colorArg = rep.colorArg;
        if (typeof rep.scaleMin === 'number') item.scaleMin = rep.scaleMin;
        if (typeof rep.scaleMax === 'number') item.scaleMax = rep.scaleMax;
        // A rep that selects a proper subset ships the indices, so the card can
        // highlight exactly the atoms it draws; one that selects everything
        // leaves them out and the page highlights the whole structure.
        if (selection.indices !== null && selection.indices.length !== total) {
            item.indices = selection.indices.slice();
        }
        if (rep.hidden === true) item.hidden = true;
        return item;
    });

    const payload: VmdMoleculePayload = {
        label: molecule.label || molecule.sourceFile,
        sourceFile: data.filePath || molecule.sourceFile,
        atoms: atoms,
        bonds: bonds,
        segments: segments,
        reps: reps,
        warnings: resolved.warnings,
        // The structure's own state travels with the molecule: a script can
        // load structures of different charge, and switching to one must not
        // leave the previous molecule's state on screen or in a saved file.
        charge: data.charge,
        multiplicity: data.multiplicity,
        hasExplicitBonds: !!data.hasExplicitBonds,
        gjfMeta: data.gjfMeta,
        parseWarnings: data.warnings && data.warnings.length > 0 ? data.warnings.slice() : undefined
    };
    if (resolved.legend) payload.legend = resolved.legend;
    if (frames && frames.length > 0) {
        payload.frames = frames;
        if (frameSource) payload.frameSource = frameSource;
    }
    return payload;
}
