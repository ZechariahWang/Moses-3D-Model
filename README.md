# KNES 259 bellringer prep

Interactive 3D practice for the Lab 8 to 10 structure lists (abdominal wall, pelvis, gluteal region, thigh, leg). Built with Next.js and Three.js on real anatomical models from the Z-Anatomy atlas.

## Run it

```
npm install
npm run dev
```

Then open http://localhost:3000. `npm test` runs the checks, `npm run lint` type-checks.

## Modes

- Explore: rotate, zoom, pick structures, fade or remove layers, peel the outer layer, isolate.
- Identify: a structure is pinned and dissected down to; type its name.
- Locate: given a name, click it on the model.
- Adaptive: weighted toward structures you miss and their look-alikes.
- Bellringer: timed stations, random angles, no hints, scored at the end.
- Right / Left: every mode runs on either limb. The left limb is the right one mirrored across the midline; the aorta and diaphragm stay put.
- Progress: mastery and accuracy per lab, exam scores, review list, full checklist, model audit. Saved in this browser only.

## Where the anatomy comes from

Nothing is hand-modelled. `scripts/export_zanatomy.py` runs in headless Blender against the Z-Anatomy file and exports only the structures on the lab lists (plus surrounding context) to `public/models/anatomy.glb`. Landmark pins are taken from Z-Anatomy's own labels and snapped to the bone surface.

To re-export, download `Z-Anatomy.zip` from https://github.com/Z-Anatomy/Models-of-human-anatomy, unzip it, and run:

```
blender -b --disable-autoexec --factory-startup Z-Anatomy/Startup.blend --python scripts/export_zanatomy.py -- data/syllabus.json public/models/anatomy.glb data/manifest.json
```

`data/syllabus.json` is the single list of structures: names, accepted answers, lab, examinable status, and which Z-Anatomy objects stand for each one.

## Audit

289 list entries, all shown in 3D. Two of them are shown in Explore only and never quizzed. The test suite fails if any entry lacks both a model and a stated reason, and about 200 anatomical relation checks (for example ASIS above AIIS, medial meniscus medial to lateral) guard against misplaced or swapped structures. The in-app Progress tab lists every approximation with its reason.

Kinds of placement, in decreasing order of trust:

- Atlas objects and atlas labels: most structures. Two atlas labels were wrong for this course and are corrected: the medial and lateral supracondylar line labels are swapped in Z-Anatomy, and its "Body of pubis" label marks the acetabular part.
- Atlas label points for regions: the abdominal cavity, greater pelvis, lesser pelvis, pelvic cavity and parietal peritoneum are floating pins at Z-Anatomy's own label positions.
- Pins placed by rule on other models (27 entries, see `scripts/derived_pins.py`): tendinous intersections, linea semilunaris, xiphisternal joint, the three aponeuroses, the internal oblique laminae, the rectus sheath layers and its arcuate line, lumbosacral trunk, sacral anterior rami, rectal and urogenital hiatus, nerve to vastus medialis, quadriceps tendon, patellar ligament, femoral sheath, saphenous opening, adductor hiatus, the two parts of adductor magnus, obturator canal. Each is marked approximate in the app. The aponeurosis, sheath and arcuate line pins are the weakest: the models do not mark where muscle ends and aponeurosis begins, and the arcuate line uses the textbook one-third rule. Puborectalis is shown as the atlas's pubo-analis sling.
- Explore only (2): the inferior gluteal nerve and the lateral sural cutaneous nerve are not modelled at all. Each has a pin where it leaves its parent structure, sitting on a neighbouring model (the inferior gluteal artery, the sural communicating branch), plus a labelled figure. They are left out of every quiz because the model under the pin is a different structure.

Figures in `public/gray`: Gray's Anatomy (1918) figs. 399, 400, 545 and 828, public domain; and "RobertSteele SuralNerve GraysMODified" by Robert Steele, CC BY-SA 4.0, from Wikimedia Commons.

The levator ani cards also show the two figures from the Lab 8 list. Those figures are not in this repository (`public/ref` is ignored). To recreate them, run `python -I scripts/extract_pdf_images.py "<Lab 8 pdf>" public/ref levator`, then rename the two files to `levator-superior.jpg` and `levator-inferior.jpg`.

Placements have not been checked by an anatomist. Verify them against the lab manual.

## Licence and attribution

The 3D models in `public/models` are derived from:

- "Z-Anatomy - The libre 3D atlas of anatomy", CC BY-SA 4.0, https://www.z-anatomy.com
- "BodyParts3D, The Database Center for Life Science", CC BY-SA 2.1 Japan

The derived model file is shared under CC BY-SA 4.0.
