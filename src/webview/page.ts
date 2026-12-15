// Build the webview page: inline the shipped assets (media/three.min.js,
// media/viewer.css, media/viewer.js) with a nonce, add this document's payload
// as window.__MV_HOST__, and hand it to the panel.
import * as vscode from 'vscode';
import { Atom, AsymAtom, MolecularData, NormalMode, OptStep, OptThresholds, OrbitalLevels, SolventCavity, LogPathways } from '../types';
import { FchkOrbitals, LogChargeSet, LogFrame, LogSummary, OrcaFrame, RouteSection } from '../parsers/index';
import { BOND_PERCEPTION_SOURCE } from '../tools/bondPerception';
import { BVS_SOURCE } from '../tools/bvs';
import { SELECTION_SOURCE } from '../parsers/selectionExpression';
import { VMD_COMMANDS } from '../parsers/vmdCommand';
import { describeForceField } from '../tools/mmOptimizer';
import { ATOM_COLORS, TrajectoryFramePayload, VmdPayload } from './payloads';
import { decodeText, yieldToHost } from './loading';

/**
 * Everything the page needs to be built, gathered from the document.
 *
 * The viewer page is an asset pair (media/viewer.css and media/viewer.js) the
 * host assembles with this document's payload: keeping the builder out of the
 * provider means the provider only opens documents, and the page only renders
 * one.
 */
export interface ViewerPageOptions {
    data: MolecularData;
    frames?: (LogFrame | OrcaFrame)[];
    optSteps?: OptStep[];
    normalModes?: NormalMode[];
    logSource?: string;
    routes?: RouteSection[];
    vmdPayload?: VmdPayload;
    autoBeta?: boolean;
    optThresholds?: OptThresholds;
    trajectoryFrames?: TrajectoryFramePayload[];
    charges?: LogChargeSet[];
    summary?: LogSummary[];
    orbitalLevels?: OrbitalLevels;
    orbitals?: FchkOrbitals;
    cavity?: SolventCavity;
    /** A relaxed scan and/or an IRC path 锟?drawn in place of the convergence charts. */
    pathways?: LogPathways;
    /**
     * The state a hot-exit backup kept: the structure on screen, its electronic
     * state and the frames that were edited. The page applies it over the
     * freshly parsed file, so a window closed with unsaved edits reopens with
     * them instead of with the file's first frame.
     */
    restoreSession?: unknown;
    onProgress?: (fraction: number, message?: string) => void;
}

/**
 * The payload shape of one base-cell atom. The page keeps its own copy of the
 * fields a tooltip and a save need, so the mapping lives here once and is used
 * by both the file's expansion and a space-group alternative's.
 */
function crystalBasePayload(a: Atom) {
    const payload: { [key: string]: unknown } = {
        element: a.element, x: a.x, y: a.y, z: a.z,
        index: a.index, occupancy: a.occupancy, beta: a.beta, baseIdx: a.baseIdx,
        siteLabel: a.siteLabel || undefined,
        asymIdx: a.asymIdx, symOp: a.symOp,
        constraint: a.constraint, disorderGroup: a.disorderGroup,
        uAniso: a.uAniso
    };
    // The residue fields travel only when the file stated them: a POSCAR or a
    // small-molecule CIF carries none, and shipping five empty keys per atom
    // would cost a large cell real bytes for nothing.
    if (a.atomName !== undefined) payload.atomName = a.atomName;
    if (a.resName !== undefined) payload.resName = a.resName;
    if (a.resSeq !== undefined) payload.resSeq = a.resSeq;
    if (a.chain !== undefined) payload.chain = a.chain;
    if (a.segName !== undefined) payload.segName = a.segName;
    return payload;
}

/** The payload shape of one asymmetric-unit site (label, frac, ops). */
function crystalAsymPayload(a: AsymAtom) {
    const payload: { [key: string]: unknown } = {
        element: a.element, label: a.label, x: a.x, y: a.y, z: a.z,
        frac: a.frac, index: a.index, occupancy: a.occupancy,
        symmetryOps: a.symmetryOps, disorderGroup: a.disorderGroup,
        uAniso: a.uAniso
    };
    if (a.resName !== undefined) payload.resName = a.resName;
    if (a.resSeq !== undefined) payload.resSeq = a.resSeq;
    if (a.chain !== undefined) payload.chain = a.chain;
    return payload;
}

function getNonce(): string {
    let text = '';
    const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 32; i++) {
        text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
}

/**
 * A script body is inserted into the page verbatim, and the HTML parser ends
 * a script element at the first `</script` 锟?even inside a JavaScript string
 * or comment. A body carrying that sequence would truncate the page and hand
 * the remainder to the markup parser. The assets and the generated module
 * sources are checked rather than rewritten: none is supposed to contain one,
 * and silently editing code would hide the mistake that put it there.
 */
function assertEmbeddableScript(source: string, what: string): void {
    if (/<\/script/i.test(source)) {
        throw new Error(what + ' contains a </script> sequence and cannot be embedded in the page');
    }
}

/**
 * A page for a webview whose renderer could not be read.
 *
 * It is static HTML: no script, no data payload, nothing that could fail a
 * second time. The message names the missing asset and the reason, so a broken
 * installation can be diagnosed from the panel itself.
 */
function webviewLoadErrorHtml(nonce: string, message: string): string {
    const safe = message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}';">
