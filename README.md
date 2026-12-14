# Molecular Viewer 3D

**English** | [简体中文](#简体中文)

**Jump to**

- **Features** — [overview](#features) · [molecular editing](#molecular-editing) · [trajectory and vibrations](#trajectory-and-vibrations) · [structure diff](#structure-diff) · [crystal structures](#crystal-structures) · [VMD TCL scripts](#vmd-tcl-scripts) · [supported formats](#supported-file-formats)
- **Getting started** — [installation](#installation) · [usage](#usage) · [opening files](#opening-files) · [importing a structure](#importing-a-structure) · [controls](#controls)
- **More** — [development](#development) · [contributing](#contributing) · [changelog](#changelog) · [license](#license)

## English

A clean, fully featured 3D molecular viewer and editor for VS Code / Trae — entirely self-contained, with no external program to install or launch, and able to stand in for common desktop structure-visualization software in everyday viewing and editing work. It opens Gaussian, ORCA, MOPAC, xtb and VMD output alongside common structure formats, renders and edits them interactively, follows optimisation trajectories, compares structures and inspects crystals — including files on remote servers over Remote-SSH.

### Features

- **Four display styles** — **Ball & Stick** (default), **Space-filling**, **Stick** and **Polyhedra**. Polyhedra draws a translucent coordination hull around every metal or metalloid centre with at least four non-centre neighbours and completes the shell across crystal faces; centres with too few neighbours, a planar shell or an all-metal shell stay ball-and-stick. Polyhedra is available for crystal pages only and cannot be used in Diff mode. Choose the style under **Display** in the **View** card: it belongs to the view, so edits, frame changes, undo and optimisation keep it. Ghost atoms stay small markers and every atom remains clickable in every style.
- **Bond orders** — Single, aromatic (one solid + one dashed line), double and triple bonds are drawn differently. Aromatic dashes are planned per aromatic system, so they stay inside a ring or form one continuous band along a chain. The aromatic order 1.5 is only given to a bond that lies on a ring of aromatic bonds: a ring alkene or imine, and a C=C of the same length between two rings, is a double bond, so it is drawn, exported to MOL2 and used by Molecular Mechanics as one.
- **Automatic bond detection** — When a file carries no connectivity, bonds and bond orders are inferred from coordinates using element-pair bond lengths and a valence/charge check, so groups such as nitro, ammonium and carboxylate are drawn correctly and formal charges are derived. Atoms outside their usual valence are reported. Bonds stated by GJF connect sections, MOL2 files, PDB `CONECT` records and PDB `SSBOND` disulfides are preserved — a disulfide is merged over the perceived bonds rather than replacing them — and connectivity is re-derived after atoms are moved.
- **Molecular info panel** — The top-left corner shows the Hill formula, atom count, charge, electron count and spin multiplicity; crystal files add the full unit-cell composition. If the parser had to work around something in the file, an amber line names the issue instead of hiding it.
- **Non-covalent interactions** — The **Interactions** mode lists H-bonds (H···A < 2.5 Å, D–H···A > 120°), halogen/chalcogen/pnictogen contacts, π–π stacking (parallel, parallel-displaced or T-shaped) and CH–π contacts, nearest first. Each type has its own checkbox, count and dashed guide; click a row to select both partners. Crystal searches include periodic images. Escape or View closes the mode.
- **Two-row toolbar** — Editing tools occupy the first row; contact tools, selection tools and view/action controls the second. Each row scrolls horizontally on its own, so every button is reachable even in a narrow panel.
- **Collapsible cards** — Every floating card can be hidden with **×** and leaves a named chip at its screen edge; clicking the chip restores the card at the same place and size. The layout narrows and stacks cards so they never cover one another or leave the viewport.
- **Mouse and touch** — Drag to rotate, scroll to zoom, middle/right-drag to pan with the grabbed point locked under the cursor, and hover an atom for its element and coordinates. Arrow keys rotate, Delete deletes the selection (or enters Delete Atom mode), and touch supports one-finger rotation and pinch zoom. See [Controls](#controls) for the full list.
- **Auto Rotate** — In View mode, turn on **Auto Rotate** in the bottom-right panel to throw the view. A rotating drag keeps spinning in the direction and at the speed it was released with (only the last 120 ms count), and a held arrow key accelerates the spin. The next left press stops it; a right/middle press pans without stopping. It turns the camera only, never the coordinates.
- **Center** — In View mode, press **C** (or **Center** in the bottom-right panel) and click an atom: the view then turns about that atom instead of the structure's centre. The cursor is a crosshair while picking; a click sets the pivot and a drag still rotates, told apart at 4 px, so a click never turns the structure and a drag never moves the pivot. The picked point holds its pixel while the structure turns around it. The pivot survives zoom, pan, restyle, edits and tool switches; **Reset** returns it to the centroid, and Reset View, a new molecule, a crystal bounds change or a comparison clears it. It is view-only — no coordinate is changed.
- **Alt-drag edits the coordinates** — In View mode, hold **Alt** while dragging: left-drag rotates the structure and right/middle-drag translates it. The atoms move rather than the camera, so **Save As** writes the orientation you dragged to. One undo step per drag, and no bonds are re-derived because a rigid transform changes no distance. In Diff mode and on crystals the drag stays view-only.
- **Orientation axes** — A gizmo at bottom-left shows Cartesian X/Y/Z axes for molecules and lattice a/b/c axes for crystals, following every rotation. **Reset View** restores the initial orientation.
- **Remote-SSH** — Parsing and saving run on the remote host while the 3D view runs locally, so the extension works unchanged on a remote Linux server.
- **VMD TCL scripts** — Opening a VMD script reproduces its representations, colours, selections and surfaces, plays the trajectory its `mol addfile` commands append, lists every Surf patch with its own show/hide checkbox (named after its egg when egg metadata is present), and includes multiple molecules whose views are kept when you switch between them. A **Reps** card lists every representation with its own show/hide, hover highlight, click-select and Solo, a colour-scale legend shows the numbers behind any scalar colouring, and nothing the script states is dropped in silence. See [VMD TCL scripts](#vmd-tcl-scripts).
- **Main input files** — Opening a computational-chemistry input shows the structure it names instead of the script text. **LAMMPS** follows `read_data` and `include` (wildcards included) and applies `units`, `atom_style`, `mass` and `dump_modify element`; **ORCA** reads `* xyzfile <charge> <mult> <file>`; **ABINIT** reads `xyzfile` and `include`; **ABACUS** `INPUT` opens the `STRU` named by `stru_file` (default `STRU`); **CP2K** reads `COORD_FILE_NAME` (XYZ/PDB/CP2K) and expands `@INCLUDE`, `@SET`/`$VAR` and `@IF`/`@IFDEF` branches first. Quoted and relative/absolute paths are resolved, and a bare `data` file opens on its own. A reference that cannot be read is reported as a warning and no atoms are drawn (a CP2K inline `&COORD` is kept when its `COORD_FILE_NAME` is missing); Save As starts in the referenced file's folder.
- **Performance with large structures** — The scene redraws only on interaction or change, and GPU resources are released on rebuild. Detail adapts to structure size, and spheres and bonds are drawn with instancing, so structures with thousands of atoms stay responsive. Move Atoms rebuilds only the bonds touching the selection, and long logs are parsed in a single pass. Opening a large file — a long optimisation log, a binary trajectory or a VMD scene — shows a cancellable percentage bar in whole points (bytes while reading, lines while parsing, with the number also in the message), and the same feedback covers the file Diff and Import read; an optimisation log is watched from 256 KiB, other structures from 4 MiB.

#### Molecular Editing

- **Bond length** — Select two atoms, fix one side, choose **Translate Group** (move the atom and its connected subtree) or **Translate Atom**, then drag the slider or type a value; the 3D view previews in real time. The same dialog also edits bond order (none / single / aromatic / double / triple — choosing "None" deletes the bond).
- **Bond angle** — Select three atoms (the second is the vertex), fix or move either side, and adjust with the slider or numeric input; preview is live.
- **Dihedral** — Select four atoms and adjust the dihedral the same way.
- **Add atom or group** — Click **Add Atom/Group**, click an anchor atom, then choose **Atom** or **Group** in the dialog. **Atom** offers one of 70+ elements, bond length, bond order and the ghost switch, exactly as before. **Group** offers 29 substituents — phenyl, 1-naphthyl, 2-pyridyl, the C3–C6 cycloalkyls, 2-norbornyl, 1-bicyclo[2.2.2]octyl, 1-adamantyl, ethyl, n-propyl, isopropyl, n-butyl, isobutyl, ethynyl, acetyl (keto), formyl, carboxyl, amide, ureido, nitro, nitroso, cyano, sulfo, sulfino, phosphine oxide, OMs (mesylate) and OTs (tosylate); each group is added complete with its own hydrogens, carries its own 3D geometry (aromatic rings stay planar, strained rings and bridgehead cages keep their real angles), sits on the anchor's free direction at the element's usual C–X bond length, and is rolled to the orientation that overlaps existing atoms least. Choosing one type empties the other's controls. Groups are not available for crystals or in Diff; the Atom type still is.
- **Delete atom** — Click an atom and confirm; indices are updated automatically. To delete several atoms, select them first and press Delete.
- **Replace atom or group** — Click **Replace Atom/Group**, select one or more atoms (click again to deselect), then click the button again and choose **Atom** or **Group**. **Atom** replaces each selected atom with a new element (or makes it a ghost) at unchanged coordinates, crystal base atoms included. **Group** accepts only terminal atoms — exactly one bond — and replaces each with the chosen group along the bond direction the old atom had, at the parent element's usual C–X length; atoms with two or more bonds, ghosts, a pair that selects both ends of one bond, and coincident atoms are listed in the dialog with **Replace** disabled. Groups are added complete with their own hydrogens; each replacement is one undo step and is recorded in the saved title.
- **Ghost atoms** — Mark a position with no nucleus, electrons or bonds — the counterpoise (BSSE) marker. Add one with the Add Atom/Group dialog's **Atom** type (`Ghost` switch or the `X (dummy point)` element); the Replace Atom/Group dialog's **Atom** type turns a whole selection into ghosts of their own elements. Ghosts are excluded from bonding, formula, electron count, Add H and MM, are drawn as faint markers, and round-trip through every format that can express them (Gaussian `C-Bq`, ORCA `C:`, XYZ/PDB dummy markers and others). Crystal structures cannot contain ghosts.
- **Add H** — **Add H** fills the selected atoms' missing valences with hydrogens, using element-specific bond lengths, angles and the centre's hybridization. Aromatic and partial bond orders are resolved to whole hydrogens (carbon by its σ-bond count), so a 1.5 bond neither overfills nor underfills a centre; when a file states connectivity but no bond order at all (a PDB `CONECT` table, a Gaussian `connect` section), a carbon's own shape and bond lengths decide its hybridization, so an aromatic ring or a carbonyl is not saturated with hydrogens it does not have and a wide methylene of a large saturated ring is not read as a CH. A formal charge carried by an atom decides how many bonds its centre should have (`[O-]` with one bond is complete), and a centre whose neighbour has no usable coordinates is left alone and reported rather than guessed at. Existing atoms never move, re-running adds nothing, hydrogens that would clash are skipped and reported, and the whole addition is one undo step. Not available for crystals or in Diff.
- **MM Optimize** — The **MM Optimize** panel runs the built-in, dependency-free force field. Set every parameter yourself or use **Low / Medium / High** presets, choose the atoms to relax and start. Only the selected atoms move, but fixed atoms still exert bonded and non-bonded forces. The run streams live coordinates with energy and force plots, reports the energy change, steps, stop reason and final forces, and offers **Pause/Resume** and **Restore initial**. A run is one undo step and is interrupted when you switch tool, frame or molecule, or delete atoms (Delete with a selection, Ctrl+X); limits are 3000 atoms, 500 steps or 5 s. Not available for crystals or in Diff.
- **Import structure** — Bring in a second structure from a file or a SMILES string, optionally as multiple copies; see [Importing a structure](#importing-a-structure).
- **Select Atoms** — Type atom numbers (1-based), ranges (`3-10`), elements (`C H`) or an element with an atom number (`C1 O2`, meaning atom 1 if it is a carbon, atom 2 if it is an oxygen) in the floating panel, or click atoms directly; selected atoms glow yellow. Clicking a selected atom deselects it, and selections accumulate.
- **Box Select** — Drag a rectangle to select every atom inside it. The selection carries over between Box Select and Select Atoms and into most editing tools.
- **Clipboard and batch delete** — **Ctrl+C / Ctrl+X / Ctrl+V** copy, cut and paste fragments with the viewer's own clipboard; **Ctrl+A** selects all atoms; **Delete** removes the selection, and in Diff it is refused like every other editing tool, so the comparison's structure stays intact. A copied real atom keeps its formal charge, and a fragment that can state totals — a whole-structure copy, or a subset whose every atom carries a formal charge — also carries its total charge and multiplicity, so a cut-and-paste round trip leaves the electronic state unchanged. Pasting is not available for crystals or in Diff.
- **Undo and Redo** — Every edit is one undo step, and undo and redo walk a two-stack history: each undo pushes the state it leaves onto the redo stack, and **Redo** (Ctrl+Shift+Z, or the **Redo** button) replays it step by step; both stacks hold 50 entries. Each physical press-and-release of a shortcut is exactly one step — holding the key down does not repeat it. Editing after an undo starts a new branch and drops the old redo steps. The history belongs to the structure on screen, so it follows a frame or a script molecule: navigating away and back brings that frame's history back, both stacks included, and a snapshot of one frame is never applied to another (the parked histories share a fixed atom budget, oldest out first). **Cancel** in a dialog restores the coordinates it started from without leaving a step behind — the Modes displacement slider comes back with them — and an **OK** that changed nothing likewise leaves no step (the redo branch the dialog's snapshot displaced comes back with it); the editor's own Undo/Redo commands wait while a dialog is open, as the shortcuts do. A control that wrote the geometry moves with it too: the Rotate Group angle and the Modes displacement slider come back on the value the restored structure carries, so the panel never describes a structure that is no longer on screen. A reload or revert starts a new history.
- **Save As** — Export to XYZ, Gaussian GJF, ORCA Input, MOL2, MDL Mol, PDB, MOPAC, Turbomole Coord, CIF, VASP POSCAR, Gaussian Cube or VESTA, plus periodic **ABACUS STRU**, **ABINIT**, **Quantum ESPRESSO** (`pw.x`), **LAMMPS data**, **CP2K input**, **GROMACS** and **Extended XYZ**. GJF keeps its Link 0, route, charge/multiplicity and connect section, and a structure saved from a Gaussian **log** inherits the header the job echoed — its real `%nproc`/`%nprocshared`, `%mem`, checkpoint name and route card — instead of a fixed `%mem=4GB / %nproc=4 / # B3LYP/6-31G(d)`. A checkpoint's scratch path is reduced to its file name (the save dialog says so, and its header note appears only when the header came from a log), and the restart keywords such a continuation states (`geom=allcheck`, `guess=read`, `scrf=check`, `genchk`) are dropped, because the new input carries its own geometry. Its title section is always a single line (Gaussian reads only one, and a second would push the charge/multiplicity line out of place), and it states this save's own provenance rather than repeating the opened file's title. For crystals, two extra "displayed cluster" formats (XYZ/GJF) write the region on screen as a molecule, with a **Keep whole molecules** switch. Periodic formats write the unit cell; CP2K, GROMACS and Extended XYZ also write the displayed atoms as a molecule (inside a bounding box, or with `pbc="F F F"`). A trajectory frame writes the frame on screen, and CP2K, GROMACS and Extended XYZ keep that frame's own cell instead of wrapping it in a bounding box. Crystal formats are available whenever a crystal is loaded. MDL Mol is written as a valid V2000 file (three header lines, fixed-width counts, Angstrom coordinates) and opens back through the viewer's own molfile reader, connectivity included; PDB records use the spec's own columns and sorted `CONECT` pairs, with a multiple bond written as a repeated serial so the order survives a save and a re-open, and a LAMMPS data file carries its `Bonds` section. The file that was written becomes this session's save target: the next **Save As** starts beside it and offers its name, and **Ctrl+S** re-writes that same file in that same format without asking again.
- **Save, close and hot exit** — The viewer is an editable editor: an edit marks the tab modified, and closing the tab or the window asks before the structure and its undo history are dropped. **Save** (Ctrl+S, *Save All*, or the close prompt's Save) writes through the format dialog, and once a file has been written it rewrites that file; a dismissed dialog leaves the document modified for the next prompt. **File: Revert File** re-reads the file and rebuilds the view. A window closed with unsaved edits keeps them: the editor's hot-exit backup stores the structure on screen (atoms, bond orders, ghosts, the electronic state, a crystal's cell, a switched symmetry state, the script molecule on screen and every frame edited in that session) and the same file reopens on it after a reload. Nothing is written into the opened file by the viewer itself — saving is still an export, and the tab keeps the name of the file it opened.
- **The file changed on disk** — the view draws the copy it read when the tab opened. When another program (an editor, a script, the job still appending to its own log) changes that file, a notice at the top of the canvas offers **Reload**, which reads the file again and rebuilds the view — it never reloads on its own, because an optimisation log is rewritten every few seconds while it runs. Reloading replaces the edits made in this tab, which is what the notice says; a file that was deleted is reported without a reload button.
- **PNG snapshot** — **PNG**, beside Save As, exports the 3D view as a PNG image. Choose 1–4× the viewport and a background: the viewer's dark, white, or transparent. The image is the structure exactly as drawn — orientation, display style, cell edges and their a/b/c labels, and any surface, plane or interaction guide — without the panels, info box or orientation axes. It is drawn at exactly the pixel size the dialog names (a 4× request past the GPU or the 20 MP export limit is reduced evenly, and the option says so), and the file starts beside the source as `<name>-snapshot.png`.
- **Saved files record their history** — Title or comment lines receive a short provenance line such as `MV: from opt.log, frame 12 of 40; 2 atoms deleted, translated`. It follows edits and undo, is not stacked when a viewer-produced file is saved again, and formats without a title line are written as before. A saved file is a new file with its own header, so that line describes this save only: the opened file's title is not appended, and a tail it carried is never inherited.
- **Rotate Group** — Select a group and 2+ axis atoms, then rotate 0–360° around the orange axis with a slider or numeric input. Axis atoms stay fixed, bonded axis atoms must be joined by single bonds, each adjustment is one undo step, Undo/Redo bring the slider back to the restored angle, and **Reset** reverts the whole session.
- **Move Atoms** — Plain left-drag or arrow keys rotate the view and right-drag pans it; **Ctrl+left-drag** or **Ctrl+arrow keys** rotate the selected fragment, and **Ctrl+right-drag** translates it. Bonds stretch with the atoms and are re-judged on release; authored MOL2/PDB/GJF bonds are kept unless pulled beyond the cutoff. One undo step per drag. Not available for crystals.
- **Continuous editing** — After confirming an edit, the current mode stays active so you can make the next adjustment immediately.

#### Trajectory and Vibrations

- **MD trajectories** — GROMACS XTC/TRR, CHARMM/NAMD/LAMMPS DCD, xTB `.trj` and multi-frame XYZ or LAMMPS text dumps open as structures with the same frame navigation. Binary files are recognised by their magic, so a renamed `.xtc`, `.trr` or `.dcd` still opens; the matching topology (`.gro`, `.pdb`, `.ent`, `.xyz`/`.extxyz`, `.data`, or the LAMMPS `read_data` file) supplies elements, colours and bonds, and each frame's box is drawn as a plain wireframe. A bond whose atoms are wrapped onto opposite faces is drawn to the nearest periodic image of its far atom — the same short stub across a face that a crystal draws — rather than through the whole box, triclinic frames included. The trajectory is drawn against one fixed centre, so the box wireframe holds still while the molecules move inside it. Frame labels name the step and XTC/TRR time (`Step 2500 · t = 5 ps`) or the LAMMPS timestep; large trajectories are sampled evenly with a warning, and missing topology, truncated frames and unknown elements are reported rather than guessed. Diff and Import ask which frame to use. A program output that prints one geometry per step gets the same frame navigation: every `MDSTEP` of an ABACUS `MD_dump`, every `ATOMIC_POSITIONS` block of a Quantum ESPRESSO relax or MD output (each in the cell printed above it) and every coordinate table a CP2K output repeats — each frame brings its own cell, a geometry that repeats the one before it is not a frame, and a file with a single geometry keeps opening as the crystal it is.
- **Frame navigation** — ◀/▶ steps through optimisation or trajectory frames, a jump field goes to any frame, and **Auto Play** (or Space) runs at 200 ms per frame, stopping on the last frame (the converged geometry of an optimisation); pressing Play there starts again. A sequence is read from the keyboard: Space plays and stops, `,`/`.` step one frame, `[`/`]` step one frame as well wherever the document has no molecule list to step (so they work on a log, a trajectory and a one-molecule script alike), and Home/End jump to the ends. An optimisation sequence is drawn in its **first frame's pose**: every step is superimposed on the first with a rigid best fit (rotation + translation only, the shape untouched), so a run that re-orients the molecule between steps relaxes in place instead of tumbling — Gaussian prints the input geometry in the input orientation and every later step in the standard orientation, and an `Opt=Symm` run re-derives that frame from the point group each step. The internal geometry still changes and every measurement is unchanged, because the fit is a rigid motion. A trajectory (whose box is the reference), a crystal, a frame that states a cell and a frame that is not the first frame's atom list are never moved, and a file already written in one orientation keeps its coordinates to the last digit. An edit belongs to the frame it was made on: a moved atom, a changed bond or an added atom is kept when you step away and comes back, for a log frame and a trajectory frame alike.
- **Route keywords** — Gaussian logs and ORCA outputs gain a collapsible **Route** panel that breaks the run's keywords into tokens and options, with an `opt` badge on optimisation jobs; a card is read whether it is written `#p B3LYP/6-31G(d) opt freq` or, as Gaussian on Windows prints it, `#B3LYP/6-31G(d) opt freq`. The same parse decides whether the Convergence panel appears, job by job: a single-point `force`/`freq` job shows no curve, and the `Freq` job an `opt freq` run adds as a second job does not add a point to the optimisation's series — the table it repeats describes the geometry it was handed, not a step.
- **Convergence** — The **Convergence** panel plots energy, max/RMS force and max/RMS displacement against step, with threshold lines taken from the file (ORCA tolerances or the Gaussian defaults). Force and displacement use log axes; hovering a point shows its step, value and energy, and the step on screen is ringed with a vertical guide whichever frame is displayed — every frame is linked to its own step, so a log that prints the input orientation as an extra frame still marks the right point. Gaussian `SCF Done`, external-optimizer energies, ORCA cycles and xtb gradient norms are supported. A file that holds a relaxed scan or an IRC path shows its own card instead (see below).
- **Relaxed scans and IRC paths** — A Gaussian relaxed scan opens the card as **Scan**, not **Convergence**: one point per scan value, each with its optimized structure, total energy, max/RMS force, max/RMS displacement and the optimizer steps it took, plus the driven coordinate from the file's own parameter table (a bond length in Å or an angle/dihedral in degrees). The card draws all three series — energy, force and displacement — with the driven coordinate on the x axis: its values are the ticks and its name the axis title. The row of the point on screen stays highlighted on an intermediate step of that point, and opening the file marks the first scan point. A run that stopped early still lists the points it reached and the total it set out to take. A Gaussian IRC opens as **IRC / Path**: the forward and reverse halves of one calculation are joined into a single reaction path — reverse points descending to the transition state, the TS row, then forward points — in one energy chart and one clickable row per point (`R24 … R0`, `TS`, `F0 … F24`). A calculation that ran one direction only shows that side alone, and a file with two IRC jobs gets one joined path per run. The frame list follows the same order, so frame 1 — the structure the page opens on — is the path's leftmost point and Auto Play runs the reaction from one end to the other (a forward-only run starts at the barrier, a reverse-only run ends at it). Frame labels use the same names as the rows (`R24 … R0`, `TS`, `F0 … F24`), prefixed with `Run N · ` when a `--Link1--` file holds more than one IRC calculation. A row takes the view to that point's geometry, and hovering a chart point names its half and point (`Reverse · point 12`, `Transition state`, `Forward · point 3`). Neither is drawn as an optimisation series: a scan's per-point steps are not steps of one convergence, and an IRC is a path, not a relaxation.
- **Normal modes and manual displacement** — Frequency runs add a **Modes** panel listing harmonic frequencies and symmetries; imaginary modes are marked `*` and ORCA's zero translational/rotational modes are removed. Click a row (or ▶) to animate a mode. The circle at the row end selects a mode for **Manual Displacement**: set a scale from −1.00 to +1.00, combine several modes, and the structure becomes equilibrium + Σ(scale × mode). **Reset** returns to equilibrium and **Save As** writes the displaced geometry; playback always starts from the undisplaced equilibrium. Edits that replace the structure end the session, and Undo/Redo carry the block with the structure: a step that restores a displaced geometry puts the slider, the component list and the row markers back on the share those atoms carry.
- **Atomic charges** — A Gaussian log that prints a population analysis gains a **Properties** card (the *Electronic Structure* card; its **Charges** tab) listing the schemes the file itself states (Mulliken, ESP, APT, Hirshfeld, …), with the atom count a partial table covers. **Show the value on every atom** writes the charge over each atom; **Colour the atoms by charge** paints the structure on a ramp symmetric about zero — red negative, grey at zero, blue positive, depth by magnitude, lifted so mid-range charges stay visibly red or blue and the ends are saturated — and half bonds follow their atom's colour. The legend states the scale, the stat line gives the range and the sum (which reproduces the charge the file states), and hovering an atom adds its charge to the tooltip. A table belongs to the geometry it was computed for: choosing a scheme or switching the values/colours on takes the view to that frame — the same move a played normal mode makes, with the edit history carried across — and navigating away afterwards paints nothing, names both frames and offers **Show frame n**; the switches keep their state so the values appear as soon as the right frame is on screen. A value is drawn only on the atom it was read for, so an edited structure shows nothing rather than somebody else's number. Both switches are view state, like Color by Beta, and each turns the other off. The same card carries the **Cavity** and **Orbitals** tabs described below.
- **Job summary** — A **Summary** card lists each job's headline results as the file states them: every SCF energy under its own label (`E(RPM7)`, `E(RwB97XD)`), **RMS Gradient Norm**, the dipole moment with its X/Y/Z components, the point group, charge/multiplicity, atoms and basis functions, SCF cycles, **Job cpu time**, **Elapsed time** and the termination (an error termination is marked). A `--Link1--` file shows one block per job. Each value is the last one that job printed, so the block describes the job's **last SCF** — for an optimisation, the converged geometry rather than the frame on screen — and the note under it names that SCF; a value the log only printed at an earlier step (a run that was cut short) carries an amber `SCF n` mark instead of being shown beside a later energy as if it belonged there. Nothing is derived, defaulted or rounded: a number keeps the digits the log printed.

#### Electronic Structure: Charges, Cavity and Orbitals

- **One card, three readings of the same job** — The **Properties** chip opens the *Electronic Structure* card: **Charges** (the population analyses the file prints, coloured on the atoms or written on them), **Cavity** (the spheres the solvation model built) and **Orbitals** (the level diagram and the isosurfaces). Only the tabs a file can fill are enabled, so a log with charges and no cavity shows two.
- **Levels and occupations** — A log's own eigenvalue dumps are read in the same single pass (the last complete SCF — the one whose virtual block was reached — and its occupied/virtual split IS the occupation) and drawn as a level diagram: HOMO red, LUMO green, occupied levels filled, virtual ones outlined, tick labels in eV against the HOMO, the gap underneath. HOMO−6 … LUMO+6 are listed beside it with the orbital number, its energy and its occupation; two arrows move that window and a **MO #** box jumps straight to any orbital's number, because a 4680-orbital job cannot be scrolled. Choosing the **Orbitals** tab takes the view to the frame whose SCF printed these levels — the converged step of an optimisation, the last point of a scan, a point of an IRC path — the same move choosing a charge scheme makes; the hint names that frame, and says when the frame on screen is a different one.
- **Isosurfaces from a checkpoint** — `.fchk` files open directly. Up to **ten** orbitals can be selected and drawn at an isovalue (0.02 a.u. by default) on a Coarse / Normal / Fine grid (0.33 / 0.22 / 0.16 Å); each orbital gets its own colour pair for its two phases and the legend names what is on screen. A log states no coefficients, and the tab says where they are instead of offering a button that cannot work.
- **It takes a moment, and it says so** — Sampling the field and cutting the surface run in the extension host in slices, with a progress bar that names the phase ("Sampling the field", "Cutting the surface"), the orbital and the percentage; each orbital appears as soon as its mesh is cut, a new request replaces the one in flight and closing the tab stops it. Measured: a 147-atom / 1673-function checkpoint (108 MB) opens in 0.14 s and its HOMO draws in 0.11 / 0.25 / 0.61 s; a 432-atom / 4680-function one (847 MB) opens in 0.94 s and draws in 0.36 / 2.3 / 3.6 s (Coarse / Normal / Fine).
- **A surface belongs to one geometry** — An edit, a frame switch or an import retires the meshes rather than leaving a lobe over atoms that moved, exactly as the charge map refuses to paint across a mismatch; a run still being computed when the geometry changes is discarded — never attached to the new structure — and the tab says so instead of reporting a picture with no home. The cavity is the file's own and names its **solvation model** (SMD, PCM, CPCM, …): a checkpoint lists its spheres and they are drawn; a log names the model, the solvent, the sphere count and the area and volume it measured, and the tab says the radii are in the checkpoint.

#### Structure Diff

- **Any format** — Compare the current structure with any supported file; multi-frame logs and trajectories ask which frame to use.
- **Follows the structure** — The comparison is re-run whenever the structure on screen changes: a Rotate Group commit or an undo. The structure holds still while the comparison is up: frame stepping and playback are refused with the reason in the status line, and starting a comparison stops a playback that is running. The list, the orange highlights and the fit are updated against the same comparison side, and the left label names the frame in the picture (`Original: run.log — Step 12`), so the numbers always describe the step being looked at.
- **Skeleton check** — Structures match by connectivity (graph isomorphism using element, degree and neighbour signature), ignoring bond order, so different bond orders at the same connectivity still match. A pair that is *nearly* the same skeleton — the same atoms in the same order with at least 80% of their bonds in common, which is what one optimisation step of a trajectory is — is paired by order instead of being refused: a bond that forms or breaks in the step (a hydrogen bridging two centres, a contact crossing the perception cutoff) still lets every shared length, angle and torsion be compared, and the bonds that exist on one side only are listed as **Connectivity Changes** with their length on each side and counted in the total. A pair whose skeleton really differs (a different connectivity, a different atom list) still reports **Skeletons Differ**; a later frame that matches again brings the full results panel back instead of leaving the refusal on screen.
- **Side by side or overlaid** — Every Diff panel carries a **Display** row. **Side by side** keeps each half with its own rotation, pan, zoom and aspect ratio, exactly as before; **Overlay** fits the comparison side onto the structure on screen and draws both through one camera. Switching back restores each half's own view.
- **Overlay, RMSD and morph** — Overlay superposes the structures by a Kabsch/Horn least-squares fit over the atoms the skeleton match paired, and reports the fit RMSD, the largest and the mean displacement. **Colour atoms by displacement** paints both structures on a blue → cyan → yellow → red ramp (0 Å to the largest displacement), and the **Morph** slider moves the comparison structure between its own orientation (0%) and the fitted pose (100%). A crystal comparison and a skeleton mismatch keep **Overlay** disabled with the reason on the button.
- **Differences** — Matching skeletons highlight bond length, angle and dihedral differences in orange on both sides, with percentage changes and a complete difference list. Bond-order differences at the same skeleton are listed too (single / aromatic / double / triple) at any threshold, so a single↔double change is never reported as identical. A 0–20% threshold slider controls what is highlighted (0% really means 0%); the results panel can be closed and reopened with **Show Results**.
- **Statistics** — A collapsible **Internal Coordinate Statistics** block gives n, RMS, max |Δ|, mean and standard deviation per element-composition group and overall. It covers every compared coordinate, not only those above the threshold.
- **Auto-mirror selection** — Measuring a bond, angle or dihedral on one side selects the mapped atoms on the other and shows both values plus Δ.
- **Crystal Diff** — Crystals are compared as unit cells: cell parameters first, then the periodic base-cell graph, so a file compared with itself is identical at any supercell size. Distances are measured through periodic images, and every displayed copy of a differing site is marked. A crystal and a molecule are reported as not comparable, and Polyhedra is refused during Diff.

#### Crystal Structures

- **Unit cell** — CIF, VASP, Cube, VESTA, ABACUS STRU, ABINIT, Quantum ESPRESSO, LAMMPS, CP2K, GROMACS and Extended XYZ files open with a wireframe cell (grid lines when the view spans several cells) and a/b/c edge labels.
- **Supercell bounds** — Six inputs define the displayed region in fractional coordinates, with 2×2×2, 3×3×3 and 4×4×4 presets plus **Reset** (0–1) and **Align Origin**. The region is a cut-out of the crystal, not a deformation; atoms outside the range are simply not shown, and finite molecules are shown whole even across a boundary. The view keeps its centre and selection when bounds change, and a change that would exceed 30,000 atoms is refused with a message.
- **Atom identity and cell info** — Hovering shows Cartesian and fractional coordinates, the periodic image `cell (i,j,k)`, site label and occupancy. The info panel adds cell volume, Z and density plus a collapsible asymmetric-unit table; expanded images name their site and symmetry operation.
- **Local edits** — Bond-length, angle, dihedral and Rotate Group edits are written back into the unit cell as fractional displacements of the base site, appear in every periodic copy and survive crystal export. Each site is edited once. Bonds drawn as stubs across a cell face cannot be edited — grow the supercell instead. The Atom type of Add Atom/Group wraps new sites into the cell, and the Bond Length dialog reports the shortest periodic image.
- **Bonds and symmetry** — Bonds use a minimum-image search (27 images normally, more for narrow or skewed cells) and the same perception module as molecules, including aromatic orders, and are drawn as split stubs at cell faces. A CIF's own `_geom_bond` table is read with its symmetry codes and stated order, and unusable rows are reported. CIFs that state only a space-group name use a built-in table of all 230 groups (530 settings), the five 2002 e-glide spellings included; a file that states both a name and its own operations has the two compared — every setting the name leaves open is tried, so an origin choice the file did not spell out is not a contradiction — and a real disagreement is reported with each expansion's atom count, the file's operations staying in force, with a one-time switch to the name's only when the name pins the setting. Unreadable operations are reported as P1.
- **Neighbours** — Lists contacts around a clicked atom within an adjustable radius (3.5 Å default, up to 12 Å), skipping bonded atoms unless enabled. Rows name the periodic image, clicking selects both ends, and **Select listed** takes the whole shell. Escape or View clears the dashed guides.
- **Lattice planes** — Two h k l triples give d-spacing and the angle between normals; **Show Plane** draws the plane through the centre of the box. Hidden in Diff.
- **Powder XRD** — Calculates a pattern for Cu/Mo/Co/Fe/Cr/Ag Kα radiation and 2θ limits of 60/90/120/150°, with real systematic absences, enumerated multiplicities, Debye–Waller damping and the Kα1/Kα2 doublet. Peak positions use the source's **Kα1** wavelength and the curve adds the Kα2 line at its 2:1 intensity; the panel and the export state both, so the pattern and its label agree. The panel plots the curve, lists the strongest lines and notes elements outside the form-factor table; it runs in the background with progress and Cancel, and exports as `.xy`. Not available in Diff.
- **Cavities** — Probes the unit cell with an adjustable probe radius on a 0.25 Å grid, reporting open channels versus closed cavities, per-cell volume, centre and largest fitting sphere. Click a row to draw the void as a translucent surface; very large voids report their volume without drawing. Read-only and not available in Diff.
- **Edit Cell** — Change a, b, c, α, β, γ while sites keep their fractional coordinates; invalid values or a cell above the atom ceiling are refused with the reason shown. Every export uses the edited cell.
- **Disorder groups** — Choose **All** or a disorder group; the selected group can be counted at full occupancy in the formula, density and exports. Switching back to All is lossless.
- **Occupancy and cleanup** — Partially occupied atoms are drawn partially coloured. **Remove Disorder** deletes sites below 0.5 occupancy, sets those above 0.5 to 1 and keeps 0.5.
- **Crystal save** — CIF, VASP POSCAR, Cube, VESTA, ABACUS STRU, ABINIT, Quantum ESPRESSO input, LAMMPS data, CP2K input, GROMACS and Extended XYZ all write the unit cell rather than the supercell. CIF/VESTA declare P1 with wrapped fractional coordinates; POSCAR writes the cell; Cube writes a real cubic grid with a chosen number of points; STRU uses `Direct` sites under `LATTICE_CONSTANT`, ABINIT writes `acell`/`rprim`/`xred`, QE uses `ibrav = 0` with `CELL_PARAMETERS angstrom`, and LAMMPS is re-expressed in its restricted triclinic form. CP2K, GROMACS and Extended XYZ save the displayed atoms when no cell is loaded. A ghost is written as `X` (or `znucl 0`, a zero-mass LAMMPS type, or a CP2K `KIND` without a potential). Use the cluster XYZ/GJF formats to export the displayed region as a molecule.

#### VMD TCL Scripts

Opening a `.tcl` file reproduces the script's display recipe instead of applying the viewer's defaults.

- **Representations** — Every `mol new` becomes a selectable molecule, and the reference renderer's default representation 0 is modelled explicitly: while it exists, `mol modstyle`, `mol modcolor`, `mol modselect`, `mol modmaterial` and `mol scaleminmax` reach it, `mol delrep 0 top` removes it, and it is drawn beside the added representations exactly when the script leaves it in place. `mol representation` (and its `mol rep` alias), `mol color`, `mol selection`, `mol material` and `mol default` state the settings `mol addrep` copies into the next representation — the reference renderer's own definition of those commands, so they never rewrite a representation that already exists. VDW draws real van der Waals spheres — the element's tabulated radius times the script's sphere scale, an absolute Å size — while CPK draws the viewer's ordinary ball-and-stick ball at the script's scale, so a `CPK 1.0` carbon is the same ball Ball & Stick draws and a CPK script opens at the structure's normal size; CPK's bond radius stays rebased from the renderer's 0.3 reference. Licorice, Lines, Tube/NewTube, DynamicBonds and Points are reproduced on the viewer's ball-and-stick geometry, with sphere scale and bond radius keeping the script's proportions, a Tube radius as the absolute Å cylinder radius, and Points as small spheres without bonds; Surf becomes a real solvent-accessible surface. Whenever the molecule on screen draws a CPK ball, the Sphere & Surface Scale card offers a **CPK sphere scale** slider that multiplies it live in Ball & Stick and Polyhedra (×0.10–×3.00, ×1.00 being the normal size the script opens at). The row exists only while a CPK ball is actually drawn: a molecule with no CPK representation never gets it, a CPK rep whose sphere scale is zero draws no ball to size, and a display style that replaces the ball (Space-filling, Stick) withdraws the row with it, the factor kept and returning with the ball styles. Whenever the molecule draws a Surf patch, the same card holds a **Surf probe scale** slider that multiplies every patch's stated probe the same way (×1.00 being the script's own surface), resizing the patch live while the slider is dragged, and a **Grid quality** picker chooses the grid each patch is extracted on (a **Coarse** patch opens at once; **Normal** and **Fine** redraw it behind a percentage progress chip). All of these are view state and never reach a saved file. `mol addrep`, `mol modstyle`, `mol modcolor`, `mol modselect`, `mol modmaterial`, `mol scaleminmax` (including `auto`), `mol delrep`, `mol showrep` (a rep turned off keeps its number and is not drawn), `mol rename` and `mol delete` (the remaining molecules keep their reference-renderer IDs) are honoured, each addressing the molecule its own argument names (`mol top` decides which molecule `top` names). `mol material` is kept with the representation and shown in the panel; a material that means see-through in the reference renderer (`Transparent`, `Glass`, `EdgyGlass`) is reported, because every material is drawn opaque here. Switching molecules brings that molecule's own atoms, bonds, charge, multiplicity and Gaussian route, and clears the selection made in the previous one.
- **Reading the script** — Commands are split the way Tcl splits them: a newline or a `;` ends one, a backslash-newline continues it, `{…}` and `"…"` protect their contents, `#` comments (including `;#`) are skipped, and a braced word may span lines. Simple scalar variables are followed too (`set file run.pdb` + `mol new $file`, `${file}`, and `$var` inside a quoted path), while a braced word stays literal as in Tcl. Command substitution (`[atomselect …]`) and Tcl control flow are not interpreted: a braced `if`/`for`/`proc` block is not executed, and one that carries display commands is reported instead of silently drawing nothing. An unresolved `$name` in a file name is reported rather than looked up as a literal path.
- **`mol new` options** — `mol new <file> [type t] [first n] [last n] [step n] [filebonds 0|1] [autobonds 0|1] [waitfor all]` reads its whole option set, the same grammar `mol addfile` uses. `type` names the format to read the file as (`gromacs` → `.gro`, `lammpstrj` → a LAMMPS dump, `poscar` → VASP, …), winning over the extension exactly as the reference renderer's own precedence does; an unknown type falls back to extension-and-content detection and is reported. `first`/`last`/`step` select the frames of a multi-frame structure file (a single-frame file ignores the range, and a range that excludes its only frame is reported). `filebonds 0` drops the file's own bond records and perceives from geometry instead, `autobonds 0` keeps exactly the bonds the file states and perceives nothing, and both off is unbonded — absent means the default, use the file's bonds then perceive the rest.
- **Trajectories** — `mol addfile` files are read against the molecule's own atoms and drive the frame stepper: DCD/XTC/TRR, a multi-frame XYZ/trj, a LAMMPS dump, a Gaussian/ORCA output or any file whose reader states several geometries, with `first`/`last`/`step` honoured. A frame whose atom count differs from the structure's is reported and skipped. Every frame is built from the molecule's own atom records, so the script's colours, sphere sizes, bond radii and surface patches stay while the coordinates change; switching molecules swaps the frame list (a molecule without one hides the stepper), and a multi-frame structure named by `mol new` contributes its frames too, through its own `first`/`last`/`step`. The structure panel names the trajectory and its source.
- **What is not implemented is named** — A representation style outside the list above (NewCartoon, Cartoon, Ribbons, Trace, HBonds, Dotted, Orbital, …) is drawn with ball-and-stick and reported, as is a colour mode outside ColorID/Name/Element/Beta/Occupancy/Index/Position/Mass (ResID, ResName, Chain, SegName, Structure, Molecule, User, Volume, …), which keeps element colours. Nothing a script states is dropped in silence: every display verb this viewer does not interpret — `display`, `graphics`, `label`, `axes`, `pbc`, `source`, `measure`, `animate` and their like — is reported once, as is every `mol` operation it cannot draw (`mol on`/`off`, `drawframes`, `smoothrep`, `showperiodic`, `clipplane`, `addvol`, `reanalyze`, `bondsrecalc`, `fixatomorder`, `modforce`/`modvel`/`modmass`, …) and every `color` subcommand outside the three that are applied. Each report is a structured record carrying what it is about (a style, a colour, a material, a selection, a command or a file) and, where it concerns one, the representation and molecule it names — the structure panel's warning line lists them all in its tooltip, and the status bar carries the first.
- **Representations card** — The **Reps** button opens a read-only card listing every representation the molecule on screen states: its number, style and numeric arguments (`CPK 0.7 0.3 12 12`), a colour swatch and the colour mode (`ColorID 3`), the selection expression (truncated in the cell, whole in the row tooltip) and its atom count. Each row's checkbox hides or shows exactly that representation — the page's equivalent of `mol showrep`, with a rep hidden and shown again coming back at exactly the size and colour the script gave it; hovering a row highlights the atoms it draws, clicking a row selects them for the measurement tools, and **Solo** isolates one representation. A CPK row carries no checkbox — it says *always* where the other rows have their switch: a CPK representation is drawn whenever the script states it, so **Hide all** and a **Solo** on another representation leave it drawn, and only the script's own `mol showrep … off` can keep it out of the picture. The card follows a molecule switch, and a rep the script itself turned off stays off through **Show all**. It starts folded when a file opens — the structure is what one comes to see — and the **Reps** icon in the rail opens it, a second click folding it away.
- **Scalar colour legend** — Whenever the molecule on screen is painted by a scalar channel (`Beta`, `Occupancy`, `Index`, `Position`, `Mass`), the molecule info box draws the ramp the spheres are painted with: a 32-stop strip built from the same gradient function the atoms use, with the two ends and the midpoint printed under it, and a badge saying whether the range came from the script (`mol scaleminmax … 0.0 100.0`, shown in green) or from the selection's own data (neutral). The `color scale method` is named beside it, and a script that asked for `RYB` or `HSV` — drawn here with the RGB ramp — is marked in the warning colour with both methods spelled out (`RGB (script: RYB)`). No legend appears when nothing on screen is coloured by a scalar.
- **Molecule switching keeps the view** — Switching between the molecules a script creates keeps the orientation, pan and zoom, so successive rounds of one system can be compared directly instead of being re-framed each time. Only a structure whose framing distance differs by more than 25% is re-framed — and even then the orientation is kept and only the distance and pan are reset — with the status line saying which happened and pointing at **Reset View**. What was edited on a molecule stays on it too: switching away stores the live atoms and bonds — an added or deleted atom, an edited bond table, a changed charge or multiplicity, and the geometry an MM run reached — and the undo history that returns with the molecule describes exactly that structure.
- **Selections** — The selection expression is parsed as the boolean grammar the reference renderer uses: `or` binds loosest, then `and`, then `not`, then parentheses, then a clause. Supported clauses are `all`/`none`, `index` (with `to`, `a-b` and comma lists), `element`, `name`, `resname`, `resid`/`residue` (with ranges), `chain`, `segname`, the geometric `x|y|z` comparisons (`>`, `>=`, `<`, `<=`, `=`, `==`, `!=`), `within <r> of <expr>`, and `same residue|chain|segment as <expr>`. `type` and `serial` are read as the atom name and the atom index, and the substitution is named in the panel. A keyword this viewer cannot resolve — `protein`, `backbone`, `sidechain`, `alpha`, `helix`, `sheet`, `turn`, `coil`, `nucleic`, `water`, `ion`, `molecule`, `fragment`, `mass`, `charge`, `radius`, `beta`, `occupancy`, `user`, `pdb` — or a syntax the grammar refuses widens the representation to the whole molecule and says so; a keyword whose field the file does not state (for example `name CA` on an XYZ) selects nothing rather than everything.
- **Materials** — `mol material Opaque`/`Transparent`/`Glass` are drawn at 1 / 0.45 / 0.30 opacity, on the atoms and on the bonds, and the panel names the opacity each one became. A script that stacks a small solid representation under a larger see-through one is drawn as that pair — the solid ball inside its translucent shell — whatever order the two representations were written in. The other named materials differ only in shading and stay opaque, and a structure that states no material at all — every plain coordinate file, and any script that writes no `mol material` — is drawn fully opaque, so its sticks and balls are always visible.
- **Projection and depth cue** — The View card offers **Projection** (Perspective or Orthographic) and a **Depth cue** checkbox that fades distant geometry toward the background. A script's `display projection` and `display depthcueing` (with `start`/`end` fractions) set the starting value; the controls then change it and the script is never re-read. Switching projection keeps the structure's size and orientation on screen, and the depth cue's density follows the view distance so the fade stays the same fraction of the picture while zooming.
- **Sizing** — The relative styles (`ball-and-stick`, `Licorice`, …) are ratios of the viewer's own ball-and-stick geometry, while `VDW` is physical — the element's van der Waals radius times the script's scale, so `VDW 1.0` carbon is 1.70 Å — and `CPK` draws the viewer's normal ball at the script's scale (a `CPK 1.0` carbon is the same 0.38 Å ball Ball & Stick draws, and the Sphere & Surface Scale card's CPK slider multiplies it live in Ball & Stick and Polyhedra, offered only while that ball is actually drawn). Probe radii are absolute Å values too, and the Surf slider rescales each patch's probe live as it is dragged, while the grid quality picker sets what resolution a patch is extracted at. Atoms not covered by any representation are hidden unless Display is Space-filling or Stick.
- **Colours** — `Beta` maps per-atom scalars onto the reference red → green → blue ramp using the script's `mol scaleminmax` range or the data's own range; `Index` colours by atom number, `Position <axis>` by the x/y/z coordinate and `Mass` by atomic weight on the same ramp. `ColorID` uses the 33-colour reference palette including `color change rgb` overrides; `Name`/`Element` uses the reference element colours.
- **Surf surfaces** — `Surf` representations become real solvent-accessible isosurfaces of the selected atoms, drawn translucent and moving with the structure; each patch can be hidden or shown from the surface list. While a patch is on screen the Sphere & Surface Scale card offers a **Surf probe scale** slider (×0.10–×3.00, ×1.00 being the probe the script states), and the patch resizes while the slider is dragged, at most once per displayed frame. A **Grid quality** picker beside it chooses how finely a patch is extracted: the default **Coarse** grid keeps a patch at a fraction of the triangle count so it appears at once, **Normal** sits between, and **Fine** is the 0.45 Å grid of former releases — a change redraws at the new level while the old picture stays on screen, and Fine reproduces the former surface exactly. Every draw runs in the background in 10 ms slices with a `Surf surface · NN%` progress bar under the grid picker while it lasts (the first slice runs inline, so a patch small enough still appears in the frame it was requested), so the page stays live even while a large Fine patch is rebuilt. Extraction writes each atom's contribution only into the band of grid samples its own radius can reach and keeps the probe-independent part of the field (which atom wins each sample and its squared distance), so a drag tick only re-evaluates and marches that field — visiting just the shell the probe change can move — and even a large selection's patch follows the slider instead of waiting for a release.
- **Surface list** — Whenever the molecule on screen draws Surf patches, a panel lists them all — **Eggs** when every patch is an egg of the structure's egg metadata, **Surfaces** otherwise — and each row's checkbox hides or shows that patch. An egg row is named after its egg, with the units it wraps (ranges compressed) beside it and the level in its tooltip; any other row carries the representation that draws it (`Surf 3`) and its atom count. Every row also states the probe its own patch was drawn at, and the rows are grouped under the egg's level (a group head folds its own rows without changing what is drawn). The rows are a selector as well as a checklist: hovering one lights the atoms its patch covers, clicking one selects them, and a double-click or a right-click isolates that patch — with an **Unsolo** button to bring the rest back. If several `eggFile*` candidates exist, they are scored against the script's patches and the best match is chosen automatically (a tie keeps the first name in sorted order) — no dialog is shown. The list starts folded when a file opens, and the rail's surface-patch icon opens it.
- **`source` chains** — A TCL script's `source colors.tcl` is followed: the included file is read and spliced in before the script is parsed, resolved relative to the main script and then to the file that names it, with a depth cap of 8, cycle detection and a warning for a file that cannot be found or read. A path holding a Tcl variable or command substitution is reported as unevaluated rather than searched for literally.
- **Bare PDB visualizations** — A header-less coordinate export that writes the atom serial into the residue-number field (one chain) and whose column 61–66 is non-constant opens already coloured by that scalar, with the range on the status bar. A PDB with real residue numbering — including a converter's output carrying genuine B-factors — keeps its element colours. **Color by Beta** toggles the colouring; constant columns are ignored.
- **Background** — The script's white background is deliberately not applied; the viewer keeps its theme background. Otherwise `color Display Background` accepts the whole 33-name reference palette as well as a palette id, `#rrggbb` and three RGB numbers — `gray` is the reference grey (`#595959`), not the CSS grey the old seven-name table invented — and a `color change rgb` written later still repaints it. `color scale method RGB` and `BGR` are applied to the `Beta` ramp; `RYB` and `HSV` are named in the panel as not implemented instead of being drawn as if they were.
- **Command box** — `Ctrl+Alt+V`, or the terminal icon on the view's right edge, opens a small command line that takes the reference renderer's own syntax, so a reader can ask for something the script does not say without editing the file: `mol representation CPK 1.0 0.3`, `mol color ColorID 4`, `mol selection protein`, `mol material Glass`, `mol addrep`, `mol modstyle 0 top VDW`, `mol showrep 1 top off`, `mol delrep 0 top`, `display projection orthographic`, `display depthcueing on`, `display style CPK`, `color Display Background white`, `axes location off`, `scale by 1.5`, `rotate y by 45`, `translate by 0.5 0`, `reset view`, `frame 12`, `mol 2`, `mol delete 2`, `select element C and z > 0`, `color Beta`, `color Occupancy` and `help`. The four controls a reader opens — this box, the representation list, the surface list, and the sphere & surface scale card — are small icons in a rail on the view's right edge rather than toolbar buttons, so they do not compete with the editing modes for the toolbar row; each icon opens its own dialog and a second click folds it away again, and the representation list, the surface list and the sphere & surface scale card start folded when a file opens, so the structure is what one sees first. The command box is offered only for a `.tcl` visualization script, whose representations its `mol …` commands address; a coordinate file has none, so it shows neither the icon nor the shortcut. The box is a terminal: the transcript grows above a single `>` prompt, the prompt stays at the bottom where the cursor is, and the box is large enough to type a full selection expression and read a `help` listing without scrolling a line at a time. Each line answers with a sentence in that transcript and is applied at once. `Tab` completes, the arrow keys walk the completions and the 100-line history, `Esc` backs out of the list and then out of the box, and a log row can be clicked to put its command back in the field. The commands are the reference renderer's, so a line typed here means exactly what the same line in a `.tcl` script means: a representation command is resolved by the same resolver the script reader uses, and `select` is resolved against the atoms actually on screen, with the same selection grammar, so an edited structure selects what is really there. `help` is generated from the table the extension host refuses against, so the box can never offer a command the viewer does not accept. A command the host does not know, a value out of range, a rep number the molecule does not have and a rep command on a structure file are each answered with the reason instead of being ignored or half-applied. `mol delete <n>` (or `mol delete top`) removes a molecule from the scene, and the numbers every later command uses are the ones the selector now shows; the last molecule and `mol delete all` are refused, because the box cannot load a structure back and an empty scene has nothing to draw. A deletion is a view state like the rest of the box: Save As still writes the structure on screen, and reopening the script shows every molecule it creates.

A script also works as the comparison side of **Structure Diff**, using the script's colours.

#### Supported File Formats

| Format | Extensions | What is read |
|--------|------------|--------------|
| Gaussian input | `.gjf` `.gjf03` `.gjf09` `.gjf16` `.com` | Link 0, route, title, charge/multiplicity, coordinates, connect section, fixed-atom notation; a multi-line route section is preserved on save, a missing charge/multiplicity line is reported instead of consuming the first atom, a multi-fragment charge line is summed for the whole system (a `0,1` spelling is accepted), a Z-matrix input is recognized and reported instead of drawing its reference numbers as coordinates, a multi-job `--Link1--` file reports that only the first structure is shown, and an aromatic bond is written as the real order `1.5` in the connect section |
| XYZ | `.xyz` | Standard XYZ; multi-frame trajectories (including ORCA `_trj.xyz`) with frame navigation and convergence when every frame has an energy; a truncated final frame is dropped, and a block shorter than its declared count is reported |
| MOL2 | `.mol2` | ATOM and BOND sections, aromatic `ar` bonds; the type column is a SYBYL type, so only a real element symbol becomes one (`C.3` → `C`, `Du` → a dummy point) and a pseudo-atom such as `LP`, `Any`, `Het` or `Hal` is reported instead of being drawn as an element |
| MDL Mol | `.mol` | V2000 and V3000 CTfiles: three header lines (a file written with only a title is accepted too), fixed-column or spaced atoms/bonds, aromatic bond type, `*`/`LP`/query atoms as dummy points |
| Gaussian log | `.log` | Optimisation trajectories, SCF energies, convergence, relaxed-scan and IRC points, harmonic frequencies, per-atom charges from the population analysis, the orbital eigenvalues of the last SCF, the solvation cavity the model describes, and a job summary; the header the job echoed (`%nproc`/`%nprocshared`, `%mem`, checkpoint name, route card) is inherited by a Save As to GJF; xtb trajectories are detected automatically; a line an `external=` program repeats beyond any count a job states is jumped to the end of the run, so a flood of progress lines neither stalls the open nor loses what follows it |
| Gaussian formatted checkpoint | `.fchk` `.fch` | Atoms, every per-atom population whose name ends in *charges*, orbital energies and occupations (a closed shell holds two electrons per level; an unrestricted or ROHF file keeps its beta channel, so a broken-symmetry UHF/UKS singlet is not read as a closed shell), the contraction basis, the PCM cavity spheres, the energies and the RMS force. The file is streamed, so an 850 MB checkpoint opens without ever becoming a string: the MO coefficient block is skipped by line count and one orbital is read back as a contiguous run when it is drawn. The same streaming reader serves direct open, Import, Structure Diff and VMD scenes, and a charge table with unreadable slots is shown as partial (`n/total`) instead of being dropped |
| ORCA input | `.inp` | `* xyz … *` and `* xyzfile` (opens the external XYZ it names), `%coords` blocks including their own `Charge`/`Mult`, Bohr/Å units |
| ORCA output | `.out` | Cartesian coordinates in Å or a.u., cycles and final geometry, charge/multiplicity, convergence tolerances, frequencies/IR, route line; a compound run keeps every job's frames and charge while its convergence series, route card and normal modes come from the job they belong to; format detected by content |
| Turbomole | `.coord` | `$coord` (Bohr → Å; `$coord angs` kept in Å), `$chrg`, `$spin`/`$mult` |
| PDB | `.pdb` `.ent` | ATOM/HETATM, element (element column, or atom-name column alignment so a protein `CA` stays carbon), occupancy, B-factor scalar, alternate conformations reduced to the highest-occupancy conformer of each site, an NMR or multi-model deposition shown as model 1, CONECT with a bond order stated by a repeated serial, `SSBOND` disulfides merged over the perceived bonds, a serial that restarts after a chain break kept as the separate atoms it names, and the `CRYST1` unit cell read from its fixed columns (or from the tokens when a collapsed line shifts them, where a trailing Z is told apart from a symbol's own numbers; a zero cell and the 1 Å placeholder are refused) — the cell makes the file a crystal, so periodic bonds, supercells and the cell editor work, while the space group it states is reported without being applied to the coordinates, and the atom name, residue name and number, chain, segment and B-factor scalar each record states travel with the cell's sites, so a crystal PDB selects by residue or chain and colours by its scalar exactly like the same file without `CRYST1` |
| MOPAC | `.mop` `.mopac` `.dat` `.out` `.log` | Input: Cartesian geometry in Å (the per-coordinate 0/1 optimisation flags are read as flags, not as a unit, and a bare `C x y z` row is accepted), internal coordinates reported rather than misread, CHARGE and MS. Output: the final `CARTESIAN COORDINATES` table, including serial-numbered rows; detected by content |
| xtb | `.log` `.out` `.xyz` `.trj` | Optimisation trajectory (`xtbopt.log`/`xtb.trj`) with frame navigation and gradient norms; a run log's `final structure:` block is read as the final geometry |
| VMD TCL | `.tcl` | Display recipe with molecules, representations (with a per-rep show/hide list), colours (with a scalar colour-scale legend), selections, surfaces (with a per-patch show/hide list), trajectories and egg metadata; `mol new`'s `type`/`first`/`last`/`step`/`filebonds`/`autobonds` all take effect |
| CIF | `.cif` | Cell, space group and symmetry operations, fractional/Cartesian sites, occupancy (`?` stays unknown, a zero-occupancy site is left out), asymmetric unit, `_geom_bond`, and the element from the type column or — in a file that has none — from the label column's own naming (`CU1` is copper, a protein `CA` is carbon); CIF 1.1, 1.2 and 2 tags |
| VASP POSCAR | `.vasp` `POSCAR` `CONTCAR` | Scale (negative = target volume), lattice, element counts (a counts line that does not match the species count is reconciled instead of being read as a coordinate), selective dynamics, occupancy including a vacancy's 0, Direct/Cartesian; a file holding several structures is shown as its first and says so |
| Gaussian Cube | `.cube` | Voxel vectors and atoms, the header's `NATOMS` sign deciding Bohr versus Å, a grid that must state three positive voxel counts and span a volume before it becomes a cell (otherwise the atom bounding box does), the header origin honoured (a sub-grid's atoms are placed in the cell that is drawn); a truncated atom table is reported instead of being read as grid data |
| VESTA | `.vesta` | CELLP, STRUC, GROUP and SYMOP; symmetry expansion and occupancy, with the same logic as CIF, the recorded provenance of the operations, a `GROUP` name checked against the built-in table before it is reported, and a merge between two different sites reported as such |
| ABACUS | `.stru` `STRU` `STRU_MD_*` `.md_dump` `INPUT` | ATOMIC_SPECIES/MASS, LATTICE_CONSTANT (Bohr default), Direct/Cartesian positions (the mode belongs to its own `ATOMIC_POSITIONS` section), constraint flags; `INPUT` opens the `stru_file` it names (default `STRU`); the SCF log's last *complete* coordinate table, and an `MD_dump` whose every `MDSTEP` is a frame |
| ABINIT | `.abi` `.abo` | `acell`/`rprim` (Bohr default or `angstrom`), `znucl`/`typat` with `N*value` repeats and a type `znucl` does not list shown as `X`, `xred`/`xcart`/`xangst` with each dataset inheriting the one before it, `xyzfile` (external XYZ) and `include` files; the converged output geometry, whose final Cartesian table survives a blank or rule line after its header |
| CP2K | `.inp` `.out` | `&CELL` in every spelling it has — `ABC` + `ALPHA_BETA_GAMMA`, `A`/`B`/`C` vectors, one length per edge and the single-value cubic form — with `UNIT` scaling it and `MULTIPLE_UNIT_CELL` repeating it (a `SCALED &COORD` stays a fraction of the cell that was written); `&COORD` Cartesian/scaled, `&KIND`, `COORD_FILE_NAME` (XYZ/PDB/CP2K, last one wins), `@INCLUDE`/`@SET`/`@IF`/`@IFDEF`; output geometries, a frame per coordinate table when the run prints more than one, and a partially periodic `PERIODIC` setting (XY, XZ, YZ or a bit mask 3/5/6) shown as a molecule with the dropped directions named, because the viewer draws a full 3D cell |
| Quantum ESPRESSO | `.in` `.pwi` `.pwo` | `ibrav` + `celldm` or `CELL_PARAMETERS`, `ATOMIC_POSITIONS` crystal/alat/bohr/angstrom, and a card's `(alat= …)` attribute read the way QE reads it — as the unit, not the value: the system's `celldm`/`alat` scales the card, and the number is used only when the file states no lattice parameter at all; the monoclinic cells take their angle from the `celldm` `latgen.f90` reads, a missing angle or lattice parameter is reported, and final output cell and geometry — plus a frame per `ATOMIC_POSITIONS` block, each in the cell printed above it |
| LAMMPS | `.lmp` `.lammps` `.data` `.lammpstrj` `.dump` `data` | Data box and tilt, `Masses`/`mass`/`dump_modify element` type names (a `units lj` reduced mass names no element; `dump_modify element` wins), atomic/charge/full/molecular/sphere/ellipsoid/body/dipole styles — named by the `Atoms # …` header, the input script, or the file's own type column when neither states one — and the `Bonds` section (the file's connectivity and, when the header says `# order`, its bond orders; the minimum-image shift is recovered from the cell); a multi-frame dump opens with frame navigation and a per-frame triclinic box (restricted or general `abc origin`), a single frame stays a periodic crystal, a dump without a `type` column reads as the dummy element instead of type 1, and the atom count frames must share is the one most blocks state; an input script (`read_data`, `include`, `variable`) opens the structure it names, and the bare `data` file opens by itself |
| GROMACS trajectory | `.xtc` `.trr` | Binary XTC/TRR recognised by magic: XTC integer-compressed coordinates, TRR coordinate blocks, nm → Å, per-frame box; topology, elements and bonds from the same-name `.gro`/`.pdb` (or a unique atom-count match) |
| DCD trajectory | `.dcd` | CHARMM/NAMD/LAMMPS DCD with 4- or 8-byte Fortran records, either byte order, fixed atoms and unit-cell records; the frame layout is read from the records themselves, so a version-0 (LAMMPS) file that writes a unit cell per frame still reads its coordinates; per-frame coordinates and box, with `.gro`/`.pdb`/`.xyz`/`.data` topology. A binary `.trj` that is not XTC/TRR/DCD is reported as an unsupported binary trajectory instead of being decoded as text |
| GROMACS | `.gro` | nm → Å, nine-value triclinic box in GROMACS order; the position is the three numbers after the serial, so `-ndec 6`, a value that overflows its field and the three velocity columns `mdrun` appends all read correctly; atom names resolved by residue/atom-name rules (protein `CA`/`HG` stay C/H, ion residues keep their metal, three-letter CHARMM ions `SOD`/`CLA`/`CAL`/`POT` included); a zero box is a molecule |
| Extended XYZ / GPUMD | `.xyz` `.extxyz` | `Lattice=`, `Properties=` and `pbc=` on the comment line, property layout resolved by name, a byte-order mark and leading blank lines tolerated, `Lattice` read only when all nine components are numbers; several frames open as the frame navigation a dump has (each frame with its own cell), and an atom row that does not read is counted and reported rather than dropped; a partially periodic `pbc` (e.g. `T F F`) is reported and shown as the molecule it is rather than as a full 3D cell |
| DeepMD / DP-GEN | `coord.raw` `coord.npy` | `type.raw`/`type_map.raw` types, `box.raw`/`box.npy` cell, empty `nopbc`; a single-frame `(natoms, 3)` `coord.npy` reads as one frame even without `type.raw` (the box's row count separates it from `(frames, 3)`); first frame shown, and type indices a map does not list are reported |
| PySCF | `.out` `.log` | `[INPUT]` and `New geometry` blocks, periodic cell vectors in Bohr, final geometry |
| Molden | `.molden` | `[Atoms]` table with its AU/Å unit header |
| VASP XDATCAR / OUTCAR / vasprun.xml | `.xdatcar` `.outcar` `vasprun.xml` | MD configurations (first shown), final geometry, cell and energies |

Output files are dispatched by content, not by the suffix alone: Quantum ESPRESSO, CP2K, ABINIT, PySCF, ABACUS, MOPAC and xtb outputs saved as `.out`/`.log`, VASP `OUTCAR`/`vasprun.xml`/`XDATCAR`, LAMMPS dumps and ABACUS `MD_dump` all open directly even when renamed. The same holds for an output renamed to an input suffix (`.in`, `.inp`): a CP2K output is not read as its own echoed input, and a LAMMPS data file named `.dat` is not read as a MOPAC input. Binary trajectories are recognised the same way — XTC/TRR magic and DCD's `CORD` record — so `.xtc`, `.trr` and `.dcd` open under any name and join the selector, both context menus and the open dialog; xTB's text `xtb.trj` is registered the same way. A recognised output that carries no coordinates (a GROMACS or LAMMPS log, DP-GEN `model_devi.out`, a GPUMD `run.in`) states that on the canvas and names the file that holds the geometry, rather than leaving an unexplained empty view.

### Installation

#### From VSIX (Recommended)

1. Download the latest `.vsix` from [Releases](https://github.com/Atreides-Jimmy/Molecular-Viewer-on-VScode/releases).
2. In VS Code or Trae, press `Ctrl+Shift+P`.
3. Run `Extensions: Install from VSIX...` and select the downloaded file.
4. For Remote-SSH, install the extension **on the remote server** when prompted.

#### From Source

```bash
git clone https://github.com/Atreides-Jimmy/Molecular-Viewer-on-VScode.git
cd Molecular-Viewer-on-VScode
npm install
npm run compile
npx vsce package --no-dependencies
# Then install the generated .vsix file
```

### Usage

#### Opening Files

1. Right-click a supported file in the Explorer and choose **Molecular Viewer: Open 3D Viewer**.
2. Or open the Command Palette (`Ctrl+Shift+P`) and run `Molecular Viewer: Open 3D Viewer`.
3. Or double-click a supported file and choose **Molecular 3D Viewer** as the editor.

A large file shows a progress notification with a percentage bar in whole points — reading reports its bytes, parsing reports its lines, and the number is also in the message; press **Cancel** in it or close the tab to stop. An optimisation log is watched from 256 KiB and other structures from 4 MiB.

#### Importing a Structure

1. Click **Import Structure** in the toolbar (View mode; not available for crystals or in Diff).
2. Enter the number of copies (1–50) and choose **From File** or **From SMILES**. SMILES input is validated as you type with the parser's error message and the same atom-count limit the generator applies; press Enter to build the 3D structure.
3. Copies are reduced so the whole import stays within 20,000 added atoms, with a warning. A single structure already above that limit is imported whole — trimming it would discard atoms — and the warning says so; further copies are reduced to one.
4. Copies are placed beside the existing structure without overlap and spaced along +X. The whole import is one Undo step, and Save As exports everything together. A ghost atom stays a ghost in every copy, and the imported part keeps the connectivity perceived for its own file — including its own charge — instead of being re-perceived with the current structure's charge.

SMILES support covers the organic subset plus branches, `%nn` ring closures, aromaticity, explicit bonds, disconnected fragments, isotopes, charges and tetrahedral configuration (`@`/`@@` in OpenSMILES's own handedness — looking from the first ligand toward the centre, the three remaining neighbours counterclockwise are `@` — and the `@TH1`/`@AL1` classes; the trigonal-bipyramidal and octahedral classes are accepted with the parity their number implies). A written bond symbol is taken as stated: `-` between two aromatic atoms stays a single bond, and an inter-ring bond of two aromatic atoms is a single bond whether the `-` is written or implied (biphenyl), because an aromatic bond has to lie on a ring; `$` is the quadruple bond of OpenSMILES rather than a single bond. Aromatic rings are planar but a bond that joins two rings is not pinned coplanar, seven- and eight-membered rings close at the angle their ring needs rather than at the hybridisation angle, a cage carbon's single hydrogen (cubane, adamantane, twistane) points away from its three heavy neighbours at a normal C–H length, an isotope is named in the formula (`[13C]H4`, `C[2H]4`) and weighed as that nuclide, unspecified double bonds default to trans, and the conformation comes from local rules rather than a conformer search; organometallic geometry is not special-cased.

#### Set as Default Viewer

Add to your `settings.json`:

```json
{
  "workbench.editorAssociations": {
    "*.gjf": "molecularViewer.editor",
    "*.gjf03": "molecularViewer.editor",
    "*.gjf09": "molecularViewer.editor",
    "*.gjf16": "molecularViewer.editor",
    "*.com": "molecularViewer.editor",
    "*.xyz": "molecularViewer.editor",
    "*.mol": "molecularViewer.editor",
    "*.mol2": "molecularViewer.editor",
    "*.log": "molecularViewer.editor",
    "*.out": "molecularViewer.editor",
    "*.coord": "molecularViewer.editor",
    "*.inp": "molecularViewer.editor",
    "*.pdb": "molecularViewer.editor",
    "*.ent": "molecularViewer.editor",
    "*.mop": "molecularViewer.editor",
    "*.mopac": "molecularViewer.editor",
    "*.dat": "molecularViewer.editor",
    "*.tcl": "molecularViewer.editor",
    "*.cif": "molecularViewer.editor",
    "*.vasp": "molecularViewer.editor",
    "*.{POSCAR,CONTCAR,poscar,contcar}": "molecularViewer.editor",
    "*.cube": "molecularViewer.editor",
    "*.vesta": "molecularViewer.editor"
  }
}
```

The list mirrors the extensions the viewer registers; drop any line you do not want to divert from your normal editor.

#### Controls

| Action | Effect |
|--------|--------|
| Left-drag | Rotate around the molecule centre (or the pivot Center picked) |
| Scroll | Zoom in / out |
| Middle/right-drag | Pan (cursor-locked; in Diff mode the grabbed half, or the single fitted view in overlay) |
| Hover atom | Show element and coordinates |
| `C` (View mode) | Toggle Center picking; click an atom to make it the point the view rotates about |
| Arrow keys | Rotate (←/→ around Y, ↑/↓ around X); with Auto Rotate on, a held key spins the view up |
| `Esc` | One step back: cancel a dialog or box select, stop Center picking, leave the current tool for View, or clear the selection |
| `Ctrl+Z` / `Cmd+Z` | Undo (ignored while a dialog or text field has focus) |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` | Redo (ignored while a dialog or text field has focus) |
| `Ctrl+Alt+V` / `Cmd+Alt+V` | Open the VMD command box on a `.tcl` script (the terminal icon on the view's right edge does the same) |
| `Ctrl+S` / `Cmd+S` | Save — re-writes the file this session last wrote, or opens Save As until there is one; a second press saves the dialog's format |
| `Ctrl+A` / `Cmd+A` | Select every atom (both halves in Diff) |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy, cut and paste fragments using the viewer's clipboard |
| `Delete` | Delete the selection, or enter Delete Atom mode when nothing is selected |
| `,` / `.` | Previous / next frame of the trajectory on screen |
| `Space` | Play / stop the frame sequence (the toolbar's ⏵ Play does the same) |
| `Home` / `End` | First / last frame of the trajectory on screen |
| `[` / `]` | Previous / next molecule created by a VMD script; on a document with no molecule list they step one frame instead |
| ◀ ▶ (molecule selector) | Switch between molecules created by a VMD script; the view is kept across the switch (Reset View re-frames) |
| Molecule label (click) | Open the list of molecules: file name, atom count, frame count, rep count and first warning of each |
| Color by Beta | Toggle scalar colouring for PDB scalar files |
| Auto Rotate | Toggle flick-to-spin in View mode |
| Projection (Perspective/Orthographic) | How the camera projects the structure; a script's `display projection` sets the starting value |
| Depth cue | Fade the geometry farthest from the camera toward the background, as a script's `display depthcueing` asks |
| PNG | Export the 3D view as a PNG (size and background) |
| Reset View | Return to the initial view orientation |

Shortcuts work when the 3D view has focus and do not override editor keybindings; text fields keep their own keys. Each shortcut acts once per press of the key — holding it down does not repeat the action (arrow keys, `,`/`.`/`[`/`]`, Space while it plays and Home/End are the exception, where holding is the point; a held Space still plays or stops only once). `Space` is left alone while a toolbar button or another control has focus, because the browser presses that control with it. Copy and paste use the viewer's own clipboard, so they never replace text you copied elsewhere.

#### Editing Workflow

1. Click a toolbar button to enter an editing mode (for example **Bond Length**).
2. Click atoms in the 3D view; selected atoms glow yellow.
3. The dialog shows the current value.
4. Choose which atoms stay fixed and which move.
5. Adjust the value with the numeric input or slider; the 3D view previews in real time.
6. Click **OK** to confirm or **Cancel** to revert.
7. Use **Save As** to export the modified structure. The file name is checked against the format that will be written: a missing extension is added, and one that contradicts the content is confirmed before anything is saved.

### Development

```bash
npm install       # Install dependencies
npm run compile   # Compile TypeScript
npm run watch     # Compile on change
npm run lint      # Type-check without emitting
npm run package   # Package as .vsix
```

The extension host lives in `src/` (`extension.ts`, `parsers/`, `tools/`). The 3D page is built by `src/webview/page.ts`, which inlines `media/viewer.css` and `media/viewer.js` beside `media/three.min.js`; the document payload reaches the page as `window.__MV_HOST__`. `src/webview/molecularViewer.ts` keeps the editor provider and its document only, with the companion readers, trajectory loaders and payload builders in the sibling modules.

### Contributing

Fork the repository, create a feature branch, commit your changes, push the branch and open a Pull Request. Please keep changes focused and describe what they change.

### Changelog

See [CHANGELOG.md](CHANGELOG.md) for the full release history.

### License

[Mozilla Public License 2.0](LICENSE) — Copyright (c) 2025 Molecular Viewer Contributors.

MPL-2.0 is a file-level copyleft license: the project may be used, modified and redistributed freely, including inside closed-source products, but source files modified from this project must stay under MPL-2.0 and remain available in source form when distributed. Releases published before 2026-12-14 remain under the MIT terms they shipped with.

---

## 简体中文

**简体中文** | [English](#english)

一个简洁而功能齐全的 3D 分子查看与编辑插件，适用于 VS Code / Trae。它完全独立实现，无需安装或调用任何外部程序，日常查看与编辑可在一定程度上平替常用的本地结构可视化软件。它可以打开 Gaussian、ORCA、MOPAC、xtb、VMD 的输出以及常见结构格式，交互式渲染与编辑，浏览优化轨迹、比较结构并查看晶体——包括通过 Remote-SSH 编辑远程服务器上的文件。

**目录**

- **功能** — [功能特性](#功能特性) · [分子编辑](#分子编辑) · [轨迹与振动](#轨迹与振动) · [结构对比](#结构对比) · [晶体结构](#晶体结构) · [VMD TCL 脚本](#vmd-tcl-脚本) · [支持的文件格式](#支持的文件格式)
- **快速上手** — [安装](#安装) · [使用](#使用) · [打开文件](#打开文件) · [导入结构](#导入结构) · [操作与快捷键](#操作与快捷键)
- **其他** — [开发](#开发) · [贡献](#贡献) · [更新日志](#更新日志) · [许可证](#许可证)

### 功能特性

- **四种显示样式** — **球棍**（默认）、**空间填充**、**Stick** 与**多面体**。多面体会为每个至少有四个非中心邻居的金属或类金属中心画出半透明配位多面体，并跨越晶面补全配位壳；邻居不足、壳层共面或全为金属的中心仍按球棍绘制。多面体只在晶体页面提供，Diff 模式下不可用。在 **View** 卡片的 **Display** 一节选择样式：样式属于视图，编辑、切换帧、撤销与优化都不会改变它。幽灵原子始终保持小标记，任何样式下原子都点得中。
- **键级** — 单键、芳香键（1 实线 + 1 虚线）、双键和三键显示不同。芳香虚线按芳香体系统一规划，环内全部朝内，链上则保持连续的一条边。芳香键级 1.5 只给构成芳香环的键：环上的烯烃或亚胺、以及两个环之间同样长度的 C=C 都按双键处理，因此渲染、MOL2 导出与分子力学参数都用双键。
- **自动键感知** — 文件没有显式连接关系时，按键长与元素对规格推断化学键与键级，并用价态/电荷检查正确处理硝基、铵离子、羧酸根等结构，同时推导形式电荷；价态异常的原子会被报告。GJF connect 段、MOL2 与 PDB 中写明的键（`CONECT` 与 `SSBOND` 二硫键，后者并入感知结果而不是取代它）会保留；移动原子后会重新判定连接性。
- **分子信息面板** — 左上角显示 Hill 分子式、原子数、电荷、电子数与自旋多重度；晶体文件额外显示整个晶胞的组成。解析器若不得不绕开文件中的问题，会用琥珀色行说明，而不是静默隐藏。
- **非共价相互作用** — **Interactions** 模式由近及远列出氢键（H···A < 2.5 Å，D–H···A > 120°）、卤键/硫族键/氮族键接触、π–π 堆积（平行、平行错位或 T 型）与 CH–π 接触。每类各有复选框、计数与虚线；点击一行会选中两端原子。晶体搜索包含周期像。Escape 或 View 关闭模式。
- **两行工具栏** — 编辑工具在第一行，接触、选择与视图/操作工具在第二行；两行各自横向滚动，窄面板中也能点到每个按钮。
- **可折叠卡片** — 每张浮动卡片都能用 **×** 收起，并在屏幕边缘留下一个带名字的标签；点击标签即可在原位置、原尺寸恢复。布局会自动收窄与堆叠卡片，使其不会互相遮挡或跑出窗口。
- **鼠标与触摸** — 拖拽旋转、滚轮缩放、中/右键平移（抓取点始终锁定在光标下），悬停原子显示元素与坐标。方向键旋转，Delete 删除选区（无选区时进入删除原子模式），触摸支持单指旋转与双指捏合缩放。完整列表见 [操作与快捷键](#操作与快捷键)。
- **自动旋转** — 在 View 模式右下角面板中开启 **Auto Rotate**，即可把视角「甩」出去：旋转拖拽松手后，视角按松手时的方向与速度继续自转（只统计最后 120 ms），按住方向键则会加速自转。下一次左键按下停止，右键/中键平移不会打断。它只旋转相机，不改动坐标。
- **中心（Center）** — 在 View 模式下按 **C**（或点右下角面板的 **Center**），再点击一个原子，视图就绕这个原子而不是结构中心旋转。选取时鼠标为十字；单击设定支点，拖拽仍然旋转（以 4 px 区分，单击不会转动结构，拖拽不会改变支点），旋转过程中支点始终停在同一像素。支点会跨缩放、平移、显示样式、编辑与工具切换保留；**Reset** 把它恢复为质心，Reset View、切换分子、改变晶体范围或进入对比时清除。它只影响视图，不改动任何坐标。
- **Alt 拖拽写入坐标** — 在 View 模式下按住 **Alt** 拖拽：左键旋转结构，右键/中键平移结构。移动的是原子而不是相机，因此 **另存为** 写出的就是拖到的朝向。每次拖拽一步 Undo，且刚体变换不改变距离，所以不会重推化学键。Diff 模式与晶体结构中仍保持纯视图拖拽。
- **方向坐标轴** — 左下角显示分子的笛卡尔 X/Y/Z 轴或晶体的晶格 a/b/c 轴，并跟随视图旋转；**Reset View** 恢复初始朝向。
- **远程 SSH** — 解析与保存运行在远程主机，3D 视图在本地渲染，因此在远程 Linux 服务器上编辑文件也能直接使用。
- **VMD TCL 脚本** — 打开 VMD 脚本会复现它的表示、颜色、选择与曲面，播放 `mol addfile` 追加的轨迹，列出每片 Surf 曲面并各自附带显示/隐藏勾选框（有 egg 元数据时以蛋名命名），并支持多分子——切换分子时保留视角。**Reps** 卡片逐条列出每个表示并各自附带显示/隐藏、悬停高亮、点击选中与 Solo，标量配色图例给出颜色背后的数值，脚本写下的内容不会有一处被静默丢弃。详见 [VMD TCL 脚本](#vmd-tcl-脚本)。
- **主输入文件** — 打开计算化学的主输入文件时显示它指向的结构，而不是脚本文字。**LAMMPS** 会跟随 `read_data` 与 `include`（含通配符），并用 `units`、`atom_style`、`mass` 与 `dump_modify element` 描述结构；**ORCA** 读取 `* xyzfile <charge> <mult> <file>`；**ABINIT** 读取 `xyzfile` 与 `include`；**ABACUS** 的 `INPUT` 打开 `stru_file` 指定的 `STRU`（缺省为 `STRU`）；**CP2K** 读取 `COORD_FILE_NAME`（XYZ/PDB/CP2K），并先展开 `@INCLUDE`、`@SET`/`$VAR` 与 `@IF`/`@IFDEF` 分支。引号路径与相对/绝对路径都会解析，裸 `data` 文件也可单独打开。引用文件读不到时给出警告且不画原子（CP2K 的 `COORD_FILE_NAME` 缺失时保留内联 `&COORD`）；另存为默认落在被引用文件所在目录。
- **大结构性能** — 场景只在交互或变化时重绘，空闲时不占用 GPU；重建时释放显存。细节层次随结构规模调整，球与键采用实例化绘制，数千原子的结构仍可流畅操作。Move Atoms 只重建受影响的键，长日志单趟解析。打开较大的文件（长优化日志、二进制轨迹或 VMD 场景）时会显示可取消的整数百分比进度条（读取按字节、解析按行，消息里也带百分比）；Diff 与 Import 读取的文件同样如此；优化日志从 256 KiB 起显示，其它结构从 4 MiB 起显示。

#### 分子编辑

- **键长** — 选择 2 个原子，固定一侧，选择**平移基团**（连同连通子树一起移动）或**平移原子**，再拖动滑块或输入数值；3D 视图实时预览。同一个对话框还可修改键级（无 / 单键 / 芳香 / 双键 / 三键，选择「无」会删除该键）。
- **键角** — 选择 3 个原子（第 2 个为顶点），固定或移动任一侧，用滑块或数值输入调节，实时预览。
- **二面角** — 选择 4 个原子，用同样的方式调节。
- **添加原子或基团** — 点击 **Add Atom/Group**，在 3D 视图中点击锚点原子，然后在弹窗中选择 **Atom** 或 **Group**。**Atom** 保持原有行为：选择元素（70+ 种）、设定键长与键级，方向会最大化与已有邻居的夹角，重复添加会扇形展开。**Group** 提供 29 种取代基——苯基、1-萘基、2-吡啶基、C3–C6 环烷基、2-降冰片基、1-二环[2.2.2]辛基、1-金刚烷基、乙基、正丙基、异丙基、正丁基、异丁基、乙炔基、乙酰基（酮基）、醛基、羧基、酰胺基、脲基、硝基、亚硝基、氰基、磺基、亚磺基、氧化膦基、OMs（甲磺酸酯基）和 OTs（对甲苯磺酸酯基）；每个基团自带全部氢原子，保留模板的三维几何（芳香环保持平面，张力环与桥头笼状基团保持真实键角），沿锚点的自由方向、按该元素到碳的常用键长接入，并在一组滚转角中选与已有原子最近接触最大的姿态。切换类型会清空另一类的控件。晶体结构与 Diff 下 Group 不可用，Atom 仍可用。
- **删除原子** — 点击原子并确认，原子与键会自动重新编号。要一次删除多个原子，先选中它们再按 Delete。
- **替换原子或基团** — 点击 **Replace Atom/Group**，在 3D 视图中点击一个或多个原子（再次点击取消选中），然后再次点击按钮，选择 **Atom** 或 **Group**。**Atom** 保持原有行为：替换为 70+ 种元素之一或设为幽灵，坐标不变，晶体基础原子也可替换。**Group** 只接受末端原子（恰好一根键），沿原键方向、按母原子元素到碳的常用键长接回，并带上基团自带的氢；非末端原子、幽灵、同一根键两端同时选中、坐标重合都会列在弹窗中并禁用 **Replace**。每次替换是一步 Undo，并写入保存标题。
- **幽灵原子** — 一个只有位置、没有原子核、电子和化学键的标记，用于 counterpoise（BSSE）计算。可在 Add Atom/Group 弹窗的 **Atom** 类型中打开 Ghost 开关或选择 `X (dummy point)` 元素；Replace Atom/Group 弹窗的 **Atom** 类型中的 Ghost 开关可以把整个选区变成各自元素的幽灵原子。幽灵原子不参与成键、分子式、电子数、补氢与 MM，绘制为淡色小标记，并能在各格式中往返（Gaussian `C-Bq`、ORCA `C:`、XYZ/PDB 占位标记等）。晶体结构中不允许幽灵原子。
- **补氢** — **Add H** 为所选原子补齐缺失的价，采用元素专属的键长、键角与中心杂化态。芳香键与部分键级会折算为整数个氢（碳按 σ 键数计算），因此 1.5 的键不会让中心多补或少补一个氢；若文件只写了连接关系、完全没写键级（PDB `CONECT`、Gaussian `connect` 段），则由碳周围的形状与键长共同判定杂化态，芳香环与羰基不会被补上本不存在的氢，大环上角度偏宽的亚甲基也不会被当成 CH。原子携带的形式电荷会决定该中心应有多少根键（`[O-]` 带一根键即已完整）；邻居坐标不可用的中心不会被猜测补氢，而是跳过并报告。已有原子绝不会移动，重复运行不会新增，放不下（会与别的原子重叠）的氢会被跳过并报告，整次添加是一步 Undo。晶体结构与 Diff 模式下不可用。
- **MM 优化** — **MM Optimize** 面板运行内置、零依赖的力场。可以逐项设置参数，或一键选择 **Low / Medium / High** 三档预设，再选择要松弛的原子并开始。只有选中的原子会移动，但固定原子仍通过键、角、二面角与非键作用施力。运行中实时更新坐标，并绘制能量与受力曲线；结束后报告能量变化、步数、停止原因与最终受力，支持 **Pause/Resume** 与 **Restore initial**。整次运行是一步 Undo，切换工具、帧或分子、删除原子（框选后按 Delete 或 Ctrl+X）都会中断运行；上限为 3000 原子、500 步或 5 秒。晶体结构与 Diff 模式下不可用。
- **导入结构** — 从文件或 SMILES 字符串导入第二个结构，可选择副本数量；详见 [导入结构](#导入结构)。
- **选择原子** — 在浮动面板中输入原子编号（从 1 开始）、范围（如 `3-10`）、元素（如 `C H`）或「元素+编号」（如 `C1 O2`，表示第 1 个原子且为碳、第 2 个原子且为氧），也可以直接在 3D 视图中点击原子；选中的原子显示为黄色。再次点击已选原子会取消选中，选择会累积。
- **框选** — 拖出一个矩形，选中框内的所有原子。选择会在「框选」与「选择原子」之间保留，并可带入大多数编辑工具。
- **剪贴板与批量删除** — **Ctrl+C / Ctrl+X / Ctrl+V** 使用查看器自己的剪贴板复制、剪切与粘贴片段；**Ctrl+A** 全选原子；**Delete** 删除选区（Diff 模式下与其他编辑工具一样会被拒绝，对比的结构保持原样）。被复制的真实原子保留自身的形式电荷；能声明总量的片段——整结构复制，或每个原子都带形式电荷的子集——还会带上总电荷与多重度，因此剪切再粘贴一个来回，电子态保持不变。晶体结构与 Diff 模式下不可粘贴。
- **撤销与重做** — 每次编辑是一步 Undo，撤销与重做走双栈历史：每次撤销都会把离开时的状态压入重做栈，**Redo**（Ctrl+Shift+Z 或工具栏的 **Redo** 按钮）可逐步重放；两个栈各上限 50 条，每次按下—松开只走一步，按住不放不会连续回退。撤销之后再做新的编辑会开启新分支，旧的重做步骤随之丢弃。撤销历史属于当前显示的结构，因此跟随帧与脚本分子：离开再回到某一帧会取回该帧自己的历史（重做栈一并带回），一帧的快照绝不会被应用到另一帧（停泊的历史共享一个固定原子预算，最旧的先被丢弃）。对话框中的 **Cancel** 会恢复到打开对话框时的坐标（Modes 位移滑块随之恢复）、不留下一层历史；没有改动就直接 **OK** 的对话框同样不留历史（被它的快照挤掉的重做分支会原样回来）。对话框打开期间，编辑器自身的 Undo/Redo 命令与页面快捷键一样暂不生效。写入过几何的控件也会随之移动：绕轴旋转的角度滑块与 Modes 的位移滑块都会回到恢复后结构实际携带的数值，面板因此不会描述一个已经不存在的结构。重新载入或 Revert 会开始新的历史。
- **另存为** — 可导出为 XYZ、Gaussian GJF、ORCA Input、MOL2、MDL Mol、PDB、MOPAC、Turbomole Coord、CIF、VASP POSCAR、Gaussian Cube、VESTA，以及周期性格式 **ABACUS STRU**、**ABINIT**、**Quantum ESPRESSO**（`pw.x`）、**LAMMPS data**、**CP2K input**、**GROMACS** 与 **Extended XYZ**。GJF 会保留 Link 0、route、电荷/多重度与 connect 段；由 Gaussian **日志**保存的结构会继承该作业回显的文件头——真实的 `%nproc`/`%nprocshared`、`%mem`、检查点文件名与 route 卡片——而不再是固定的 `%mem=4GB / %nproc=4 / # B3LYP/6-31G(d)`。检查点的临时路径只保留文件名（另存对话框会说明这一点，且该文件头提示只在文件头来自日志时出现），而这类续算作业声明的重启关键字（`geom=allcheck`、`guess=read`、`scrf=check`、`genchk`）会被去掉，因为新输入自带几何。其标题段始终只有一行（Gaussian 只读一行，多出一行会把电荷/多重度行挤到错误位置），写的是本次保存的来历，而不是重复被打开文件的标题。对晶体结构，额外的两个「当前显示团簇」格式（XYZ/GJF）会把屏幕上的区域当作分子写出，并提供 **Keep whole molecules** 开关。周期性格式写出晶胞；CP2K、GROMACS 与 Extended XYZ 也能把显示的原子作为分子写出（放在包围盒中，或标记 `pbc="F F F"`）。轨迹帧保存的是屏幕上的那一帧，CP2K、GROMACS 与 Extended XYZ 会保留该帧自己的盒子，而不是把它包进新的包围盒。载入晶体数据时才会提供晶体格式。MDL Mol 写出的是合法 V2000（三行头部、定宽计数、Å 坐标），并可由查看器自己的 molfile 读取器重新打开，连通性一并保留；PDB 按规范列位写出并使用排序后的 `CONECT`，多重键以重复序号写出（保存再打开不会丢键级），LAMMPS data 文件则带上 `Bonds` 段。 写出的文件会成为本次会话的保存目标：下一次 **另存为** 从它所在目录开始并沿用其文件名，**Ctrl+S** 则以同一格式直接重写该文件。
- **PNG 截图** — 工具栏的 **PNG**（紧邻另存为）把 3D 视图导出为 PNG 图片。尺寸可选当前视图的 1–4 倍，背景可选查看器的深色、白色或透明。图像就是屏幕上画出的结构——朝向、显示样式、晶胞边框及其 a/b/c 标号，以及任何表面、晶面或相互作用虚线——但不包含浮动面板、信息框和方向坐标轴。像素尺寸与对话框中标注的完全一致（4× 若超出 GPU 或 2000 万像素上限会等比缩小，并在选项中标明），文件默认保存在源文件旁，命名为 `<名称>-snapshot.png`。
- **保存、关闭与热退出** — 查看器是可编辑编辑器：任何编辑都会把标签标记为已修改，关闭标签或窗口前会先询问，而不是静默丢弃结构与撤销历史。**保存**（Ctrl+S、*Save All* 或关闭提示中的 Save）通过格式对话框写出；已经写出过文件之后再次保存会直接重写该文件，对话框被取消时文档保持已修改，下次仍会提示。**File: Revert File** 会重新读取文件并重建视图。带着未保存编辑关闭窗口也不会丢：编辑器的热退出备份会保存屏幕上的结构（原子、键级、幽灵原子、电子态、晶体晶胞、切换后的对称状态、屏幕上的脚本分子以及本次会话中编辑过的每一帧），重新打开同一文件时会恢复到该状态。查看器本身不会往打开的文件里写入任何内容——保存仍然是导出，标签名仍是打开时的文件。
- **磁盘上的文件被改动** — 视图显示的是打开标签时读入的那份副本。当别的程序（编辑器、脚本、仍在写自己日志的计算任务）改动该文件时，画布顶部会出现提示，其中 **Reload** 会重新读取文件并重建视图；它绝不会自行重载，因为优化日志在运行期间每隔几秒就会被改写。重载会替换本标签内做过的编辑，提示里写明了这一点；文件被删除时只报告删除，不提供重载按钮。
- **保存的文件记录来历** — 标题行或注释行会写入一行简短的来历，例如 `MV: from opt.log, frame 12 of 40; 2 atoms deleted, translated`。它跟随编辑与 Undo，重复保存不会层层叠加；没有标题行的格式保持原样。保存出来的是带自己头部的新文件，因此这一行只描述本次保存：被打开文件的标题不会接在后面，它带的尾巴也不会被继承。
- **绕轴旋转基团** — 选择一个原子组和 2 个以上轴原子，然后用滑块或数值输入让原子组绕橙色轴线旋转 0–360°。轴原子保持不动，成键的轴原子之间必须是单键；每次调节是一步 Undo，Undo/Redo 会把滑块同步到恢复后结构对应的角度，面板的 **Reset** 一次性回退整个旋转会话。
- **移动原子** — 普通左键拖拽或方向键旋转视图，右键拖拽平移视图；**Ctrl+左键拖拽**或 **Ctrl+方向键**旋转选中片段，**Ctrl+右键拖拽**平移片段。拖拽时键随原子拉伸，松开后重新判定连接性；MOL2/PDB/GJF 中写明的键会保留，除非被拉到成键范围之外。每次拖拽一步 Undo。晶体结构下不可用。
- **连续编辑** — 确认一次编辑后，当前模式保持激活，可以立即进行下一次调整。

#### 轨迹与振动

- **MD 轨迹** — GROMACS XTC/TRR、CHARMM/NAMD/LAMMPS DCD、xTB `.trj` 以及多帧 XYZ 或 LAMMPS 文本 dump 与优化轨迹共用同一套帧浏览。二进制文件按魔数识别，因此改名后的 `.xtc`、`.trr`、`.dcd` 仍能打开；同名拓扑（`.gro`、`.pdb`、`.ent`、`.xyz`/`.extxyz`、`.data`，或 LAMMPS `read_data` 指向的文件）提供元素、颜色与键，每帧的盒子以普通线框绘制。若一条键的两个原子被包裹到盒子的相对两面，键会画向远端原子的最近周期像——与晶体跨面时相同的短残段——而不是横穿整个盒子，三斜盒子同样如此。播放时整条轨迹使用同一个固定中心，盒子线框保持不动，分子在盒内移动，构型变化更容易看清。帧标签写出步数与 XTC/TRR 时间（`Step 2500 · t = 5 ps`）或 LAMMPS 的 timestep；过大的轨迹会等间隔抽样并给出提示，缺失拓扑、截断帧与未知元素都会报告而不是猜测。Diff 与 Import 会询问使用哪一帧。逐步打印几何的程序输出共用同一套帧浏览：ABACUS `MD_dump` 的每个 `MDSTEP`、Quantum ESPRESSO 弛豫/MD 输出的每个 `ATOMIC_POSITIONS` 块（各自用它上方打印的晶胞），以及 CP2K 输出重复打印的每张坐标表——每帧自带该步的晶胞，与上一帧相同的几何不另成一帧，只有一个几何的文件仍按原来的晶体方式打开。
- **帧浏览** — ◀/▶ 在优化帧或轨迹帧之间步进，跳转输入框可直达指定帧；**Auto Play**（或空格键）以每帧 200 ms 播放，在最后一帧停止（优化任务即收敛构型），在该帧再次播放则从头开始。序列可以用键盘读完：空格键播放/停止，`,`/`.` 步进一帧，`[`/`]` 在没有分子列表可切换的文档上同样步进一帧（因此日志、轨迹与单分子脚本一律可用），Home/End 直达两端。优化序列按**第一帧的姿态**绘制：每一步都用刚体最佳叠合（只含旋转与平移，形状不变）叠到第一帧上，因此在步与步之间被整体转动过的任务会「原地弛豫」而不是翻滚——Gaussian 把输入几何按输入取向打印、之后每一步按标准取向打印，`Opt=Symm` 任务还会逐步按点群重新确定该取向。刚体运动不改变任何键长、键角，所以内部几何照常变化、所有测量结果不变。轨迹（盒子是参照）、晶体、带晶胞的帧，以及原子列表与第一帧不同的帧都不会被移动；本来就写在同一取向上的文件逐位保持不变。编辑属于做出它的那一帧：移动过的原子、改过的键或新增的原子在切走再切回后仍然保留——日志帧与轨迹帧现在一致。
- **路由关键字** — Gaussian 日志与 ORCA 输出会多出一个可折叠的 **Route** 面板，把运行的关键字拆成词元与选项，优化作业带 `opt` 徽标；卡片无论写成 `#p B3LYP/6-31G(d) opt freq`，还是 Gaussian 在 Windows 上写出的 `#B3LYP/6-31G(d) opt freq`，都能被读出。同一份解析结果也决定 Convergence 面板是否出现，而且按作业判定：单点的 `force`/`freq` 作业不会显示收敛曲线，`opt freq` 任务追加的 `Freq` 作业也不会往优化序列里多画一个点——它重复的那张表描述的是它接手的几何，不是一步。
- **收敛面板** — **Convergence** 面板绘制能量、最大/RMS 力与最大/RMS 位移随步数的变化，阈值线取自文件（ORCA 的收敛容差或 Gaussian 的默认值）。力与位移使用对数轴，悬停数据点可查看步数、数值与能量；屏上那一帧对应的点会加圆环与竖向虚线标记，无论切到哪一帧——每帧都链到它自己的那一步，因此把输入取向额外打印成一帧的日志也能标对位置。支持 Gaussian 的 `SCF Done`、外部优化器能量、ORCA 的每个循环以及 xtb 的梯度范数。文件若是柔性扫描或 IRC 分析，则改为显示各自的卡片（见下）。
- **柔性扫描与 IRC 路径** — 高斯柔性扫描（relaxed scan）打开的是 **Scan** 卡片而不是 **Convergence**：每个扫描值一个点，给出该点优化后的结构、总能量、最大/RMS 力、最大/RMS 位移和该点用掉的优化步数，以及文件参数表自己写出的被扫描坐标（键长为 Å，角度/二面角为度）。卡片把能量、力与位移三组数据都画出来，x 轴就是被扫描的坐标——刻度是坐标值，轴名写出坐标名称；屏上那一帧即使处在某个点的中间优化步，该点的行也会保持高亮，打开文件时会标出第一个扫描点。中途停下的任务也会列出已经到达的点和原计划的总点数。高斯 IRC 打开 **IRC / Path** 卡片：同一次计算的正、反两条路径拼成一条完整的反应路径——反向路径从远端递减到过渡态、TS 一行、正向路径再从过渡态向外——一张能量图、每个点一行且可点击（`R24 … R0`、`TS`、`F0 … F24`）；只计算了一个方向的任务只画这一边，`--Link1--` 文件里每个 IRC 作业各得一条拼接路径。帧列表与这条路径同序：第 1 帧（打开文件时显示的结构）就是路径最左端的结构，Auto Play 由此顺序播放到另一端；只算了正向的任务从势垒出发，只算了反向的任务以势垒结束。帧标签使用与列表行相同的名称（`R24 … R0`、`TS`、`F0 … F24`），`--Link1--` 文件中若有多个 IRC 作业则加 `Run N · ` 前缀。点击一行即可跳到该点的结构；悬停图上的数据点会显示所属半程与点位（`Reverse · point 12`、`Transition state`、`Forward · point 3`）。两者都不会被画成一条优化收敛曲线——扫描中每个点的优化步不属于同一次收敛，而 IRC 是一条路径，不是一次弛豫。
- **简正模式与手动位移** — 频率计算会添加 **Modes** 面板，列出谐振频率与对称性；虚频以 `*` 标记，ORCA 的零平动/转动模式会被剔除。点击行（或 ▶）播放振动动画。行尾的小圆圈把模式指定给 **Manual Displacement**：设置 −1.00 到 +1.00 的比例、可叠加多个模式，结构会变为「平衡构型 + Σ(比例 × 模式)」。**Reset** 回到平衡构型，**Save As** 可写出位移后的几何；播放始终从无位移的平衡构型开始。会替换结构的编辑会结束该会话；Undo/Redo 会让位移区块随结构一起回来——恢复到带位移的几何时，滑块、组合列表与行标记都会回到这些原子实际携带的比例。
- **原子电荷** — 打印了布居分析的 Gaussian 日志会多出 **Properties** 卡片（即 *Electronic Structure* 卡片；这是它的 **Charges** 标签），列出文件自身写明的方案（Mulliken、ESP、APT、Hirshfeld 等），部分覆盖的表格会标出原子数。**Show the value on every atom** 把电荷写在每个原子上；**Colour the atoms by charge** 按电荷着色——关于零对称的色阶，负电荷偏红、零为灰、正电荷偏蓝，深浅由绝对值决定，中间段经过提亮因此很小的电荷也看得出红蓝，两端为饱和色——半键跟随两端原子的颜色。图例给出色阶范围，统计行给出数值范围与总和（与文件中标明的总电荷一致），悬停原子时提示里附带其电荷。表格属于它被算出的那个几何：选择方案或打开数值/着色时会直接切到那一帧（与播放简正模式同一条规则，且跨帧保留撤销历史）；离开该帧不会涂色，卡片会写清两个帧号并提供 **Show frame n**，两个开关保持状态，回到那一帧数值立刻出现。数值只画在它被读到的那个原子上：结构被编辑后宁可不显示，也不会张冠李戴。两个开关都是视图状态（与 Color by Beta 同级），彼此互斥。同一张卡片还带有下面描述的 **Cavity** 与 **Orbitals** 标签。
- **任务摘要** — **Summary** 卡片按文件原文列出每个作业的关键结果：每个 SCF 能量都用文件自己的标签（`E(RPM7)`、`E(RwB97XD)`），以及 **RMS Gradient Norm**、偶极矩（含 X/Y/Z 分量）、点群、电荷/多重度、原子数与基函数数、SCF 循环数、**Job cpu time**、**Elapsed time** 与终止状态（异常终止会标出）。`--Link1--` 文件按作业分块显示。每个字段都取该作业**最后一次打印**的值，因此这一块描述的是作业的**最后一个 SCF**——优化作业即收敛构型，而不是屏上那一帧——块下方会写明是第几个 SCF；若某个值文件只为更早一步打印过（例如被中断的优化），该行会带一个琥珀色 `SCF n` 标记，而不是把它和一个更晚的能量并排展示。所有数值都是文件写明的：不推导、不填补、不重新取整，保留日志打印的位数。

#### 电子结构：电荷、空腔与轨道

- **一张卡片、三种读法** —— **Properties** 芯片打开 *Electronic Structure* 卡片：**Charges**（文件打印的各布居分析，可按电荷给原子上色或写数值）、**Cavity**（溶剂化模型建的球）与 **Orbitals**（能级图与等值面）。只有该文件能填的标签才可用，所以一份只有电荷没有空腔的日志只显示两个。
- **能级与占据** —— 在同一次扫描里读取日志自己的本征值块（取最后一个完整 SCF——即见到虚轨道块的那一个——其占据/空轨道分界就是占据数），画成能级图：HOMO 红、LUMO 绿、占据实心、空轨道空心，左侧刻度以 HOMO 为零点标 eV，下方给出间隙。旁边列出 HOMO−6 … LUMO+6 的编号、能量与占据；两个箭头移动窗口，**MO #** 输入框可直接跳到任意轨道编号，因为 4680 个轨道的作业没法滚动。点击 **Orbitals** 标签会把视图切到算出这些能级的那一帧——优化作业的收敛步、扫描的最后一个点或 IRC 路径上的某个点——与选择电荷方案是同一种移动；面板会写明该帧，切到别的帧时也会说明屏上不是该 SCF 的构型。
- **由检查点画等值面** —— 直接打开 `.fchk`。最多选 **10** 个轨道，按等值（默认 0.02 a.u.）在 Coarse / Normal / Fine 网格（0.33 / 0.22 / 0.16 Å）上绘制；每个轨道正负相位各用一种颜色，图例写明屏上是哪个。日志没有轨道系数，卡片会说明系数在哪，而不是给一个按不动的按钮。
- **会花一点时间，并且如实告知** —— 采样与取面在扩展主机里分片进行，进度条给出阶段（Sampling the field / Cutting the surface）、轨道与百分比；每个轨道取完面就立即显示，新请求取代在跑的请求，关闭标签即停止。实测：147 原子 / 1673 基函数（108 MB）打开 0.14 s、HOMO 0.11 / 0.25 / 0.61 s；432 原子 / 4680 基函数（847 MB）打开 0.94 s、绘制 0.36 / 2.3 / 3.6 s（Coarse / Normal / Fine）。
- **表面只属于一个几何** —— 编辑、换帧或导入会撤掉网格，而不是把轨道留在已经移动的原子上面；与电荷图不肯跨结构涂色是同一条规则。几何在计算途中改变时，正在跑的那次计算会被丢弃——绝不会贴到新结构上——卡片会说明原因，而不是让进度行报告一个已经无处安放的结果。空腔是文件自己的，并写明**溶剂化模型**（SMD、PCM、CPCM 等）：检查点列出球就按球画，日志只给模型、溶剂、球数与实测面积体积，卡片会说明半径在检查点里。

#### 结构对比

- **任意格式** — 把当前结构与任一受支持文件比较；多帧日志与轨迹会询问使用哪一帧。
- **对比跟随结构** — 屏幕上的结构一变，对比就重算：Rotate Group 提交或 Undo 都是如此。对比打开期间结构保持不动：切换帧与播放都会被拒绝并在状态栏说明原因，开始对比时正在运行的播放也会停止。差异列表、橙色高亮与叠合结果都按同一个对比侧更新，左侧标签写明画面中的帧（`Original: run.log — Step 12`），因此面板里的数字始终描述正在看的那一步。
- **骨架校验** — 按连接性做图同构匹配（元素、度数、邻居签名），不考虑键级，因此连接性相同但键级写得不一致的分子仍能匹配。对于“几乎同一骨架”的一对——原子种类与顺序完全相同、且至少 80% 的键相同，这正是轨迹中相邻优化步的常态——改为按顺序配对而不是直接拒绝：某一步里成键或断键（氢同时靠近两个中心、接触跨越感知阈值）时，仍然可以比较所有共有的键长、键角与二面角，只在单侧存在的键会作为 **Connectivity Changes** 列出（含两侧各自的长度）并计入差异总数。真正不同的骨架（连接性不同、原子列表不同）仍报 **Skeletons Differ**；之后的帧重新匹配时，完整结果面板会恢复，而不是把“骨架不同”留在屏幕上。
- **并排或叠合** — 每个对比面板都带一行 **Display**。**并排**（Side by side）时左右两半各自独立旋转、平移、缩放并保持各自的宽高比，与原有行为一致；**叠合**（Overlay）把对比侧刚体叠合到屏幕上的一侧，两结构共用同一相机绘制。切回并排会恢复两半各自的视图。
- **叠合、RMSD 与 Morph** — 叠合按骨架匹配出的原子对应做 Kabsch/Horn 最小二乘拟合，给出拟合 RMSD、最大与平均位移；**Colour atoms by displacement** 以蓝 → 青 → 黄 → 红渐变（0 Å 到最大位移）给两侧原子着色，**Morph** 滑块让对比结构在自己的朝向（0%）与叠合姿态（100%）之间移动。晶体对比与骨架不匹配时 **Overlay** 按钮禁用，并在按钮提示中说明原因。
- **差异显示** — 骨架匹配时，两侧以橙色高亮键长、键角与二面角差异，显示百分比变化和完整差异列表。同一骨架上的键级差异也会单独列出（单键 / 芳香 / 双键 / 三键），不受阈值影响，因此单键↔双键不会被误报为“完全相同”。0–20% 的阈值滑块控制高亮内容（0% 即真正的 0%）；结果面板可用 **Show Results** 关闭与重开。
- **分组统计** — 可折叠的 **Internal Coordinate Statistics** 区块按元素组成分组，给出 n、RMS、最大 |Δ|、均值与标准差，并附一行总体统计。统计覆盖所有比较过的坐标，而不只是超过阈值的那些。
- **自动镜像选择** — 在一侧测量键长、键角或二面角时，另一侧会自动选中对应原子，并同时显示两侧数值与 Δ。
- **晶体对比** — 晶体按晶胞比较：先核对六个晶胞参数，再匹配基础晶胞的周期性图，因此同一文件在任何超胞尺寸下都与自身相同。距离沿周期像测量，差异位点的每个显示副本都会标记。晶体与分子会明确提示不可比较，Diff 模式下也不能使用多面体。

#### 晶体结构

- **晶胞显示** — 打开 CIF、VASP、Cube、VESTA、ABACUS STRU、ABINIT、Quantum ESPRESSO、LAMMPS、CP2K、GROMACS 或 Extended XYZ 文件时，晶胞以线框显示（显示多个晶胞时内部晶面线更淡），原点相交的三条棱标注 a/b/c。
- **超胞边界** — 6 个输入框以分数坐标定义显示区域，并提供 2×2×2、3×3×3、4×4×4 预设以及 **Reset**（0–1）与 **Align Origin**。显示区域是晶体的剖切，不是晶格的形变；范围之外的原子不显示，有限分子即使跨越边界也完整显示。修改边界时视图保持中心与选择不变；若显示原子数将超过 30,000，会拒绝修改并提示。
- **原子身份与晶胞信息** — 悬停原子可看到笛卡尔坐标、分数坐标、周期像 `cell (i,j,k)`、位点标签与占据率。信息面板额外显示晶胞体积、Z 与密度，以及可折叠的不对称单元表；展开的像会注明其位点与对称操作。
- **晶体局部修改** — 键长、键角、二面角与绕轴旋转会以基础位点的分数位移写回晶胞，出现在每个周期副本中，并在导出 CIF/VESTA 后继续存在。同一基础位点只编辑一次。被画成跨晶面短桩的键不能编辑，应扩大超胞；Add Atom/Group 的 **Atom** 类型会把新位点 wrap 回晶胞，键长对话框会报告最短周期像。
- **成键与对称性** — 晶体键使用最小镜像搜索（普通晶胞枚举 27 个像，窄或斜的晶胞会自动扩大），并采用与分子相同的感知模块（含芳香键级），跨晶面的键绘制为延伸到视图外的短分割键。CIF 自带的 `_geom_bond` 表会连同对称码与写明的键级一起读取，无法使用的行会被报告。只写空间群名的 CIF 使用内置的 230 个空间群（530 个设置）表，含 5 个 2002 年 e-glide 新写法；同时写了群名与自带操作的文件会把两者对照——名称未指定的设置会逐一尝试，因此文件没写明原点选择不算矛盾——真正不一致时给出两种展开各自的原子数，仍以文件自带操作为准，且只有名称已指定设置时才提供一次性切换到群名设置的按钮。无法读取的对称操作会按 P1 报告。
- **邻居** — 列出点击原子周围的接触，半径可调（默认 3.5 Å，最大 12 Å），默认跳过已成键的原子（可用复选框恢复）。每行注明周期像，点击一行会选中两端，**Select listed** 选中整个壳层。Escape 或 View 清除虚线。
- **晶面** — 两组 h k l 给出 d 间距与法线夹角；**Show Plane** 在显示盒子中心画出该晶面。Diff 中不显示。
- **粉末 XRD** — 按 Cu/Mo/Co/Fe/Cr/Ag Kα 辐射与 60/90/120/150° 的 2θ 上限计算衍射图，包含真实的系统消光、枚举出的多重度、Debye–Waller 衰减与 Kα1/Kα2 双线。峰位使用辐射的 **Kα1** 波长，曲线再按 2:1 强度叠加 Kα2 线；面板与导出会同时写明两者，使峰位与标注一致。面板绘制曲线、列出最强线并标注形状因子表之外的元素；计算在后台分片进行，带进度与 Cancel，并可把曲线导出为 `.xy`。Diff 模式下不可用。
- **空腔** — 用可调探针半径在 0.25 Å 网格上扫描晶胞，区分开放通道与闭合空腔，并给出单胞体积、中心与可容纳的最大球。点击一行可把空腔绘制为半透明曲面；体素过多时只报告体积。只读，Diff 模式下不可用。
- **编辑晶胞** — 修改 a、b、c、α、β、γ，所有位点保持分数坐标；非法数值或会超过原子上限的晶胞会被拒绝并说明原因。所有导出都使用修改后的晶胞。
- **无序组** — 在 **All** 与某个无序组之间切换，所选组可在分子式、密度与导出中按满占据计算。切回 All 不会丢失任何信息。
- **占据与清理** — 部分占据的原子按占据率部分着色。**Remove Disorder** 删除占据率低于 0.5 的位点，把高于 0.5 的置为 1，等于 0.5 的保留。
- **晶体保存** — CIF、VASP POSCAR、Cube、VESTA、ABACUS STRU、ABINIT、Quantum ESPRESSO 输入、LAMMPS data、CP2K input、GROMACS 与 Extended XYZ 都写出晶胞而不是超胞。CIF/VESTA 声明 P1 并写入 wrap 后的分数坐标；POSCAR 写出晶胞；Cube 写出真正的立方网格（网格点数可选）；STRU 在 `LATTICE_CONSTANT` 下使用 `Direct` 坐标，ABINIT 写出 `acell`/`rprim`/`xred`，QE 使用 `ibrav = 0` 与 `CELL_PARAMETERS angstrom`，LAMMPS 会改写为其受限三斜形式。没有晶胞时，CP2K、GROMACS 与 Extended XYZ 写出屏幕上的原子。幽灵原子写作 `X`（或 `znucl 0`、LAMMPS 的零质量类型、CP2K 中不带赝势的 `KIND`）。要把屏幕上的区域导出为分子，请使用 XYZ/GJF 的「当前显示团簇」格式。

#### VMD TCL 脚本

打开 `.tcl` 文件时，会按脚本要求的方式渲染，而不是套用查看器的默认值。

- **表示方式** — 每个 `mol new` 都会成为一个可切换的分子，并显式建模参考渲染器的默认表示 0：它存在时，`mol modstyle`、`mol modcolor`、`mol modselect`、`mol modmaterial` 与 `mol scaleminmax` 会作用到它，`mol delrep 0 top` 删除它，脚本没有删除时它会与新增的表示一起绘制。`mol representation`（及别名 `mol rep`）、`mol color`、`mol selection`、`mol material` 与 `mol default` 设置的是下一次 `mol addrep` 复制的那份设置——这正是参考渲染器对这些命令的定义，因此它们不会改写已经存在的表示。VDW 绘制真实的范德华球——元素表中该元素的半径乘以脚本的球缩放，是绝对的 Å 尺寸；CPK 则按脚本的球缩放绘制查看器原本的球棍圆球，`CPK 1.0` 的碳与球棍样式下的大小完全一致，因此 CPK 脚本会以结构的正常大小打开；CPK 的键半径仍按参考渲染器的 0.3 基准换算。Licorice、Lines、Tube/NewTube、DynamicBonds 与 Points 则在查看器的球棍几何上复现：球缩放与键半径沿用脚本的比例，Tube 的半径作为绝对的 Å 圆柱半径，Points 画成没有键的小球；Surf 是真实的溶剂可及曲面。只要屏幕上的分子画有 CPK 球，球径与曲面缩放卡片就会提供 **CPK sphere scale** 滑块，在球棍与多面体样式下实时缩放它（×0.10–×3.00，×1.00 即脚本打开时的正常大小）。这一行只在真的画有 CPK 球时出现：没有 CPK 表示的分子的卡片里不会有它，球缩放为零的 CPK 表示不画球、也就没有可缩放的球，而换成取代这种球的样式（空间填充、Stick）时这一行随之撤下，倍率保留、换回球棍或多面体时再出现。只要画有 Surf 曲面片，同一张卡片还提供 **Surf probe scale** 滑块，以同样的倍率缩放每一片自己声明的探针半径（×1.00 即脚本自身的表面），拖动过程中就实时缩放曲面；旁边的 **Grid quality** 选择器决定曲面片按哪种网格提取（**Coarse** 曲面片即刻出现，**Normal** 与 **Fine** 则在百分比进度条后于后台重绘）。这些都是视图状态，不会写入保存文件。`mol addrep`、`mol modstyle`、`mol modcolor`、`mol modselect`、`mol modmaterial`、`mol scaleminmax`（含 `auto`）、`mol delrep`、`mol showrep`（关掉的表示保留编号但不绘制）、`mol rename` 与 `mol delete`（其余分子保留参考渲染器的 ID）都会生效，且各自作用在其参数指明的分子上（`mol top` 决定 `top` 指向哪个分子）。`mol material` 随表示一起保存并显示在面板上；在参考渲染器里表示「可透视」的材质（`Transparent`、`Glass`、`EdgyGlass`）会给出提示，因为这里的材质一律按不透明绘制。切换分子会同时换上该分子自己的原子、键、电荷、多重度与 Gaussian route，并清除在上一个分子中做的选择。
- **脚本读取** — 命令按 Tcl 的规则切分：换行或 `;` 结束一条，反斜杠加换行续行，`{…}` 与 `"…"` 保护其中的内容，`#` 注释（含 `;#`）跳过，花括号词可以跨行。简单的标量变量也会被跟踪（`set file run.pdb` + `mol new $file`、`${file}`、以及引号路径中的 `$var`），而花括号词按 Tcl 规则保持字面。命令替换（`[atomselect …]`）与 Tcl 控制流不做解释：带花括号的 `if`/`for`/`proc` 块不会执行，若块内带有显示命令则会被报告，而不是静默地什么都不画。文件名中未能解析的 `$name` 会被报告，而不是当成字面路径去找。
- **`mol new` 选项** — `mol new <file> [type t] [first n] [last n] [step n] [filebonds 0|1] [autobonds 0|1] [waitfor all]` 的整套选项都会生效，与 `mol addfile` 共用同一套语法。`type` 指明按哪种格式读取该文件（`gromacs` → `.gro`、`lammpstrj` → LAMMPS dump、`poscar` → VASP 等），并按参考渲染器的优先级优先于扩展名；无法识别的 type 会回退到扩展名与内容探测并给出提示。`first`/`last`/`step` 选取多帧结构文件中的帧（单帧文件会静默忽略该范围；若范围恰好排除唯一的帧则会报告）。`filebonds 0` 丢弃文件自带的键表、改由几何感知补键；`autobonds 0` 只保留文件声明的键、完全不做感知；两者都为 0 则无键——不写这些选项即默认行为：先用文件的键，再补感知其余部分。
- **轨迹** — `mol addfile` 的文件会按分子自身的原子读取并驱动帧导航：DCD/XTC/TRR、多帧 XYZ/trj、LAMMPS dump、Gaussian/ORCA 输出，以及任何在读取器里声明了多个几何的文件，`first`/`last`/`step` 都会生效；原子数与结构不一致的帧会报告并跳过。每一帧都由分子自己的原子记录构建，因此脚本的颜色、球大小、键半径与曲面片在坐标变化时保持不变；切换分子会换上该分子自己的帧表（没有轨迹的分子会隐藏帧导航），`mol new` 直接命名的多帧结构也会按其自身的 `first`/`last`/`step` 贡献帧。结构面板会显示轨迹及其来源。
- **未实现的部分会说明** — 上面列表之外的表示样式（NewCartoon、Cartoon、Ribbons、Trace、HBonds、Dotted、Orbital 等）按球棍绘制并报告；ColorID/Name/Element/Beta/Occupancy/Index/Position/Mass 之外的颜色模式（ResID、ResName、Chain、SegName、Structure、Molecule、User、Volume 等）保留元素色并报告。脚本里写下的任何内容都不会被静默丢弃：查看器不解释的显示命令——`display`、`graphics`、`label`、`axes`、`pbc`、`source`、`measure`、`animate` 等——每条都会报告一次；画不出来的 `mol` 操作（`mol on`/`off`、`drawframes`、`smoothrep`、`showperiodic`、`clipplane`、`addvol`、`reanalyze`、`bondsrecalc`、`fixatomorder`、`modforce`/`modvel`/`modmass` 等）以及三种已实现之外的 `color` 子命令同样如此。每条报告都是结构化记录，带上它涉及的对象（样式、颜色、材质、选择、命令或文件），并在涉及某个表示或分子时给出其编号——结构面板的警告行在提示中列出全部条目，状态栏显示第一条。
- **表示列表卡** — **Reps** 按钮打开一张只读卡片，逐条列出屏幕上的分子声明的所有表示：编号、样式与数值参数（`CPK 0.7 0.3 12 12`）、颜色色块与颜色模式（`ColorID 3`）、选择表达式（单元格内截断，悬停提示给出全文）以及原子数。每行的复选框单独隐藏或显示该表示——即页面上的 `mol showrep`；隐藏后再显示会精确恢复脚本给出的大小与颜色。CPK 行没有复选框，而是在同样的位置写着 **always**：脚本写了 CPK 表示就始终绘制它，**Hide all** 与对其它表示按 **Solo** 都不会把它藏起来，只有脚本自己的 `mol showrep … off` 能让它不画。悬停某行会高亮它绘制的原子，点击某行会把它们选中供测量工具使用，**Solo** 可只保留一个表示。切换分子时卡片随之更新；脚本自己关掉的表示在 **Show all** 之后仍然保持关闭。卡片在打开文件时默认收起——结构才是打开文件要看的东西——点视图右侧的 **Reps** 图标才展开，再点一次收起。
- **标量配色图例** — 只要屏幕上的分子按标量通道（`Beta`、`Occupancy`、`Index`、`Position`、`Mass`）着色，分子信息框就会画出球体所用的那条色带：由与原子完全相同的渐变函数生成的 32 段色条，下方标出两端与中值，并有一个徽标说明范围来自脚本（`mol scaleminmax … 0.0 100.0`，绿色）还是来自所选原子的数据（中性灰）。旁边标出 `color scale method`；脚本要求 `RYB` 或 `HSV`（这里按 RGB 色带绘制）时，会用警示色标出并同时写出两种方法（`RGB (script: RYB)`）。屏幕上没有任何标量着色时不会出现图例。
- **切换分子保留视角** — 在脚本创建的多个分子之间切换时，朝向、平移与缩放都会保留，因此同一体系的多轮结果可以直接对比，而不必每次重新取景。只有当新结构的取景距离相差超过 25% 时才会重新取景——即便如此也只重置距离与平移、保留朝向——状态栏会说明发生了哪一种，并提示可以用 **Reset View** 重新取景。分子上做过的编辑同样留在该分子上：切走时，屏幕上的原子与键（新增或删除的原子、改过的键表、改过的电荷与多重度，以及 MM 运行到达的几何）会存回该分子本身，切回来时恢复的撤销历史描述的正是这个结构。
- **选择** — 选择表达式按参考渲染器的布尔文法解析：`or` 最松，其次 `and`、`not`，再到括号，最后是单个子句。支持的子句有 `all`/`none`、`index`（含 `to`、`a-b` 与逗号列表）、`element`、`name`、`resname`、`resid`/`residue`（含区间）、`chain`、`segname`，几何子句 `x|y|z` 比较（`>`、`>=`、`<`、`<=`、`=`、`==`、`!=`）、`within <r> of <表达式>`，以及 `same residue|chain|segment as <表达式>`。`type` 与 `serial` 分别按原子名与原子序号读取，并在面板中写明这一替换。查看器无法解析的关键字（`protein`、`backbone`、`sidechain`、`alpha`、`helix`、`sheet`、`turn`、`coil`、`nucleic`、`water`、`ion`、`molecule`、`fragment`、`mass`、`charge`、`radius`、`beta`、`occupancy`、`user`、`pdb`）或文法不接受的写法会把该表示放宽为整个分子并明确报告；而文件本身没有该字段的关键字（例如 XYZ 上的 `name CA`）会选出空集，而不是整个分子。
- **材质** — `mol material Opaque`/`Transparent`/`Glass` 分别以 1 / 0.45 / 0.30 的不透明度绘制，原子与键都适用，面板会写明每种材质最终采用的不透明度。脚本若把较小的实心表示叠在较大的半透明表示之下，会画成这一对——半透明外壳里的实心球——与两条表示的书写顺序无关。其余具名材质只差在明暗着色上，仍按不透明绘制；完全未声明材质的结构——所有普通坐标文件，以及没有写 `mol material` 的脚本——按完全不透明绘制，因此它的键与球一定可见。
- **投影与景深提示** — View 卡片提供 **Projection**（Perspective 或 Orthographic）与 **Depth cue** 复选框，后者把远处几何淡入背景。脚本中的 `display projection` 与 `display depthcueing`（含 `start`/`end` 比例）决定初始值，之后由控件更改，脚本不会重新读取。切换投影时结构在屏幕上的大小与朝向保持不变；景深密度跟随视距，因此缩放时淡出的比例始终是画面的一部分。
- **尺寸** — 相对样式（`ball-and-stick`、`Licorice` 等）按查看器自己球棍几何的比例套用；`VDW` 是物理尺寸——元素的范德华半径乘以脚本的球缩放，所以 `VDW 1.0` 的碳是 1.70 Å；`CPK` 则按脚本的球缩放绘制查看器正常的球棍圆球（`CPK 1.0` 的碳与球棍样式同为 0.38 Å），球径与曲面缩放卡片上的 CPK 滑块会在球棍与多面体样式下实时缩放它（同样只在真的画有 CPK 球时提供）。探针半径同样是真实的 Å 值，Surf 滑块在拖动过程中就按新探针实时缩放曲面片，而网格精度选择器决定曲面片的提取分辨率。未被任何表示覆盖的原子不会绘制，除非 Display 选择空间填充或 Stick。
- **颜色** — `Beta` 把逐原子标量映射到参考渲染器的红 → 绿 → 蓝渐变，范围取自脚本的 `mol scaleminmax` 或数据自身范围；`Index` 按原子序号、`Position <axis>` 按 x/y/z 坐标、`Mass` 按原子量在同一条色带上着色。`ColorID` 使用 33 色参考调色板，并应用 `color change rgb` 覆盖；`Name`/`Element` 使用参考渲染器的元素颜色。
- **Surf 曲面** — `Surf` 表示会变成所选原子的真实溶剂可及等值面，半透明绘制，并随结构一起旋转与平移；每一片都可以从曲面列表中单独隐藏或显示。屏幕上有曲面片时，球径与曲面缩放卡片提供 **Surf probe scale** 滑块（×0.10–×3.00，×1.00 即脚本声明的探针），拖动过程中曲面片就跟着实时缩放（每个显示帧最多重建一次）。旁边的 **Grid quality** 选择器决定提取网格的粗细：默认的 **Coarse** 网格让曲面片以远少的三角形数即刻出现，**Normal** 居中，**Fine** 则是以往版本的 0.45 Å 网格——切换会在保留旧画面的同时按新精度重绘，而 Fine 与以往的曲面逐位一致。每次绘制都在后台以 10 ms 的时间片进行，过程中在网格精度选择器下方显示 `Surf surface · NN%` 进度条（第一个时间片同步执行，足够小的曲面片仍会在请求的当帧出现），因此即使重建大片 Fine 曲面页面也保持可操作。提取时每个原子只把自己半径波及的那一带网格采样写入场中，并留下与探针无关的部分（每个采样由哪个原子取胜及其距离的平方），因此一次拖动只需重新求值并行进这一场——而且只访问探针变化可能移动的那层壳——即使是大选择集，曲面片也跟随滑块，而不是等到松开。
- **曲面列表** — 只要屏幕上的分子画有 Surf 曲面片，面板就会列出全部曲面片——每一片都能对上结构的 egg 元数据时标题为 **Eggs**，否则为 **Surfaces**——每行的复选框单独隐藏或显示该片。蛋行以蛋名命名，旁边写出它包含的单元（连续编号压缩成区间），层级写在悬停提示中；其余行显示绘制它的表示（如 `Surf 3`）与原子数。每行还会写出该片自己的探针半径，并按蛋的层级分组（组头可折叠本组行，不影响实际绘制）。这些行既是勾选表也是选择器：悬停会高亮该片覆盖的原子，点击会选中它们，双击或右键则单独隔离该片，并有 **Unsolo** 按钮恢复其余曲面片。存在多个 `eggFile*` 候选时，会按与曲面片的匹配数自动选择最合适的一份（并列时取排序最前的一个），不弹出选择框。列表在打开文件时默认收起，点视图右侧的曲面片图标才展开。
- **`source` 引用链** — TCL 脚本里的 `source colors.tcl` 会被跟随：被引用的文件先读入并拼接，再解析整个脚本；路径先按主脚本所在目录、再按引用它的文件所在目录解析，深度上限为 8，带环检测，找不到或读不了的文件会给出警告。含 Tcl 变量或命令替换的路径会被报告为未求值，而不是被当作字面路径去查找。
- **裸 PDB 可视化** — 没有头部记录、把原子序号写进残基号字段（单一链）且 61–66 列非常量的坐标文件，会按该列标量自动上色，范围显示在状态栏。保留真实残基编号的 PDB（包括转换工具写出、带真实 B 因子的文件）仍按元素上色。**Color by Beta** 可切换着色；常量列不着色。
- **背景** — 脚本的白色背景有意不套用，查看器保留自己的主题背景。其余情况下 `color Display Background` 接受参考调色板全部 33 个名称，也接受调色板编号、`#rrggbb` 与三个 RGB 数值——`gray` 是参考渲染器的灰（`#595959`），而不是旧版七名表里自造的 CSS 灰——写在后面的 `color change rgb` 同样会重新上色。`color scale method RGB` 与 `BGR` 会作用在 `Beta` 色带上；`RYB`、`HSV` 会在面板中说明未实现，而不是按已生效去绘制。
- **命令输入框** — `Ctrl+Alt+V` 或视图右侧的终端图标会打开一个小命令行，它接受参考渲染器自己的语法，因此无需修改文件就能让查看器做出脚本没有写明的事情：`mol representation CPK 1.0 0.3`、`mol color ColorID 4`、`mol selection protein`、`mol material Glass`、`mol addrep`、`mol modstyle 0 top VDW`、`mol showrep 1 top off`、`mol delrep 0 top`、`display projection orthographic`、`display depthcueing on`、`display style CPK`、`color Display Background white`、`axes location off`、`scale by 1.5`、`rotate y by 45`、`translate by 0.5 0`、`reset view`、`frame 12`、`mol 2`、`mol delete 2`、`select element C and z > 0`、`color Beta`、`color Occupancy` 以及 `help`。读者需要打开的四样东西——命令框、表示列表、曲面列表，以及球径与曲面缩放卡片——都是视图右侧一列小图标，而不是工具栏按钮，因此不会和编辑模式争抢工具栏那一行；点击图标打开它自己的对话框，再点一次收起；表示列表、曲面列表与球径缩放卡片在打开文件时默认收起，所以文件打开时看到的是结构本身。命令框只在 `.tcl` 可视化脚本上提供，因为它的 `mol …` 命令针对的是脚本声明的表示；普通结构文件没有这些，所以既不显示图标也不响应快捷键。这个框就是一个终端：记录在单行 `>` 提示符上方逐条增长，提示符留在光标所在的底部，框本身足够大，可以完整输入一条选择表达式、读完一份 `help` 列表，而不必一行一行滚动。每一行都会在该记录里得到一句回答，并立即生效。`Tab` 补全，方向键在补全列表与 100 行历史之间走动，`Esc` 先退出列表再退出输入框，点击日志中的某一行可把该命令放回输入框。命令就是参考渲染器的命令，所以在这里敲的一行与写在 `.tcl` 脚本里的同一行含义完全一致：表示（representation）命令由脚本读取器所用的同一个解析器解析，`select` 则按屏幕上真正的原子解析，使用同一套选择语法，因此编辑过的结构选中的是真正存在的原子。`help` 由扩展宿主实际拒绝用的那张表生成，所以输入框永远不会提供查看器不接受
的命令。宿主不认识的命令、越界的数值、分子没有的表示编号，以及对结构文件使用表示命令，都会给出原因，而不是被忽略或只执行一半。`mol delete <n>`（或 `mol delete top`）会把一个分子从场景中移除，此后每条命令使用的编号就是选择器当下显示的编号；`mol delete all` 与删除最后一个分子都会被拒绝，因为命令框无法重新载入结构，而空场景没有任何东西可画。删除与命令框的其他命令一样只是视图状态：另存为写的仍是屏幕上的结构，重新打开脚本仍会显示它创建的全部分子。

脚本也可以作为**结构对比**的一侧，并按脚本的颜色显示。

#### 支持的文件格式

| 格式 | 扩展名 | 读取内容 |
|------|--------|----------|
| Gaussian input | `.gjf` `.gjf03` `.gjf09` `.gjf16` `.com` | Link 0、route、标题、电荷/多重度、坐标、connect 段、固定原子写法；多行 route 在另存时完整保留，缺少电荷/多重度行时会提示而不是吞掉第一个原子；多片段电荷行按总电荷求和（`0,1` 这种逗号写法也接受）；Z-matrix（内坐标）输入会被识别并提示，而不是把参考序号当坐标画出来；多任务 `--Link1--` 文件会提示只显示第一个结构；芳香键在 connect 段按真实键级 `1.5` 写出 |
| XYZ | `.xyz` | 标准 XYZ；多帧轨迹（含 ORCA `_trj.xyz`）支持帧导航，每帧都带能量时显示收敛信息；被截断的末帧会被丢弃，原子块少于声明数量时会警告 |
| MOL2 | `.mol2` | ATOM 与 BOND 段、芳香 `ar` 键；类型列是 SYBYL 类型，只有真实元素符号才会变成元素（`C.3` → `C`、`Du` → 占位点），`LP`、`Any`、`Het`、`Hal` 这类伪原子会被报告而不是当成元素画出来 |
| MDL Mol | `.mol` | V2000 与 V3000 CTfile：三行头部（只写了标题的旧文件也能读）、定宽或空格分隔的原子/键表、芳香键类型、`*`/`LP`/查询原子按哑点处理 |
| Gaussian 日志 | `.log` | 优化轨迹、SCF 能量、收敛、柔性扫描与 IRC 路径、谐振频率、布居分析给出的逐原子电荷、最后一个 SCF 的轨道本征值、溶剂化模型描述的空腔，以及任务摘要；作业回显的文件头（`%nproc`/`%nprocshared`、`%mem`、检查点文件名、route 卡片）会被另存为 GJF 时继承；xtb 轨迹会自动识别；`external=` 外部程序重复打印超过正常数量的同一行时，读取器会跳到该重复段的末尾再继续，重复的进度行既不拖慢打开，也不会吞掉其后的内容 |
| Gaussian 格式化检查点 | `.fchk` `.fch` | 原子、名称以 *charges* 结尾的逐原子布居、轨道能量与占据、收缩基组、PCM 空腔球、能量与 RMS 力。文件是流式读取的，850 MB 也不会先变成一个字符串：轨道系数块按行数跳过，画某个轨道时再按连续区间读回。直接打开、Import、结构 Diff 与 VMD 场景共用这一流式读取；有不可读槽位的电荷表按部分数据（`n/total`）显示，而不是整张丢弃 |
| ORCA 输入 | `.inp` | `* xyz … *` 与 `* xyzfile`（打开其指向的外部 XYZ）、`%coords` 块（含块内自己的 `Charge`/`Mult`）、Bohr/Å 单位 |
| ORCA 输出 | `.out` | Å 或 a.u. 的笛卡尔坐标、每个循环与最终几何、电荷/多重度、收敛容差、频率/IR、route 行；多作业文件保留每个作业的几何与电荷，而收敛序列、route 卡片与简正模式取自各自所属的作业；按内容识别格式 |
| Turbomole | `.coord` | `$coord`（Bohr → Å；`$coord angs` 保持 Å）、`$chrg`、`$spin`/`$mult` |
| PDB | `.pdb` `.ent` | ATOM/HETATM、元素（元素列，或按原子名列位判定，蛋白 `CA` 不会被当成钙）、占据率、B 因子标量、替代构象只保留每个位点占有率最高的那一份、NMR 或多模型沉积按模型 1 显示、CONECT（重复序号表示多重键）、`SSBOND` 二硫键并入感知结果、链断处重新编号的序号按各自原子保留，以及按 `CRYST1` 固定列读出的晶胞（列位被压掉时改按数字词元读取，末尾的 Z 与符号自带的数字会被区分开；零晶胞与 1 Å 占位晶胞会被拒绝）——有晶胞即按晶体打开，周期键、超胞与晶胞编辑可用；文件声明的空间群只作显示，不会套用到坐标上；每条记录写明的原子名、残基名与序号、链、段名与 B 因子标量会随晶胞位点一起保留，晶体 PDB 因此可以像没有 `CRYST1` 的同一文件那样按残基/链选择，并按该标量着色 |
| MOPAC | `.mop` `.mopac` `.dat` `.out` `.log` | 输入：Å 笛卡尔坐标（每个坐标后的 0/1 优化标记按标记读取，不再当作单位；裸 `C x y z` 行也接受）、内坐标会被明确报告而不是误读、CHARGE 与 MS。输出：最后的 `CARTESIAN COORDINATES` 表（含序号列），按内容识别 |
| xtb | `.log` `.out` `.xyz` `.trj` | 优化轨迹（`xtbopt.log`/`xtb.trj`）支持帧导航与梯度范数；运行日志中的 `final structure:` 块作为最终几何读取 |
| VMD TCL | `.tcl` | 显示配方：分子、表示（附逐表示显示/隐藏列表）、颜色（附标量配色图例）、选择、曲面（附逐片显示/隐藏列表）、轨迹与 egg 元数据；`mol new` 的 `type`/`first`/`last`/`step`/`filebonds`/`autobonds` 都会生效 |
| CIF | `.cif` | 晶胞、空间群与对称操作、分数/笛卡尔位点、占据率（`?` 保持未知，占据率为 0 的位点不保留）、不对称单元、`_geom_bond`，以及元素取自类型列——文件没有该列时按标签列自身的命名方式判断（`CU1` 是铜，蛋白的 `CA` 是碳）；支持 CIF 1.1、1.2 与 2 标签 |
| VASP POSCAR | `.vasp` `POSCAR` `CONTCAR` | 缩放因子（负值表示目标体积）、晶格、元素数量（与元素数不符的计数行会被对齐处理，而不会被当成坐标行）、选择性动力学、占据率（空位的 0 也保留）、Direct/Cartesian；含多帧的文件按第一帧显示并给出提示 |
| Gaussian Cube | `.cube` | 体素矢量与原子、由头部 `NATOMS` 符号决定 Bohr/Å、网格必须给出三个正整数体素计数并张成体积才作为晶胞（否则改用原子包围盒）、头部 origin 参与定位（子网格的原子落在所画晶胞内）；截断的原子表会给出警告，不再把网格数据读成原子 |
| VESTA | `.vesta` | CELLP、STRUC、GROUP 与 SYMOP；对称展开与占据率，逻辑与 CIF 一致，并记录对称操作的来源；`GROUP` 名称会先与内置空间群表核对再报告；两个不同位点被折到一起时会按此报告 |
| ABACUS | `.stru` `STRU` `STRU_MD_*` `.md_dump` `INPUT` | ATOMIC_SPECIES/MASS、LATTICE_CONSTANT（默认 Bohr）、Direct/Cartesian 坐标（模式属于各自那一节 `ATOMIC_POSITIONS`）、约束标记；`INPUT` 打开其 `stru_file`（缺省 `STRU`）；SCF 日志取最后一张**完整**坐标表，`MD_dump` 的每个 `MDSTEP` 都是一帧 |
| ABINIT | `.abi` `.abo` | `acell`/`rprim`（默认 Bohr 或 `angstrom`）、`znucl`/`typat`（支持 `N*value` 重复，`znucl` 未列出的类型显示为 `X`）、`xred`/`xcart`/`xangst`（每个 dataset 继承前一个的几何）、`xyzfile`（外部 XYZ）与 `include`；收敛后的输出几何，其末尾笛卡尔表的表头后即使有空行或分隔线也能读入 |
| CP2K | `.inp` `.out` | `&CELL` 的全部写法——`ABC` + `ALPHA_BETA_GAMMA`、`A`/`B`/`C` 矢量、每条边一个长度、以及单个数值的立方简写——`UNIT` 缩放、`MULTIPLE_UNIT_CELL` 重复（`SCALED &COORD` 仍按写出的那个晶胞取分数）；`&COORD` 笛卡尔/缩放坐标、`&KIND`、`COORD_FILE_NAME`（XYZ/PDB/CP2K，取最后一个）、`@INCLUDE`/`@SET`/`@IF`/`@IFDEF`；输出几何，打印多张坐标表时每张一帧；只声明部分周期方向的 `PERIODIC`（XY、XZ、YZ 或位掩码 3/5/6）会按分子显示，并注明被丢弃的方向，因为查看器绘制的是完整的三维晶胞 |
| Quantum ESPRESSO | `.in` `.pwi` `.pwo` | `ibrav` + `celldm` 或 `CELL_PARAMETERS`、`ATOMIC_POSITIONS` 的 crystal/alat/bohr/angstrom，卡片自带的 `(alat= …)` 按 QE 的读法处理——只当单位，不当数值：缩放取 `&SYSTEM` 的 `celldm`/`alat`，仅当文件完全没写晶格参数时才使用该数值；单斜晶胞的角度取 `latgen.f90` 实际读取的 `celldm`，缺角度或缺晶格参数都会明确提示；输出中的最终晶胞与几何，并按 `ATOMIC_POSITIONS` 块逐块成帧（每帧用它上方打印的晶胞） |
| LAMMPS | `.lmp` `.lammps` `.data` `.lammpstrj` `.dump` `data` | 数据文件盒与倾斜、`Masses`/`mass`/`dump_modify element` 类型名（`units lj` 下约化质量不用于命名元素，`dump_modify element` 优先）、atomic/charge/full/molecular/sphere/ellipsoid/body/dipole 样式（样式名取自 `Atoms # …` 头部或输入脚本，两者都没写时由文件自身的类型列判定），以及 `Bonds` 段（文件的连通性；头部写 `# order` 时还读入键级；最小镜像平移由晶胞反算）；多帧 dump 以帧浏览打开并携带每帧三斜盒（restricted 或 general `abc origin`），单帧仍按周期晶体显示；没有 `type` 列的 dump 读作占位元素而不是类型 1，帧间共享的原子数取多数块声明的值；输入脚本（`read_data`、`include`、`variable`）会打开它指向的结构，裸 `data` 文件也可单独打开 |
| GROMACS 轨迹 | `.xtc` `.trr` | 按魔数识别的二进制 XTC/TRR：XTC 整数压缩坐标、TRR 坐标块、nm → Å、每帧盒子；元素、颜色与键来自同名 `.gro`/`.pdb`（或唯一原子数匹配） |
| DCD 轨迹 | `.dcd` | CHARMM/NAMD/LAMMPS DCD，支持 4/8 字节 Fortran 记录、两种字节序、固定原子与晶胞记录；帧布局由记录本身判定，因此每帧写出晶胞的 version-0（LAMMPS）文件也能正确读出坐标；逐帧坐标与盒子，拓扑取 `.gro`/`.pdb`/`.xyz`/`.data`。不是 XTC/TRR/DCD 的二进制 `.trj` 会明确提示为不支持的二进制轨迹，而不再被当成文本解码 |
| GROMACS | `.gro` | nm → Å、按 GROMACS 顺序排列的九值三斜盒；坐标取序号之后的三个数，因此 `-ndec 6`、超出字段宽度的数值以及 `mdrun` 追加的三列速度都能正确读入；原子名按残基/原子名规则判定（蛋白 `CA`/`HG` 保持 C/H，离子残基保留金属，含 CHARMM 的三字母离子 `SOD`/`CLA`/`CAL`/`POT`）；零盒按分子处理 |
| Extended XYZ / GPUMD | `.xyz` `.extxyz` | 注释行的 `Lattice=`、`Properties=` 与 `pbc=`，按列名解析属性布局，容忍 BOM 与前导空行，`Lattice` 九个分量全部是数字时才建晶胞；多帧文件按 dump 的方式提供帧浏览（每帧自带晶胞），读不出的原子行会统计并报告而不是静默丢弃；部分周期 `pbc`（如 `T F F`）会给出提示并按分子显示，而不是当成完整三维晶胞 |
| DeepMD / DP-GEN | `coord.raw` `coord.npy` | `type.raw`/`type_map.raw` 类型、`box.raw`/`box.npy` 晶胞、空 `nopbc`；单帧 `(natoms, 3)` 的 `coord.npy` 即使没有 `type.raw` 也按一帧读取（box 的行数用于与 `(frames, 3)` 区分）；显示第一帧，并报告 type_map 未列出的类型索引 |
| PySCF | `.out` `.log` | `[INPUT]` 与 `New geometry` 块、Bohr 单位的周期晶格矢量、最终几何 |
| Molden | `.molden` | `[Atoms]` 表及其 AU/Å 单位头 |
| VASP XDATCAR / OUTCAR / vasprun.xml | `.xdatcar` `.outcar` `vasprun.xml` | MD 构型（显示第一帧）、最终几何、晶胞与能量 |

输出文件按内容而不是仅按后缀分派：Quantum ESPRESSO、CP2K、ABINIT、PySCF、ABACUS、MOPAC 与 xtb 保存为 `.out`/`.log` 的输出、VASP 的 `OUTCAR`/`vasprun.xml`/`XDATCAR`、LAMMPS dump 与 ABACUS `MD_dump` 即使改名也能直接打开。改名为输入后缀（`.in`、`.inp`）的输出同样如此：CP2K 输出不会被当成它自己回显的输入，命名为 `.dat` 的 LAMMPS 数据文件也不会被当成 MOPAC 输入。二进制轨迹同样按内容识别（XTC/TRR 魔数与 DCD 的 `CORD` 记录），因此 `.xtc`、`.trr`、`.dcd` 无论改成什么名字都能打开，这些后缀也已加入编辑器选择器、两处右键菜单与打开对话框；xTB 的文本轨迹 `xtb.trj` 同样完成注册。若识别出的输出不含坐标（GROMACS/LAMMPS 日志、DP-GEN 的 `model_devi.out`、GPUMD 的 `run.in`），画布会明确说明，并指出真正保存结构的文件，而不是留下一个没有解释的空视图。

### 安装

#### 从 VSIX 安装（推荐）

1. 从 [Releases](https://github.com/Atreides-Jimmy/Molecular-Viewer-on-VScode/releases) 下载最新的 `.vsix` 文件。
2. 在 VS Code 或 Trae 中按 `Ctrl+Shift+P`。
3. 运行 `Extensions: Install from VSIX...` 并选择下载的文件。
4. 远程 SSH 用户请务必在**远程服务器上**安装该扩展（弹出提示时选择「Install on Remote」）。

#### 从源码构建

```bash
git clone https://github.com/Atreides-Jimmy/Molecular-Viewer-on-VScode.git
cd Molecular-Viewer-on-VScode
npm install
npm run compile
npx vsce package --no-dependencies
# 然后安装生成的 .vsix 文件
```

### 使用

#### 打开文件

1. 在资源管理器中右键点击受支持的文件，选择 **Molecular Viewer: Open 3D Viewer**。
2. 或按 `Ctrl+Shift+P` 打开命令面板，运行 `Molecular Viewer: Open 3D Viewer`。
3. 或双击受支持的文件，选择 **Molecular 3D Viewer** 作为编辑器。

打开较大的文件时会显示整数百分比的可取消进度条（读取按字节、解析按行，消息里也带百分比）；点通知里的 **Cancel** 或关闭标签即可停止。优化日志从 256 KiB 起显示，其它结构从 4 MiB 起显示。

#### 导入结构

1. 在工具栏点击 **Import Structure**（View 模式；晶体结构与 Diff 模式下不可用）。
2. 输入副本数量（1–50），并选择 **From File** 或 **From SMILES**。SMILES 输入会边输入边校验，显示解析器的错误信息，并使用与生成阶段相同的原子数上限；按 Enter 构建 3D 结构。
3. 若请求会超过 20,000 个新增原子，会自动减少份数并给出提示。单份结构本身就超过该上限时不会裁剪（裁剪会丢掉原子），而是按一份完整导入并在提示中说明；更多副本仍会减为一份。
4. 副本会放在已有结构旁边、互不重叠，并沿 +X 方向等距排开。整次导入是一步 Undo，Save As 会导出全部结构。幽灵原子在每一份副本中都保持为幽灵原子；导入部分沿用按导入文件自身（含其电荷）判定的连接关系，而不会用当前结构的电荷重新判定。

SMILES 支持有机子集以及分支、`%nn` 环闭合、芳香性、显式键、断开片段、同位素、电荷和四面体构型（`@`/`@@` 按 OpenSMILES 自身的手性约定——从第一个配体看向中心，其余三个配体逆时针为 `@`——以及 `@TH1`/`@AL1` 类写法；三角双锥与八面体类写法按类号蕴含的奇偶性接受）。写出的键符号按字面执行：两个芳香原子之间的 `-` 仍是单键；两个芳香原子之间的环间键无论 `-` 是否写出都按单键处理（联苯），因为芳香键必须落在环上；`$` 是 OpenSMILES 的四重键而不是单键。芳香环各自保持平面，但连接两个环的键不会被强行拉成共面；七元环与八元环按环自身所需的几何闭合而不是按杂化角，笼状碳（立方烷、金刚烷、扭烷）上的单个氢背离三个重原子、按正常 C–H 键长放置，同位素会写进分子式（`[13C]H4`、`C[2H]4`）并按该核素的质量计入分子量；未指定构型的双键默认为反式，构象由局部规则生成而非构象搜索；有机金属几何不做特殊处理。

#### 设为默认查看器

在 `settings.json` 中加入：

```json
{
  "workbench.editorAssociations": {
    "*.gjf": "molecularViewer.editor",
    "*.gjf03": "molecularViewer.editor",
    "*.gjf09": "molecularViewer.editor",
    "*.gjf16": "molecularViewer.editor",
    "*.com": "molecularViewer.editor",
    "*.xyz": "molecularViewer.editor",
    "*.mol": "molecularViewer.editor",
    "*.mol2": "molecularViewer.editor",
    "*.log": "molecularViewer.editor",
    "*.out": "molecularViewer.editor",
    "*.coord": "molecularViewer.editor",
    "*.inp": "molecularViewer.editor",
    "*.pdb": "molecularViewer.editor",
    "*.ent": "molecularViewer.editor",
    "*.mop": "molecularViewer.editor",
    "*.mopac": "molecularViewer.editor",
    "*.dat": "molecularViewer.editor",
    "*.tcl": "molecularViewer.editor",
    "*.cif": "molecularViewer.editor",
    "*.vasp": "molecularViewer.editor",
    "*.{POSCAR,CONTCAR,poscar,contcar}": "molecularViewer.editor",
    "*.cube": "molecularViewer.editor",
    "*.vesta": "molecularViewer.editor"
  }
}
```

该列表与查看器注册的扩展名一致；不需要用查看器打开的行可以删掉。

#### 操作与快捷键

| 操作 | 效果 |
|------|------|
| 左键拖拽 | 绕分子中心旋转（设过 Center 后绕所选支点旋转） |
| 滚轮 | 缩放 |
| 中键/右键拖拽 | 平移（抓取点锁定在光标下；Diff 模式下只平移抓到的那一半，叠合时平移整个视图） |
| 悬停原子 | 显示元素与坐标 |
| `C`（View 模式） | 切换中心选取；点击原子把它设为视图旋转的支点 |
| 方向键 | 旋转（←/→ 绕 Y 轴，↑/↓ 绕 X 轴）；开启 Auto Rotate 后按住方向键会加速自转 |
| `Esc` | 后退一步：取消对话框或框选、停止中心选取、从当前工具回到 View、或清除选择 |
| `Ctrl+Z` / `Cmd+Z` | 撤销（对话框或文本输入框获得焦点时不触发） |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` | 重做（对话框或文本输入框获得焦点时不触发） |
| `Ctrl+Alt+V` / `Cmd+Alt+V` | 在 `.tcl` 脚本上打开 VMD 命令输入框（视图右侧的终端图标作用相同） |
| `Ctrl+S` / `Cmd+S` | 保存——重写本次会话写出的文件；尚无文件时打开另存为；对话框已打开时再按一次按当前格式保存 |
| `Ctrl+A` / `Cmd+A` | 全选原子（Diff 模式下两侧全选） |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | 使用查看器剪贴板复制、剪切、粘贴片段 |
| `Delete` | 删除选区；没有选区时进入删除原子模式 |
| `,` / `.` | 上一帧 / 下一帧 |
| `Space` | 播放 / 停止帧序列（与工具栏的 ⏵ Play 相同） |
| `Home` / `End` | 第一帧 / 最后一帧 |
| `[` / `]` | 上一个 / 下一个 VMD 脚本创建的分子；在没有分子列表的文档上改为步进一帧 |
| ◀ ▶（分子选择器） | 在 VMD 脚本创建的多个分子之间切换；切换时保留视角（Reset View 可重新取景） |
| 分子标签（点击） | 打开分子列表：每个分子的文件名、原子数、帧数、表示数与首条警告 |
| Color by Beta | 切换 PDB 标量文件的逐原子着色 |
| Auto Rotate | 在 View 模式下切换甩动自转 |
| Projection（Perspective/Orthographic） | 相机的投影方式；脚本中的 `display projection` 决定初始值 |
| Depth cue | 把离相机最远的几何淡入背景，对应脚本的 `display depthcueing` |
| PNG | 把 3D 视图导出为 PNG（可选尺寸与背景） |
| Reset View | 恢复初始视图朝向 |

快捷键只在 3D 视图获得焦点时生效，不会占用编辑器的快捷键；文本输入框保留自己的按键。每个快捷键每按一次只执行一次——按住不放不会重复触发（方向键、`,`/`.`/`[`/`]` 与 Home/End 除外，它们按住就是要连续步进；空格键按住也只播放或停止一次）。当工具栏按钮或其他控件获得焦点时，空格键留给该控件——浏览器用它来按下控件。复制粘贴使用查看器自己的剪贴板，不会替换你在别处复制的文本。

#### 编辑流程

1. 点击工具栏按钮进入编辑模式（例如 **Bond Length**）。
2. 在 3D 视图中点击原子；选中的原子显示为黄色。
3. 对话框显示当前数值。
4. 选择哪些原子固定、哪些移动。
5. 用数值输入或滑块调节，3D 视图实时预览。
6. 点击 **OK** 确认，或 **Cancel** 还原。
7. 用 **Save As** 导出修改后的结构。写入前会按实际格式检查文件名：缺少扩展名时自动补上，扩展名与内容不符时会先询问，确认后才保存。

### 开发

```bash
npm install       # 安装依赖
npm run compile   # 编译 TypeScript
npm run watch     # 监听改动并编译
npm run lint      # 只做类型检查
npm run package   # 打包为 .vsix
```

扩展宿主代码在 `src/`（`extension.ts`、`parsers/`、`tools/`）。3D 页面由 `src/webview/page.ts` 组装，它把 `media/viewer.css`、`media/viewer.js` 与 `media/three.min.js` 内联到同一个 HTML 页面，文档数据通过 `window.__MV_HOST__` 传入；`src/webview/molecularViewer.ts` 只保留编辑器 provider 与文档处理，配套读取、轨迹加载与载荷构建分别在相邻模块中。

### 贡献

Fork 仓库，创建功能分支，提交改动，推送分支并发起 Pull Request。请保持改动聚焦，并说明改动内容。

### 更新日志

完整发布历史见 [CHANGELOG.md](CHANGELOG.md)。

### 许可证

[Mozilla Public License 2.0](LICENSE) — Copyright (c) 2025 Molecular Viewer Contributors。

MPL-2.0 是文件级 copyleft 许可证：可自由使用、修改和再分发，也可与闭源代码组合，但本项目中被修改的源文件在分发时必须继续以 MPL-2.0 授权并提供源码。2026-12-14 之前发布的版本仍适用其发布时的 MIT 条款。
