import { Atom, Bond, MolecularData } from '../types';
import { ghostFromLabel } from '../tools/ghostAtoms';
import { normalizeElementSymbol } from '../tools/periodicTable';

export function parseMol2(content: string): MolecularData {
    const lines = content.split(/\r?\n/);
    const atoms: Atom[] = [];
    const bonds: Bond[] = [];
    let title = '';
    let hasExplicitBonds = false;

    let i = 0;
    // The counter runs across the whole file, not per `@<TRIPOS>ATOM` block: a
    // MOL2 may hold several MOLECULE blocks, and restarting the numbering at
    // each block made two atoms share `index` and let a bond from the second
    // block address the first block's atoms.
    let atomIndex = 0;
    // MOL2 bonds name atoms by `atom_id` (the first column), which need not be
    // contiguous — a coordinate row this reader has to skip would otherwise
    // shift every later bond onto the wrong atom. The map is built as the atom
    // rows are accepted, so a bond resolves to the atom that actually exists.
    // It is block-local: a second MOLECULE block usually restarts its ids at 1,
    // and a file-wide map would resolve those bonds to the first block's atoms.
    // `atomIndex` alone stays continuous across blocks.
    let idToIndex: { [id: number]: number } = {};
    let unresolvedBonds = 0;
    /** SYBYL types that name no element (`LP`, `Any`, …), for the warning. */
    const skippedTypes = new Set<string>();
    let skippedRows = 0;
    // `@<TRIPOS>SUBSTRUCTURE` names each residue and the atoms it holds:
    // `1 LIG1 1 GROUP 0 ** 0 **** Root`. The id → name map is applied to the
    // atoms after the whole file is read, because the block usually follows the
    // atom block it describes. A MOL2 without the block leaves the fields unset
    // rather than inventing one residue per atom.
    const substructureNames = new Map<number, string>();

    while (i < lines.length) {
        const line = lines[i].trim();

        if (line.startsWith('@<TRIPOS>MOLECULE')) {
            i++;
            if (i < lines.length) {
                title = lines[i].trim();
            }
        } else if (line.startsWith('@<TRIPOS>ATOM')) {
            i++;
            idToIndex = {};
            while (i < lines.length && lines[i].trim() !== '' && !lines[i].trim().startsWith('@<TRIPOS>')) {
                const parts = lines[i].trim().split(/\s+/);
                if (parts.length >= 6) {
                    // Tripos writes a dummy atom with the type `Du`; the type
                    // field is also the only place a ghost can be named here,
                    // since a MOL2 atom line has no separate ghost marker.
                    // The field is a SYBYL TYPE, not an element: `C.3`, `N.pl3`
                    // and `Cl` name one, but `LP` (a lone pair), `Any`, `Het`,
                    // `Hal` and a bare `X` name a query or a pseudo-atom. Taking
                    // the field verbatim made "Lp" and "Any" elements the
                    // viewer then drew and valence-solved as atoms; only a real
                    // symbol is accepted now, and the rest are counted so the
                    // file's own defect is reported.
                    const rawType = parts[5];
                    const elementRaw = rawType.split('.')[0];
                    const ghost = ghostFromLabel(elementRaw);
                    const element = ghost ? ghost.element : normalizeElementSymbol(elementRaw);
                    if (!element) {
                        skippedTypes.add(elementRaw);
                        skippedRows++;
                        i++;
                        continue;
                    }
                    const x = parseFloat(parts[2]);
                    const y = parseFloat(parts[3]);
                    const z = parseFloat(parts[4]);

                    if (!isNaN(x) && !isNaN(y) && !isNaN(z)) {
                        const atom: Atom = { element, x, y, z, index: atomIndex };
                        if (ghost) atom.ghost = true;
                        // `@<TRIPOS>ATOM` columns 2 and 8 name the atom and the
                        // residue (substructure) it belongs to
                        // (`N1 0.0 0.0 0.0 N.3 1 LIG1 0.0`). They are what a
                        // `name`/`resname` selection reads, and they were being
                        // read and dropped.
                        const atomName = (parts[1] || '').trim();
                        if (atomName !== '') atom.atomName = atomName;
                        const resName = (parts[7] || '').trim();
                        if (resName !== '') atom.resName = resName;
                        // Column 7 is the substructure id, which is the `resid`
                        // a selection compares; column 8 is its name.
                        const resId = parseInt(parts[6], 10);
                        if (isFinite(resId)) atom.resSeq = resId;
                        atoms.push(atom);
                        const id = parseInt(parts[0], 10);
                        if (!isNaN(id) && idToIndex[id] === undefined) idToIndex[id] = atomIndex;
                        atomIndex++;
                    }
                }
                i++;
            }
            continue;
        } else if (line.startsWith('@<TRIPOS>BOND')) {
            hasExplicitBonds = true;
            i++;
            while (i < lines.length && lines[i].trim() !== '' && !lines[i].trim().startsWith('@<TRIPOS>')) {
                const parts = lines[i].trim().split(/\s+/);
                if (parts.length >= 4) {
                    const id1 = parseInt(parts[1], 10);
                    const id2 = parseInt(parts[2], 10);
                    const bondTypeStr = parts[3].toLowerCase();
                    let order = 1;
                    if (bondTypeStr === '2') {
                        order = 2;
                    } else if (bondTypeStr === 'ar') {
                        order = 1.5;
                    } else if (bondTypeStr === 'am') {
                        order = 1;
                    } else if (bondTypeStr === '3') {
                        order = 3;
                    } else if (bondTypeStr === 'du') {
                        order = 1;
                    } else {
                        const parsed = parseFloat(bondTypeStr);
                        if (!isNaN(parsed)) order = parsed;
                    }

                    const atom1 = id1 >= 0 ? idToIndex[id1] : undefined;
                    const atom2 = id2 >= 0 ? idToIndex[id2] : undefined;
                    if (atom1 === undefined || atom2 === undefined) {
                        // A bond whose id names no atom this file listed cannot
                        // be drawn; falling back to `id - 1` would silently join
                        // whatever atom now sits at that position. Count it so
                        // the file's own defect can be reported.
                        unresolvedBonds++;
                    } else if (atom1 !== atom2) {
                        const exists = bonds.some(b =>
                            (b.atom1 === atom1 && b.atom2 === atom2) ||
                            (b.atom1 === atom2 && b.atom2 === atom1)
                        );
                        if (!exists) {
                            bonds.push({ atom1, atom2, order });
                        }
                    }
                }
                i++;
            }
            continue;
        } else if (line.startsWith('@<TRIPOS>SUBSTRUCTURE')) {
            // `@<TRIPOS>SUBSTRUCTURE` names each residue/substructure:
            //   `1 LIG1 1 GROUP 0 ** 0 **** Root`
            // Column 1 is the id the atom block's residue column refers to and
            // column 2 the name a `resname` selection reads. Only those two are
            // taken: the rest of the record (`root_atom`, type, dictionary
            // fields, the trailing atom list some writers add) varies between
            // writers, so reading a slot by position would attach the wrong
            // string to a structure from a different tool.
            i++;
            while (i < lines.length && lines[i].trim() !== '' && !lines[i].trim().startsWith('@<TRIPOS>')) {
                const parts = lines[i].trim().split(/\s+/);
                if (parts.length >= 2) {
                    const id = parseInt(parts[0], 10);
                    const name = (parts[1] || '').trim();
                    // `****` is the format's "no value", not a residue called
                    // "****": a name a selection could never be written for.
                    if (isFinite(id) && name !== '' && name !== '****') substructureNames.set(id, name);
                }
                i++;
            }
            continue;
        }

        i++;
    }

    // The substructure table is applied after the whole file is read, because
    // the block conventionally follows the atoms it describes. It names the
    // residue of each atom by the id the atom block already stated, and gives
    // every atom of a substructure the segment name the block carries (a MOL2
    // substructure is the closest thing the format has to a VMD segment). An
    // atom whose residue id names a substructure the file does not list keeps
    // what its own row stated.
    if (substructureNames.size > 0) {
        for (const atom of atoms) {
            const resId = atom.resSeq;
            if (resId === undefined) continue;
            const name = substructureNames.get(resId);
            if (name === undefined) continue;
            // The atom row's own residue name wins: it is the same string in a
            // well-formed file, and in a file that disagrees the row is the
            // closer statement about that atom.
            if (!atom.resName) atom.resName = name;
            atom.segName = name;
        }
    }

    const warnings: string[] = [];
    if (skippedTypes.size > 0) {
        const names = Array.from(skippedTypes);
        const shown = names.slice(0, 4).join(', ') + (names.length > 4 ? ', …' : '');
        warnings.push(skippedRows + ' atom row' + (skippedRows === 1 ? '' : 's') +
            ' whose SYBYL type names no element (' + shown + ') ' +
            (skippedRows === 1 ? 'was' : 'were') + ' left out: a lone pair or a query atom is not an atom ' +
            'the viewer can draw');
    }
    if (unresolvedBonds > 0) {
        warnings.push(unresolvedBonds + ' bond' + (unresolvedBonds === 1 ? '' : 's') +
            ' name an atom id the file does not list: those bonds were left out');
    }
    return warnings.length > 0
        ? { atoms, bonds, title, hasExplicitBonds, warnings }
        : { atoms, bonds, title, hasExplicitBonds };
}