<title>Molecular Viewer</title>
<style nonce="${nonce}">
html,body{width:100%;height:100%;margin:0}
body{display:flex;align-items:center;justify-content:center;background:var(--vscode-editor-background,#1e1e1e);color:var(--vscode-editor-foreground,#ccc);font-family:var(--vscode-font-family,sans-serif)}
.box{max-width:640px;padding:20px 24px;border:1px solid var(--vscode-panel-border,#444);border-radius:4px;background:var(--vscode-editor-background,#1e1e1e)}
h2{font-size:15px;margin:0 0 10px}
p{font-size:12px;line-height:1.6;margin:0 0 10px;color:var(--vscode-descriptionForeground,#a9a9a9)}
pre{font-size:11px;line-height:1.5;white-space:pre-wrap;word-break:break-word;margin:0;padding:8px;border-radius:3px;background:rgba(128,128,128,0.12);user-select:text}
</style>
</head>
<body>
<div class="box">
<h2>The 3D viewer could not start</h2>
<p>The extension could not load the renderer it needs. Reinstall the extension (or restore its <b>media</b> folder), then reopen this file.</p>
<pre>${safe}</pre>
</div>
</body>
</html>`;
}

export async function renderViewerPage(extensionUri: vscode.Uri, options: ViewerPageOptions): Promise<string> {
    const {
        data, frames = [], optSteps, normalModes, logSource, routes, vmdPayload,
        autoBeta = false, optThresholds, trajectoryFrames, charges, summary,
        orbitalLevels, orbitals, cavity, pathways, restoreSession, onProgress
    } = options;
    const nonce = getNonce();
    onProgress?.(0, 'Reading the renderer');

    // The renderer and the page's own assets are shipped beside each other.
    // An installation that lost media/ (a partial update, a copy of the folder
    // without it) must say so on the page that opens rather than leave the
    // generic "Unknown error" panel behind and nothing else; the message names
    // the file that could not be read.
    let threeJsContent: string;
    let viewerCss: string;
    let viewerJs: string;
    const readAsset = async (name: string): Promise<string> => {
        try {
            return decodeText(await vscode.workspace.fs.readFile(
                vscode.Uri.joinPath(extensionUri, 'media', name)
            ));
        } catch (e: any) {
            throw new Error('media/' + name + ': ' + (e && e.message ? e.message : e));
        }
    };
    try {
        [threeJsContent, viewerCss, viewerJs] = await Promise.all([
            readAsset('three.min.js'),
            readAsset('viewer.css'),
            readAsset('viewer.js')
        ]);
    } catch (e: any) {
        return webviewLoadErrorHtml(nonce,
            'Could not read the viewer assets: ' + (e && e.message ? e.message : e));
    }
    onProgress?.(0.05, 'Preparing the structure');

    const atomColors = ATOM_COLORS;

    const atomData = data.atoms.map(a => {
        let color = atomColors[a.element] || '#FF1493';
        const item: { [key: string]: unknown } = {
            element: a.element, x: a.x, y: a.y, z: a.z,
            color: color,
            beta: a.beta,
            occupancy: a.occupancy,
            ghost: a.ghost === true ? true : undefined,
            baseIdx: a.baseIdx,
            cellI: a.cellI, cellJ: a.cellJ, cellK: a.cellK,
            uAniso: a.uAniso
        };
        // The residue topology a selection and the atom tooltip read, present
        // only for a format that states it (PDB, MOL2, a macromolecular CIF).
        // A file that states none adds no key at all, so nothing downstream has
        // to test five empty strings per atom.
        if (a.atomName !== undefined) item.atomName = a.atomName;
        if (a.resName !== undefined) item.resName = a.resName;
        if (a.resSeq !== undefined) item.resSeq = a.resSeq;
        if (a.chain !== undefined) item.chain = a.chain;
        if (a.segName !== undefined) item.segName = a.segName;
        return item;
    });

    if (data.atomGroups && data.atomGroups.length > 0) {
        const atomColorOverride: { [key: number]: string } = {};
        for (const group of data.atomGroups) {
            for (const idx of group.indices) {
                atomColorOverride[idx] = group.color;
            }
        }
        for (let i = 0; i < atomData.length; i++) {
            if (atomColorOverride[i]) {
                atomData[i].color = atomColorOverride[i];
            }
        }
    }

    const bondData = data.bonds.map(b => ({
        atom1: b.atom1, atom2: b.atom2, order: b.order
    }));

    type FramePayloadData = {
        atoms: { element: string; x: number; y: number; z: number; color: string; ghost?: boolean }[];
        bonds: { atom1: number; atom2: number; order: number }[];
        stepLabel: string;
        charge?: number;
        multiplicity?: number;
        energy?: number;
        optStep?: number;
        scanPoint?: number;
    };
    const framesData: FramePayloadData[] = [];
    for (let fi = 0; fi < frames.length; fi++) {
        const f = frames[fi];
        framesData.push({
            atoms: f.atoms.map(a => ({ element: a.element, x: a.x, y: a.y, z: a.z, color: atomColors[a.element] || '#FF1493', ghost: a.ghost === true ? true : undefined })),
            bonds: f.bonds.map(b => ({ atom1: b.atom1, atom2: b.atom2, order: b.order })),
            stepLabel: f.stepLabel,
            // The electronic state the geometry was computed at. A log can run
            // several jobs with different values (`--Link1--`, an ORCA file
            // with more than one `* xyz` block), so every frame keeps its own;
            // the page adopts them on a switch and a save writes them out.
            charge: f.charge,
            multiplicity: f.multiplicity,
            // Single-point energy of this frame's structure (opt logs only), used
            // by the convergence charts to highlight the selected step and to
            // report its exact value. [2026-09-12 | Atreides-Jimmy]
            energy: (f as { energy?: number }).energy,
            // Which optimizer step this geometry is. A log that prints the input
            // orientation as its own block starts with a frame that repeats the
            // first step, so the charts cannot use the frame index as the step
            // index. [2026-11-12 | Atreides-Jimmy]
            optStep: (f as { optStep?: number }).optStep,
            // Which scan point a step belongs to, so the scan panel can mark the
            // point whose relaxation is on screen. [2026-11-12 | Atreides-Jimmy]
            scanPoint: (f as { scanPoint?: number }).scanPoint
        });
        // A 647-frame log is 650 000 atom objects; serialising them in one
        // synchronous loop holds the host for seconds. Only the view that
        // asked for a notification yields here, so a small page keeps the
        // old single-pass speed.
        if (onProgress && ((fi & 15) === 0 || fi === frames.length - 1)) {
            onProgress(0.05 + 0.45 * ((fi + 1) / frames.length),
                'Building frame ' + (fi + 1) + ' of ' + frames.length);
            await yieldToHost();
        }
    }

    const atomGroupsData = data.atomGroups ? data.atomGroups.map(g => ({
        colorId: g.colorId, color: g.color, indices: g.indices
    })) : [];

    const crystalData = data.crystal ? {
        a: data.crystal.a, b: data.crystal.b, c: data.crystal.c,
        alpha: data.crystal.alpha, beta: data.crystal.beta, gamma: data.crystal.gamma,
        latticeVectors: data.crystal.latticeVectors,
        spaceGroup: data.crystal.spaceGroup || '',
        symmetryOps: data.crystal.symmetryOps,
        symmetrySource: data.crystal.symmetrySource,
        symmetryCheck: data.crystal.symmetryCheck ? {
            declared: data.crystal.symmetryCheck.declared,
            symbol: data.crystal.symmetryCheck.symbol,
            settingLabel: data.crystal.symmetryCheck.settingLabel,
            number: data.crystal.symmetryCheck.number,
            fileOps: data.crystal.symmetryCheck.fileOps,
            tableOps: data.crystal.symmetryCheck.tableOps,
            fileAtoms: data.crystal.symmetryCheck.fileAtoms,
            tableAtoms: data.crystal.symmetryCheck.tableAtoms
        } : undefined,
        symmetryAlternative: data.crystal.symmetryAlternative ? {
            ops: data.crystal.symmetryAlternative.ops,
            symbol: data.crystal.symmetryAlternative.symbol,
            settingLabel: data.crystal.symmetryAlternative.settingLabel,
            baseAtoms: data.crystal.symmetryAlternative.baseAtoms.map(crystalBasePayload),
            asymAtoms: data.crystal.symmetryAlternative.asymAtoms.map(crystalAsymPayload)
        } : undefined,
        baseAtoms: data.crystal.baseAtoms.map(crystalBasePayload),
        baseBonds: data.crystal.baseBonds.map(b => ({
            atom1: b.atom1, atom2: b.atom2, order: b.order, shift: b.shift, valence: b.valence
        })),
        fileBonds: (data.crystal.fileBonds || []).map(b => ({
            atom1: b.atom1, atom2: b.atom2, order: b.order, shift: b.shift, valence: b.valence
        })),
        asymAtoms: (data.crystal.asymAtoms || []).map(crystalAsymPayload)
    } : null;

    // A relaxed scan and an IRC path: the structures along one coordinate, with
    // the energy and forces of each. Every number is the file's own; a field the
    // file did not print stays absent so the page can leave the cell empty
    // rather than show a zero.
    const pathwaysData = pathways ? {
        scan: pathways.scan ? {
            points: pathways.scan.points.map(p => ({
                point: p.point, energy: p.energy, coord: p.coord,
                maxForce: p.maxForce, rmsForce: p.rmsForce,
                maxDisplacement: p.maxDisplacement, rmsDisplacement: p.rmsDisplacement,
                steps: p.steps, frame: p.frame, converged: p.converged
            })),
            total: pathways.scan.total,
            coord: pathways.scan.coord
        } : null,
        irc: pathways.irc ? {
            points: pathways.irc.points.map(p => ({
                path: p.path, point: p.point, energy: p.energy, frame: p.frame
            })),
            paths: pathways.irc.paths,
            // One entry per IRC calculation: which path series it printed and
            // the transition state they start from, so the page can join the
            // two halves instead of drawing one chart per half.
            runs: pathways.irc.runs
        } : null
    } : null;

    const optStepsData = optSteps ? optSteps.map(s => ({
        step: s.step, energy: s.energy, maxForce: s.maxForce, rmsForce: s.rmsForce,
        maxDisplacement: s.maxDisplacement, rmsDisplacement: s.rmsDisplacement
    })) : null;

    const normalModesData = normalModes ? normalModes.map(m => ({
        index: m.index, frequency: m.frequency, symmetry: m.symmetry || '',
        reducedMass: m.reducedMass, forceConstant: m.forceConstant, irIntensity: m.irIntensity,
        displacements: m.displacements
    })) : null;

    const routesData = routes ? routes.map(r => ({
        raw: r.raw, hasOpt: r.hasOpt,
        // A card the file printed more of than the reader keeps (a wrapper's
        // own comment after the keywords, or a missing closing rule running
        // into the job's archive dump). The keywords are complete; the text is
        // not, and the panel says so. [2026-12-15 | Atreides-Jimmy]
        truncated: !!r.truncated,
        keywords: r.keywords.map(k => ({ name: k.name, options: k.options }))
    })) : null;

    // The population analyses and the job results, as the file states them.
    // A charge value is `null` at an atom the table does not cover, which
    // the page reads as "no value" and never as zero.
    const chargesData = charges && charges.length > 0 ? charges.map(c => ({
        label: c.label,
        values: c.values,
        elements: c.elements,
        covered: c.covered,
        complete: c.complete,
        frame: c.frame
    })) : null;

    const summaryData = summary && summary.length > 0 ? summary.map(s => ({
        job: s.job,
        nAtoms: s.nAtoms,
        nBasis: s.nBasis,
        charge: s.charge,
        multiplicity: s.multiplicity,
        energies: s.energies.map(e => ({ label: e.label, value: e.value })),
        scfCycles: s.scfCycles,
        rmsGradient: s.rmsGradient,
        rmsGradientLabel: s.rmsGradientLabel,
        dipole: s.dipole ? { x: s.dipole.x, y: s.dipole.y, z: s.dipole.z, total: s.dipole.total } : null,
        pointGroup: s.pointGroup,
        cpuTime: s.cpuTime,
        elapsedTime: s.elapsedTime,
        termination: s.termination,
        // Which SCF (1-based, within this job) last printed each
        // geometry-level value. The panel marks a value that came from an
        // earlier geometry than the energy beside it 锟?a run that was cut short
        // prints no analysis for its last step, so its dipole is the first
        // step's 锟?and without these stamps the two would sit in one block as
        // if they described one structure.
        scfOf: s.scfOf ? {
            energy: s.scfOf.energy,
            rmsGradient: s.scfOf.rmsGradient,
            dipole: s.scfOf.dipole
        } : undefined
    })) : null;

    const vmdData = vmdPayload && vmdPayload.molecules.length > 0 ? vmdPayload : null;

    // --- Orbitals and the solvation cavity ---
    //
    // The level diagram needs the energies, the occupations and nothing
    // else, so that is what travels: 1673 (or 4680) numbers, not the
    // coefficient block beside them. `canDraw` says whether a surface is
    // possible at all 锟?a log states no coefficients, and a basis this
    // engine does not evaluate says so in `reason` rather than failing
    // when the button is pressed.
    let orbitalsData: { [key: string]: unknown } | null = null;
    if (orbitalLevels && orbitalLevels.spins.length > 0) {
        // A surface needs four things and each can be missing on its own: the
        // coefficients (a log prints eigenvalues only), a basis this engine
        // evaluates (s, p, d and f), a local file whose coefficient block can
        // be read back, and a column layout for the spin channel being drawn.
        // Testing the layout alone let the page offer Draw for a file the host
        // could only refuse 锟?and it kept `reason` hidden while doing it.
        //
        // The layout is a per-spin fact: a checkpoint can carry one coefficient
        // block and not the other, and a channel without one cannot be drawn
        // even when its neighbour can. So `canDraw` says "some channel can be
        // drawn" (the panel needs the controls) and each channel carries its
        // own `drawable`, which is what the panel gates the checkboxes and the
        // Draw button on.
        const spinDrawable: boolean[] = orbitals
            ? orbitals.spins.map(s => !!s.layout && s.layout.uniform)
            : [];
        const drawable = !!orbitals && orbitals.basis.shellType.length > 0 &&
            orbitals.basis.maxL <= 3 && !!orbitals.path && spinDrawable.indexOf(true) >= 0;
        let reason = '';
        if (!orbitals) {
            reason = 'This log prints orbital energies but not the coefficients: a surface needs the ' +
                'formatted checkpoint (.fchk) of the same job.';
        } else if (orbitals.basis.maxL > 3) {
            reason = 'This basis uses g functions (angular momentum ' + orbitals.basis.maxL +
                '); this viewer evaluates s, p, d and f only.';
        } else if (!orbitals.path) {
            reason = 'This checkpoint was read without a local file path, so its coefficient block ' +
                'cannot be read back for a surface; the levels above are its own.';
        } else if (orbitals.basis.shellType.length === 0 || spinDrawable.indexOf(true) < 0) {
            reason = 'This checkpoint does not carry the orbital coefficients in a layout this viewer can read.';
        }
        orbitalsData = {
            closedShell: orbitalLevels.closedShell,
            nBasis: orbitals ? orbitals.nBasis : 0,
            model: orbitals ? orbitals.model : '',
            canDraw: drawable,
            reason: reason,
            // The frame whose SCF printed these eigenvalues, in the final frame
            // list, so the card can take the view to the geometry it describes.
            frame: orbitalLevels.frame,
            spins: orbitalLevels.spins.map((s, i) => ({
                label: s.label,
                energies: s.energies,
                occupations: s.occupations,
                occupied: s.occupied,
                drawable: i < spinDrawable.length ? spinDrawable[i] : false
            }))
        };
    }

    const cavityData = cavity ? {
        source: cavity.source,
        model: cavity.model || '',
        type: cavity.type || '',
        solvent: cavity.solvent || '',
        alpha: cavity.alpha,
        area: cavity.area,
        volume: cavity.volume,
        sphereCount: cavity.sphereCount !== undefined ? cavity.sphereCount : (cavity.spheres ? cavity.spheres.length : 0),
        spheres: cavity.spheres ? cavity.spheres.map(s => ({
            x: Math.round(s.x * 1e4) / 1e4,
            y: Math.round(s.y * 1e4) / 1e4,
            z: Math.round(s.z * 1e4) / 1e4,
            r: Math.round(s.r * 1e4) / 1e4
        })) : null
    } : null;

    const optThresholdsData = optThresholds ? {
        maxForce: optThresholds.maxForce, rmsForce: optThresholds.rmsForce,
        maxDisplacement: optThresholds.maxDisplacement, rmsDisplacement: optThresholds.rmsDisplacement
    } : null;

    // A trajectory frame carries no atom objects: the elements, colours and
    // bonds are the same in every frame, so only the flat positions and the
    // frame's own cell travel. The page pairs them with the template it
    // already has, which keeps a 500-frame trajectory a few numbers per
    // frame instead of a duplicate structure in every frame.
    const trajectoryFramesData = trajectoryFrames && trajectoryFrames.length > 0
        ? trajectoryFrames.map(f => ({
            stepLabel: f.stepLabel,
            xyz: f.xyz,
            cell: f.cell,
            time: f.time,
            step: f.step
        }))
        : null;

    const trajectoryData = data.trajectory ? {
        format: data.trajectory.format,
        source: data.trajectory.source,
        topology: data.trajectory.topology,
        framesInFile: data.trajectory.framesInFile,
        sampled: data.trajectory.sampled,
        truncated: data.trajectory.truncated
    } : null;

    onProgress?.(0.55, 'Building the page payload');
    // The command port's two payloads, folded into the data block rather than
    // added as template parameters: the page builder's parameter list is what
    // every harness in `.workbuddy/tools` calls, and a new argument there would
    // break all of them for a feature that needs two more keys.
    //
    //   `selection` - the selection grammar as source, so a `select` line is
    //   re-resolved against the atoms *on screen* (after an edit added or
    //   deleted atoms) with exactly the resolver the host uses. It is built by
    //   `SELECTION_SOURCE` from `src/parsers/selectionExpression.ts`, so the
    //   two can never drift apart.
    //
    //   `commands` - the port's own table, so the page's help and its
    //   completions are generated from the list the host refuses against: a
    //   command the host does not accept cannot be offered as one it does.
    const portPayload = {
        selection: SELECTION_SOURCE,
        commands: VMD_COMMANDS
    };
    // The payload is written into a <script> block, so a title or comment
    // that contains `</script>` would close the block early and leave the
    // page blank (and let the file inject markup). `<` is escaped to its
    // JSON spelling, which is valid JSON and stops the HTML parser from
    // seeing a tag; U+2028/U+2029 are escaped because they are line
    // terminators to a JavaScript parser.
    const jsonData = JSON.stringify({ atoms: atomData, bonds: bondData, title: data.title, atomColors: atomColors, filePath: data.filePath || '', frames: framesData, gjfMeta: data.gjfMeta || null, charge: data.charge, multiplicity: data.multiplicity, atomGroups: atomGroupsData, crystal: crystalData, optSteps: optStepsData, pathways: pathwaysData, normalModes: normalModesData, optSource: logSource || null, optThresholds: optThresholdsData, routes: routesData, vmd: vmdData, charges: chargesData, summary: summaryData, orbitals: orbitalsData, cavity: cavityData, autoBeta: !!(autoBeta && !vmdData), hasExplicitBonds: !!data.hasExplicitBonds, warnings: data.warnings || [], mmParams: describeForceField(), trajectory: trajectoryData, trajectoryFrames: trajectoryFramesData, restore: restoreSession || null, port: portPayload })
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
    onProgress?.(0.90, 'Assembling the page');

    // The bond perception module, as source. Both sides run this text 锟?
    // the host calls the compiled function directly, the webview evaluates
    // the serialisation below 锟?so the viewport's re-detection can never
    // drift away from what the parser produced.
    const bondPerceptionSource = BOND_PERCEPTION_SOURCE;

    // The bond-valence module, as source, for the same reason: the report
    // the page shows computes its sums with the module this host ships,
    // not a second copy kept in the template. It carries a reading aid
    // only 锟?nothing it returns is written back to the structure.
    const bvsSource = BVS_SOURCE;

    assertEmbeddableScript(bondPerceptionSource, 'the bond-perception source');
    assertEmbeddableScript(bvsSource, 'the bond-valence source');
    assertEmbeddableScript(threeJsContent, 'media/three.min.js');
    assertEmbeddableScript(viewerJs, 'media/viewer.js');

    onProgress?.(0.95, 'Assembling the page');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}';">
<title>Molecular Viewer</title>
<style nonce="${nonce}">
${viewerCss.trimEnd()}
</style>
</head>
<body>
<div id="toolbar">
<div class="trow" id="toolbar-modes">
<button class="tbtn active" data-mode="view">View</button>
<button class="tbtn" data-mode="bondLength">Bond Length</button>
<button class="tbtn" data-mode="bondAngle">Bond Angle</button>
<button class="tbtn" data-mode="dihedral">Dihedral</button>
<button class="tbtn" data-mode="rotateGroup">Rotate Group</button>
<button class="tbtn" data-mode="moveAtoms">Move Atoms</button>
<button class="tbtn" data-mode="mmOpt">MM Optimize</button>
<div class="tsep"></div>
<button class="tbtn" data-mode="addAtom">Add Atom/Group</button>
<button class="tbtn" data-mode="deleteAtom">Delete Atom</button>
<button class="tbtn" data-mode="replaceAtom">Replace Atom/Group</button>


<button class="tbtn" data-mode="addH">Add H</button>
<button class="tbtn" id="import-btn">Import Structure</button>
</div>
<div class="trow" id="toolbar-actions">
<button class="tbtn" data-mode="neighbours">Neighbours</button>
<button class="tbtn" data-mode="interactions">Interactions</button>
<button class="tbtn" id="diff-btn">Diff</button>
<div class="tsep"></div>
<button class="tbtn" data-mode="selectAtoms">Select Atoms</button>
<button class="tbtn" data-mode="boxSelect">Box Select</button>
<div class="tsep"></div>
<button class="tbtn" id="beta-btn">Color by Beta</button>
<button class="tbtn" id="undo-btn" disabled>Undo</button>
<button class="tbtn" id="redo-btn" disabled>Redo</button>
<button class="tbtn" id="save-btn">Save As</button>
<button class="tbtn" id="snap-btn">PNG</button>
<button class="tbtn" id="reset-btn">Reset View</button>
<div class="tsep" id="frame-sep"></div>
<div id="frame-nav">
<button class="tbtn" id="prev-frame">鈼€</button>
<input type="number" id="frame-num" min="1" value="1">
<span id="frame-info">1/1</span>
<button class="tbtn" id="next-frame">鈻?/button>
<button class="tbtn" id="auto-play">鈴?Play</button>
</div>
<div class="tsep hidden" id="mol-sep"></div>
<div id="mol-nav">
<button class="tbtn" id="prev-mol">鈼€</button>
<span id="mol-label" role="button" tabindex="0" aria-haspopup="true" aria-expanded="false" title="Click for the list of molecules in this script">1/1</span><div id="mol-list" role="menu" aria-label="Molecules in this script"></div>
<button class="tbtn" id="next-mol">鈻?/button>
</div>
<div class="tsep" id="tut-sep"></div>
<button class="tbtn" id="tut-btn" title="Tutorial: every mouse gesture, key and rail icon in one card">Tutorial</button>
</div>
</div>
<div id="status-bar"><span id="mode-info">View Mode</span><span id="selection-info"></span></div>
<div id="container"><div id="file-notice" role="status"><span class="fn-text" id="file-notice-text"></span><button class="fn-btn" id="file-notice-reload" type="button">Reload</button><button class="fn-btn fn-quiet" id="file-notice-close" type="button" title="Dismiss">&times;</button></div><div id="loading">Loading 3D Viewer...</div><div id="mol-info"></div><div id="rep-panel"></div><div id="mm-panel"></div><div id="mm-reopen">MM Optimize</div><div id="egg-panel"></div><div id="diff-label"></div><div id="diff-label-right"></div><div id="diff-panel"></div><div id="diff-reopen">馃搳 Show Results</div><div id="axes-indicator"></div><div id="side-tools" role="toolbar" aria-label="Lists and commands"><button class="stbtn" id="cmd-btn" type="button" title="VMD command box (Ctrl+Alt+V)" aria-label="VMD command box" aria-haspopup="dialog" aria-expanded="false"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M2.5 3.5h11M2.5 3.5v9h11v-9M5 6.5l2 1.75-2 1.75M8.5 10h3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button class="stbtn" id="rep-btn" type="button" title="Representations" aria-label="Representations" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="4.5" cy="4.5" r="2.1" fill="currentColor"/><circle cx="11.5" cy="11.5" r="2.1" fill="currentColor"/><path d="M6.2 5.6l3.4 4.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></button><button class="stbtn" id="egg-btn" type="button" title="Surface patches" aria-label="Surface patches" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><ellipse cx="8" cy="8" rx="5.4" ry="6.4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.6 5.2a3 4 0 0 1 2.6-1.6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".75"/></svg></button><button class="stbtn" id="scale-btn" type="button" title="Sphere and surface scale" aria-label="Sphere and surface scale" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="6" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="6" cy="8" r="1.1" fill="currentColor"/><path d="M11 4.2v7.6M9.2 6h3.6M9.2 10h3.6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg></button><button class="stbtn" id="view-btn" type="button" title="View controls" aria-label="View controls" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M12.8 8a4.8 4.8 0 1 1-1.7-3.7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M12.6 2.2v2.6h-2.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.1" fill="currentColor"/></svg></button><button class="stbtn" id="crystal-btn" type="button" title="Supercell bounds" aria-label="Supercell bounds" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M8 1.9l5.2 2.9v6.4L8 14.1 2.8 11.2V4.8z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M2.8 4.8L8 7.7l5.2-2.9M8 7.7v6.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" opacity=".8"/><circle cx="8" cy="7.7" r="1" fill="currentColor"/></svg></button></div><div id="scale-panel"><div class="pn-head"><span class="sc-title">Sphere &amp; Surface Scale</span><button class="pn-close" id="scale-close" type="button" title="Close the scale panel">&times;</button></div><div class="sc-note">Live multipliers on the sizes the script states. A slider is offered only while the structure on screen really draws that kind of geometry.</div><div class="vp-scale hidden" id="cpk-row"><div class="vp-scale-head"><label for="cpk-slider">CPK sphere scale</label><button class="vp-scale-val" id="cpk-val" type="button" title="Reset to the sphere scale the script states (脳1.00)">脳1.00</button></div><input type="range" id="cpk-slider" min="0.1" max="3" step="0.05" value="1" aria-label="CPK sphere scale multiplier" title="Multiplier on the ball every CPK representation draws"></div><div class="vp-scale hidden" id="surf-row"><div class="vp-scale-head"><label for="surf-slider">Surf probe scale</label><button class="vp-scale-val" id="surf-val" type="button" title="Reset to the probe radius the script states (脳1.00)">脳1.00</button></div><input type="range" id="surf-slider" min="0.1" max="3" step="0.05" value="1" aria-label="Surf probe scale multiplier" title="Multiplier on the probe radius every Surf representation states"><div class="vp-scale-head vp-grid-q"><label for="surf-q">Grid quality</label><select id="surf-q" aria-label="Surf grid quality" title="The grid a Surf patch is extracted on: Coarse opens a patch at once, Fine draws the finest"><option value="coarse" selected>Coarse</option><option value="normal">Normal</option><option value="fine">Fine</option></select></div><div id="surf-draw"><span id="surf-draw-label">Surf surface &middot; 0%</span><div class="sd-track"><div id="surf-draw-bar"></div></div></div></div></div><div id="crystal-panel"><div class="pn-head"><h4>Supercell Bounds</h4><button class="pn-close" id="crystal-close" type="button" title="Minimize the crystal panel">&times;</button></div><div class="bnd-row bnd-axis"><label for="bnd-a-min">a</label><input type="number" id="bnd-a-min" value="0" step="0.1" title="lower bound along a" aria-label="lower bound along a"><span class="bnd-dash">&ndash;</span><input type="number" id="bnd-a-max" value="1" step="0.1" title="upper bound along a" aria-label="upper bound along a"></div><div class="bnd-row bnd-axis"><label for="bnd-b-min">b</label><input type="number" id="bnd-b-min" value="0" step="0.1" title="lower bound along b" aria-label="lower bound along b"><span class="bnd-dash">&ndash;</span><input type="number" id="bnd-b-max" value="1" step="0.1" title="upper bound along b" aria-label="upper bound along b"></div><div class="bnd-row bnd-axis"><label for="bnd-c-min">c</label><input type="number" id="bnd-c-min" value="0" step="0.1" title="lower bound along c" aria-label="lower bound along c"><span class="bnd-dash">&ndash;</span><input type="number" id="bnd-c-max" value="1" step="0.1" title="upper bound along c" aria-label="upper bound along c"></div><div class="bnd-presets"><button class="bnd-mini" id="bnd-p2" title="Eight unit cells, 0..2 along every axis">2脳2脳2</button><button class="bnd-mini" id="bnd-p3" title="Twenty-seven unit cells, 0..3 along every axis">3脳3脳3</button><button class="bnd-mini" id="bnd-p4" title="Sixty-four unit cells, 0..4 along every axis">4脳4脳4</button></div><div class="bnd-presets"><button class="bnd-mini" id="bnd-reset" title="Back to the single unit cell, 0..1 along every axis">Reset</button><button class="bnd-mini" id="bnd-origin" title="Keep the spans, move the low corner onto the lattice origin">Align Origin</button></div><div class="bnd-cell" id="bnd-cell-line"></div><div class="bnd-sym" id="bnd-sym-note"></div><div class="bnd-row"><label>Disorder</label><select id="bnd-disorder" title="Show the ordered part plus one disorder group; All shows every alternative the cell lists"><option value="">All</option></select></div><label class="bnd-occ off" id="bnd-occ-label" for="bnd-occ-normalize" title="When one disorder group is selected, count its sites at occupancy 1 in the formula, density and saved files, so the cell describes the ordered variant on screen. All keeps every occupancy the file states."><input type="checkbox" id="bnd-occ-normalize" checked disabled>Selected group fully occupied</label><div class="hk-title">Lattice Planes (h k l)</div><div class="bnd-row hk-row"><label>(h k l)</label><input type="number" id="hk-h" value="0" step="1" title="h"><input type="number" id="hk-k" value="0" step="1" title="k"><input type="number" id="hk-l" value="1" step="1" title="l"></div><div class="hk-val" id="hk-d1"></div><div class="bnd-row hk-row"><label>2nd</label><input type="number" id="hk2-h" value="1" step="1" title="h of the second plane"><input type="number" id="hk2-k" value="0" step="1" title="k of the second plane"><input type="number" id="hk2-l" value="0" step="1" title="l of the second plane"></div><div class="hk-val" id="hk-d2"></div><button id="hk-show" class="bnd-btn" title="Draw the (hkl) plane through the centre of the box">Show Plane</button><button id="xrd-open" class="bnd-btn" title="Calculate the powder X-ray diffraction pattern of the unit cell">Powder XRD Pattern...</button><button id="bvs-open" class="bnd-btn" title="Bond-valence sums per site: how well the coordination around each cation and anion matches its formal valence (read-only)">Bond Valence (BVS)...</button><button id="cav-open" class="bnd-btn" title="Probe the unit cell for closed cavities and open channels and report their volume (read-only)">Cavities...</button><button id="bnd-edit-cell" class="bnd-btn" title="Change the cell parameters; every site keeps its fractional coordinates">Edit Cell...</button><button id="bnd-remove-disorder" class="bnd-btn">Remove Disorder &lt;0.5</button></div><div id="view-panel"><div class="pn-head"><span class="vp-title">Auto Rotate</span><button class="pn-close" id="view-close" type="button" title="Minimize the View controls">&times;</button></div><button class="tbtn" id="spin-btn">Off</button><div class="vp-hint">Drag and release to spin, or hold an arrow key &mdash; the longer the hold, the faster. The next left press stops it.</div><div class="vp-title vp-sub">Display</div><select id="style-select" title="How the structure is drawn: ball and stick (the default), van der Waals spheres, sticks without the atom spheres, or coordination polyhedra for a crystal"><option value="ball">Ball &amp; Stick</option><option value="spacefill">Space-filling</option><option value="stick">Stick</option>${crystalData ? '<option value="polyhedra">Polyhedra</option>' : ''}</select><div class="vp-row"><label for="proj-select">Projection</label><select id="proj-select" title="How the camera projects the structure: Perspective (nearer atoms look larger) or Orthographic (parallel, the way a crystallographic figure is drawn)"><option value="perspective" selected>Perspective</option><option value="orthographic">Orthographic</option></select></div><div class="vp-row"><label for="fog-chk">Depth cue</label><label class="vp-check" title="Fade the geometry farthest from the camera toward the background, the depth cue the reference renderer draws; the colour follows the background"><input type="checkbox" id="fog-chk"> Fade with distance</label></div><label class="vp-check off" id="ortep-line" title="Draw atoms that carry anisotropic displacement parameters as 50% probability ellipsoids"><input type="checkbox" id="ortep-chk" disabled> Thermal ellipsoids (50%)</label><div class="vp-title vp-sub">Rotation Center</div><div class="vp-btns"><button class="tbtn" id="center-btn" type="button" title="Center (C): click an atom in the view to make it the point the view rotates about">Center (C)</button><button class="tbtn" id="center-reset" type="button" title="Return the rotation center to the center of the structure" disabled>Reset</button></div><div class="vp-hint" id="center-hint">Press C or click Center, then click an atom in the view to make it the pivot.</div></div><div id="select-panel"><div class="pn-head"><span class="sp-title">Select Atoms</span><button class="pn-close" id="select-close" type="button" title="Minimize the selection panel">&times;</button></div><input type="text" id="sel-panel-input" placeholder="e.g. 1 3-5 C H 8"><div class="sp-btns"><button class="mbtn mbtn-ok" id="sel-panel-ok">Select</button><button class="mbtn mbtn-cancel" id="sel-panel-clear">Clear</button></div></div><div id="neigh-panel"><div class="pn-head"><span class="ng-title">Neighbours</span><button class="pn-close" id="neigh-close" type="button" title="Minimize the neighbour list">&times;</button></div><div class="ng-line"><label for="ng-radius">Radius (A)</label><input type="number" id="ng-radius" value="3.5" min="0.1" max="12" step="0.1"><label class="ng-chk" for="ng-skip"><input type="checkbox" id="ng-skip" checked>skip bonded</label></div><div class="ng-line"><label>Anchor</label><span class="ng-anchor" id="ng-anchor">click an atom</span></div><div class="ng-summary" id="ng-summary"></div><div class="ng-list" id="ng-list"></div><div class="ng-btns"><button id="ng-select">Select listed</button></div><div class="ng-hint" id="ng-hint">Click a row to select that atom. Crystal images outside the drawn cell are listed with their cell offset.</div></div><div id="int-panel"><div class="pn-head"><span class="ng-title">Non-covalent Interactions</span><button class="pn-close" id="int-close" type="button" title="Minimize the interaction list">&times;</button></div><div class="ng-line ng-types"><label class="ng-chk" for="int-hb"><input type="checkbox" id="int-hb" checked>H-bond</label><label class="ng-chk" for="int-xb"><input type="checkbox" id="int-xb" checked>halogen</label><label class="ng-chk" for="int-cb"><input type="checkbox" id="int-cb" checked>chalcogen</label><label class="ng-chk" for="int-pn"><input type="checkbox" id="int-pn" checked>pnictogen</label><label class="ng-chk" for="int-pp"><input type="checkbox" id="int-pp" checked>&pi;-&pi;</label><label class="ng-chk" for="int-chpi"><input type="checkbox" id="int-chpi" checked>CH-&pi;</label></div><div class="ng-line"><label class="ng-chk" for="int-show"><input type="checkbox" id="int-show" checked>draw dashed lines</label></div><div class="ng-summary" id="int-summary"></div><div class="ng-list" id="int-list"></div><div class="ng-hint" id="int-hint">H-bond: d(H&middot;&middot;&middot;A) &lt; 2.5 &Aring; and D-H&middot;&middot;&middot;A &gt; 120&deg;. Halogen, chalcogen and pnictogen bonds: d(X&middot;&middot;&middot;A) &lt; vdW sum &minus; 0.1 &Aring; and D-X&middot;&middot;&middot;A &gt; 130&deg;; acceptors N, O, S, F, Cl, Br, I. &pi;-&pi;: aromatic 5&ndash;7 rings with a plane angle &le; 30&deg;, centroid distance &le; 4.5 &Aring; and a 2.8&ndash;3.8 &Aring; face gap (parallel/offset), or a &ge; 60&deg; T-shape with one ring edge 3.0&ndash;5.5 &Aring; over the other face. CH-&pi;: H&middot;&middot;&middot;centroid &lt; 3.0 &Aring;, C-H&middot;&middot;&middot;centroid &gt; 120&deg; and the H at least 1.0 &Aring; above the ring face.</div></div><div id="xrd-panel"><div class="xr-title"><span>Powder XRD</span><button class="xr-close" id="xrd-close" title="Close (Esc)">&times;</button></div><div class="xr-line"><label for="xrd-rad">Radiation</label><select id="xrd-rad" title="The X-ray wavelength the pattern is calculated for"></select><label for="xrd-2max">2&theta; max</label><select id="xrd-2max" class="xr-narrow" title="The highest diffraction angle in the pattern"></select></div><div class="xr-summary" id="xrd-summary"></div><canvas id="xrd-canvas" width="440" height="150"></canvas><div class="xr-note" id="xrd-peak-info"></div><div class="xr-note" id="xrd-exp-info"></div><div class="xr-note" id="xrd-note"></div><div class="xr-list" id="xrd-list"></div><div class="xr-btns"><button id="xrd-refresh" class="xr-secondary" title="Recalculate after the structure changed">Recalculate</button><button id="xrd-export" title="Save the drawn curve as a two-column text file">Export .xy</button></div><div class="xr-btns"><button id="xrd-import" class="xr-secondary" title="Overlay a measured two-column 2theta/intensity pattern">Import experimental .xy...</button><button id="xrd-clear-exp" class="xr-secondary" disabled title="Remove the experimental curve">Clear exp.</button></div><input type="file" id="xrd-file" accept=".xy,.txt,.csv,text/plain"><div class="xr-hint">Pattern of the unit cell on screen (the supercell bounds do not change it) with Cromer-Mann form factors, Lorenz-polarisation and a Caglioti Gaussian profile. Click a calculated peak to read its position against the experimental curve.</div></div><div id="cav-panel"><div class="cv-title"><span>Voids and Cavities</span><button class="cv-close" id="cav-close" title="Close (Esc)">&times;</button></div><div class="cv-line"><label for="cav-probe">Probe radius</label><input type="number" id="cav-probe" value="1.2" min="0" max="20" step="0.1" title="Radius of the spherical probe rolled through the cell"><span class="cv-unit">&Aring;</span><button id="cav-run" title="Scan the unit cell with this probe">Analyse</button><button id="cav-clear" class="cv-secondary" title="Remove the drawn surface">Clear</button></div><div class="cv-summary" id="cav-summary">Not analysed yet.</div><div class="cv-note" id="cav-note"></div><div class="cv-list" id="cav-list"></div><div class="cv-hint">A point is free when a probe of this radius fits there without touching an atom (van der Waals radii, periodic images included). The free space is split into components: one whose walk winds through a cell face is an open channel, otherwise it is a closed cavity. Click a row to draw that void as a translucent surface. Volumes are per unit cell, so a supercell shows the same numbers; pockets under 0.5 &Aring;&sup3; are ignored. r_free is the largest sphere that fits at the void's deepest point.</div></div><div id="rotate-panel"><div class="pn-head"><span class="rp-title">Rotate Group Around Axis</span><button class="pn-close" id="rotate-close" type="button" title="Minimize the rotate panel">&times;</button></div><div class="rp-field"><label>Group atoms (click atoms or type, e.g. H581 O380 C44 ...):</label><input type="text" id="rp-group-input" placeholder="e.g. H581 O380 C44 C43 C42 ..."></div><div class="rp-field"><label>Axis atoms (2+ atoms, single-bonded chain):</label><input type="text" id="rp-axis-input" placeholder="e.g. C32 C33 C43 C53  or  C33 C43"></div><div class="rp-btns"><button class="mbtn mbtn-ok" id="rp-apply">Apply &amp; Rotate</button><button class="mbtn mbtn-cancel" id="rp-clear">Clear</button></div><div class="rp-error" id="rp-error"></div><div id="rp-slider-wrap"><div class="rp-slider-row"><label>Angle:</label><input type="range" id="rp-slider" min="0" max="360" step="0.5" value="0"><input type="number" id="rp-angle-input" min="0" max="360" step="0.5" value="0" title="Type an angle (0-360) and press Enter"><span class="rp-angle-val" id="rp-angle-val">0掳</span></div><div class="rp-btns"><button class="mbtn mbtn-ok" id="rp-done">Done</button><button class="mbtn mbtn-danger" id="rp-reset">Reset</button></div></div><div class="rp-hint">Axis atoms are kept fixed; the rest of the selected group rotates around the line through the axis atoms (0锟?60掳).</div></div><div id="charge-labels"></div><div id="charge-panel"></div><div id="summary-panel"></div><div id="opt-panel"></div><div id="opt-reopen">馃搱 Convergence</div><div id="freq-panel"></div><div id="freq-reopen">馃幍 Modes</div><div id="route-panel"></div><div id="route-reopen">鈿欙笍 Route</div><div id="charge-reopen" class="pn-chip" title="Atomic charges, solvent cavity and molecular orbitals">鈿涳笍 Properties</div><div id="summary-reopen" class="pn-chip" title="Open the job summary">馃搵 Summary</div><div id="select-reopen" class="pn-chip" title="Open the Select Atoms panel">Select Atoms</div><div id="neigh-reopen" class="pn-chip" title="Open the Neighbours panel">Neighbours</div><div id="int-reopen" class="pn-chip" title="Open the Non-covalent Interactions panel">Interactions</div><div id="rotate-reopen" class="pn-chip" title="Open the Rotate Group panel">Rotate Group</div><div id="xrd-reopen" class="pn-chip" title="Open the powder XRD panel">Powder XRD</div><div id="cav-reopen" class="pn-chip" title="Open the cavity and void analysis">Cavities</div></div>
<div id="error-msg"></div>
<div id="empty-msg"></div>
<div id="atom-tooltip"></div>
<div id="box-select-rect"></div>
<div id="cmd-overlay" role="dialog" aria-modal="true" aria-labelledby="cmd-title"><div id="cmd-box"><div class="cmd-head"><span id="cmd-title">VMD Command</span><span class="cmd-hint" id="cmd-hint">Enter runs &middot; Tab completes &middot; Esc closes</span><button class="cmd-close" id="cmd-close" type="button" title="Close the command box">&times;</button></div><div id="cmd-output" role="log" aria-live="polite"></div><div class="cmd-row"><span class="cmd-prompt" aria-hidden="true">&gt;</span><input type="text" id="cmd-input" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="mol representation CPK 1.0 0.3" aria-label="VMD command" role="combobox" aria-autocomplete="list" aria-controls="cmd-suggest" aria-expanded="false"><button class="cmd-run" id="cmd-run" type="button" title="Run the command (Enter)">Run</button></div><div id="cmd-suggest" role="listbox" aria-label="Matching commands"></div></div></div>
<div id="modal-overlay"><div id="modal"></div></div>
<script nonce="${nonce}">
window.__MV_HOST__={data:${jsonData},bondPerception:${bondPerceptionSource},bvs:${bvsSource}};
</script>
<script nonce="${nonce}">
${threeJsContent}
</script>
<script nonce="${nonce}">
${viewerJs.trimEnd()}
</script>
</body>
</html>`;
}
