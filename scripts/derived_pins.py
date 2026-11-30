"""Pins for structures that Z-Anatomy does not model as their own object.

Each rule places a pin using geometry the atlas does contain (a tendon band on a muscle mesh,
the end of a vessel curve, the gap between two meshes). Nothing here invents a shape.

Blender axes: x is left (+) / right (-), y is posterior (+) / anterior (-), z is up.
"""
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ANTERIOR = Vector((0.0, -1.0, 0.0))
POSTERIOR = Vector((0.0, 1.0, 0.0))
# Looking down into the pelvis from above and in front, like a superior view of the pelvic floor.
INTO_PELVIS = Vector((0.0, -0.7, 0.7))
LEVATOR_ANI = [
    "Pubo-analis muscle.l",
    "Pubococcygeus muscle.r",
    "Pubococcygeus muscle.l",
    "Iliococcygeus muscle.r",
    "Iliococcygeus muscle.l",
]
SAPHENOUS_OPENING_BELOW_LIGAMENT_M = 0.03
FEMORAL_SHEATH_BELOW_LIGAMENT_M = 0.015

# Every object a rule reads. The exporter makes sure these are evaluated.
NEEDED = [
    "Rectus abdominis muscle.r",
    "External abdominal oblique muscle.r",
    "Internal abdominal oblique muscle.r",
    "Transversus abdominis muscle.r",
    "Umbilicus.r",
    "Body of sternum",
    "Xiphoid process",
    "Sciatic nerve.r",
    "Pubo-analis muscle.r",
    "External anal sphincter.r",
    "Urethra",
    "Rectus femoris muscle.r",
    "Patella.r",
    "Tibia.r",
    "Great saphenous vein.r",
    "Femoral artery.r",
    "Femoral vein.r",
    "Femoral nerve.r",
    "Saphenous nerve.r",
    "Vastus medialis muscle.r",
    "Inferior gluteal artery.r",
    "Piriformis muscle.r",
    "Sural communicating branch of common fibular nerve.r",
    "Common fibular nerve.r",
    "Adductor magnus.r",
    "Obturator nerve.r",
    "Obturator membrane.r",
]


def mesh_data(obj, depsgraph):
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    world = evaluated.matrix_world.copy()
    rotation = world.to_3x3()
    verts = []
    for vertex in mesh.vertices:
        verts.append(world @ vertex.co)
    faces = []
    for polygon in mesh.polygons:
        material = ""
        if len(mesh.materials) > 0 and mesh.materials[polygon.material_index] is not None:
            material = mesh.materials[polygon.material_index].name
        face = {
            "verts": tuple(polygon.vertices),
            "centre": world @ polygon.center,
            "normal": (rotation @ polygon.normal).normalized(),
            "material": material,
        }
        faces.append(face)
    evaluated.to_mesh_clear()
    return verts, faces


def bvh_of(verts, faces):
    polygons = []
    for face in faces:
        polygons.append(face["verts"])
    return BVHTree.FromPolygons(verts, polygons)


def spline_points(obj, index):
    spline = obj.data.splines[index]
    source = spline.bezier_points
    if len(source) == 0:
        source = spline.points
    points = []
    for point in source:
        points.append(obj.matrix_world @ point.co.to_3d())
    return points


def densify(points, steps):
    dense = []
    for i in range(len(points) - 1):
        for step in range(steps):
            t = step / steps
            dense.append(points[i].lerp(points[i + 1], t))
    dense.append(points[len(points) - 1])
    return dense


def middle_face(faces):
    # The face whose centre is closest to the average centre of the set.
    total = Vector((0.0, 0.0, 0.0))
    for face in faces:
        total = total + face["centre"]
    average = total / len(faces)
    best = faces[0]
    for face in faces:
        if (face["centre"] - average).length < (best["centre"] - average).length:
            best = face
    return best


def nearest_vertex(verts, point):
    best = verts[0]
    for vertex in verts:
        if (vertex - point).length < (best - point).length:
            best = vertex
    return best


def bounds(verts, axis):
    low = verts[0][axis]
    high = verts[0][axis]
    for vertex in verts:
        low = min(low, vertex[axis])
        high = max(high, vertex[axis])
    return low, high


def pin(anchor, direction, on, floating, keep=None):
    # "keep" lists further models that must stay visible for the pin to make sense.
    names = [on]
    if keep is not None:
        names.extend(keep)
    return {"anchor": anchor, "direction": direction.normalized(), "on": on, "floating": floating, "keep": names}


def compute(objects, depsgraph):
    pins = {}

    # ---- anterior abdominal wall ------------------------------------------
    rectus_verts, rectus_faces = mesh_data(objects["Rectus abdominis muscle.r"], depsgraph)
    rectus_bvh = bvh_of(rectus_verts, rectus_faces)
    umbilicus_verts, umbilicus_faces = mesh_data(objects["Umbilicus.r"], depsgraph)
    umbilicus_low, umbilicus_high = bounds(umbilicus_verts, 2)
    umbilicus_z = (umbilicus_low + umbilicus_high) / 2

    # Tendinous intersections are modelled as bands of tendon material across the muscle.
    # Use the first band above the umbilicus.
    band_faces = []
    for face in rectus_faces:
        height = face["centre"].z
        if face["material"].startswith("Tendon") and face["normal"].y < -0.3:
            if height > umbilicus_z + 0.02 and height < umbilicus_z + 0.08:
                band_faces.append(face)
    band = middle_face(band_faces)
    pins["tendinous_intersection"] = pin(band["centre"], ANTERIOR, "Rectus abdominis muscle.r", False)

    # A level between two intersections, where the wall layers are probed.
    level = umbilicus_z + 0.012
    slice_verts = []
    for vertex in rectus_verts:
        if abs(vertex.z - level) < 0.006:
            slice_verts.append(vertex)
    lateral_x, medial_x = bounds(slice_verts, 0)
    lateral_edge = slice_verts[0]
    for vertex in slice_verts:
        if vertex.x < lateral_edge.x:
            lateral_edge = vertex
    pins["linea_semilunaris"] = pin(lateral_edge, Vector((-0.5, -0.85, 0.0)), "Rectus abdominis muscle.r", False)

    middle_x = (lateral_x + medial_x) / 2
    front_origin = Vector((middle_x, -0.5, level))
    rectus_front = rectus_bvh.ray_cast(front_origin, POSTERIOR)[0]

    # In front of rectus the external oblique is aponeurosis, and that sheet is the anterior sheath.
    eo_verts, eo_faces = mesh_data(objects["External abdominal oblique muscle.r"], depsgraph)
    eo_hit = bvh_of(eo_verts, eo_faces).ray_cast(front_origin, POSTERIOR)[0]
    if eo_hit is not None and rectus_front is not None and eo_hit.y < rectus_front.y:
        pins["external_oblique_aponeurosis"] = pin(eo_hit, ANTERIOR, "External abdominal oblique muscle.r", False)

    io_verts, io_faces = mesh_data(objects["Internal abdominal oblique muscle.r"], depsgraph)
    io_origin = Vector((lateral_x + 0.015, -0.5, level))
    io_hit = bvh_of(io_verts, io_faces).ray_cast(io_origin, POSTERIOR)[0]
    if io_hit is not None:
        pins["internal_oblique_aponeurosis"] = pin(io_hit, ANTERIOR, "Internal abdominal oblique muscle.r", False)

    # The internal oblique model splits into a sheet in front of rectus and a sheet behind it.
    io_bvh = bvh_of(io_verts, io_faces)
    rectus_back = None
    if rectus_front is not None:
        rectus_back = rectus_bvh.ray_cast(rectus_front + POSTERIOR * 0.0005, POSTERIOR)[0]
    start = front_origin.copy()
    for attempt in range(8):
        hit = io_bvh.ray_cast(start, POSTERIOR)[0]
        if hit is None or rectus_front is None or rectus_back is None:
            break
        if hit.y < rectus_front.y and "internal_oblique_anterior_lamina" not in pins:
            pins["internal_oblique_anterior_lamina"] = pin(hit, ANTERIOR, "Internal abdominal oblique muscle.r", False)
        if hit.y > rectus_back.y and "internal_oblique_posterior_lamina" not in pins:
            pins["internal_oblique_posterior_lamina"] = pin(hit, ANTERIOR, "Internal abdominal oblique muscle.r", False)
        start = hit + POSTERIOR * 0.0005

    # Behind rectus, above the arcuate line, the transversus aponeurosis forms the posterior sheath.
    ta_verts, ta_faces = mesh_data(objects["Transversus abdominis muscle.r"], depsgraph)
    ta_hit = bvh_of(ta_verts, ta_faces).ray_cast(front_origin, POSTERIOR)[0]
    if ta_hit is not None and rectus_front is not None and ta_hit.y > rectus_front.y + 0.003:
        pins["transversus_aponeurosis"] = pin(ta_hit, ANTERIOR, "Transversus abdominis muscle.r", False)

    # Arcuate line: one third of the way from the umbilicus down to the pubic crest, where rectus ends.
    rectus_low, rectus_high = bounds(rectus_verts, 2)
    arcuate_z = umbilicus_z - (umbilicus_z - rectus_low) / 3
    arcuate_slice = []
    for vertex in rectus_verts:
        if abs(vertex.z - arcuate_z) < 0.006:
            arcuate_slice.append(vertex)
    arcuate_lateral, arcuate_medial = bounds(arcuate_slice, 0)
    arcuate_origin = Vector(((arcuate_lateral + arcuate_medial) / 2, -0.5, arcuate_z))
    arcuate_front = rectus_bvh.ray_cast(arcuate_origin, POSTERIOR)[0]
    arcuate_hit = bvh_of(ta_verts, ta_faces).ray_cast(arcuate_origin, POSTERIOR)[0]
    if arcuate_hit is not None and arcuate_front is not None and arcuate_hit.y > arcuate_front.y + 0.003:
        pins["arcuate_line"] = pin(arcuate_hit, ANTERIOR, "Transversus abdominis muscle.r", False)

    # ---- xiphisternal joint: where the two sternal meshes meet -------------
    body_verts, body_faces = mesh_data(objects["Body of sternum"], depsgraph)
    xiphoid_verts, xiphoid_faces = mesh_data(objects["Xiphoid process"], depsgraph)
    body_low, body_high = bounds(body_verts, 2)
    seam = []
    for vertex in xiphoid_verts:
        if abs(vertex.z - body_low) < 0.004:
            seam.append(vertex)
    if len(seam) == 0:
        seam = [nearest_vertex(xiphoid_verts, Vector((0.0, -0.1, body_low)))]
    front = seam[0]
    for vertex in seam:
        if vertex.y < front.y:
            front = vertex
    pins["xiphisternal_joint"] = pin(front, ANTERIOR, "Body of sternum", False)

    # ---- sacral plexus roots, modelled as splines of the sciatic nerve ------
    sciatic = objects["Sciatic nerve.r"]
    sciatic_verts, sciatic_faces = mesh_data(sciatic, depsgraph)
    main_root = densify(spline_points(sciatic, 0), 20)
    s1_root = spline_points(sciatic, 1)
    junction_z = s1_root[len(s1_root) - 1].z
    trunk_z = (main_root[0].z + junction_z) / 2
    trunk_point = main_root[0]
    for point in main_root:
        if point.z >= junction_z and abs(point.z - trunk_z) < abs(trunk_point.z - trunk_z):
            trunk_point = point
    pelvic_view = Vector((0.6, -0.75, 0.25))
    pins["lumbosacral_trunk"] = pin(nearest_vertex(sciatic_verts, trunk_point), pelvic_view, "Sciatic nerve.r", False)
    s1_dense = densify(s1_root, 20)
    s1_middle = s1_dense[len(s1_dense) // 2]
    pins["sacral_anterior_rami"] = pin(nearest_vertex(sciatic_verts, s1_middle), pelvic_view, "Sciatic nerve.r", False)

    # ---- openings of levator ani -------------------------------------------
    sling_verts, sling_faces = mesh_data(objects["Pubo-analis muscle.r"], depsgraph)
    sphincter_verts, sphincter_faces = mesh_data(objects["External anal sphincter.r"], depsgraph)
    sphincter_back, sphincter_front = bounds(sphincter_verts, 1)
    anal_y = (sphincter_back + sphincter_front) / 2
    total_z = 0.0
    count = 0
    for vertex in sling_verts:
        if abs(vertex.y - anal_y) < 0.012:
            total_z = total_z + vertex.z
            count = count + 1
    sling_low, sling_high = bounds(sling_verts, 2)
    floor_z = (sling_low + sling_high) / 2
    if count > 0:
        floor_z = total_z / count
    pins["rectal_hiatus"] = pin(Vector((0.0, anal_y, floor_z)), INTO_PELVIS, "Pubo-analis muscle.r", True, LEVATOR_ANI)

    urethra = objects["Urethra"]
    urethra_points = []
    for index in range(len(urethra.data.splines)):
        urethra_points.extend(densify(spline_points(urethra, index), 20))
    crossing = urethra_points[0]
    for point in urethra_points:
        if abs(point.z - floor_z) < abs(crossing.z - floor_z):
            crossing = point
    pins["urogenital_hiatus"] = pin(Vector((0.0, crossing.y, floor_z)), INTO_PELVIS, "Pubo-analis muscle.r", True, LEVATOR_ANI)

    # ---- quadriceps tendon and patellar ligament: tendon faces of rectus femoris
    femoris_verts, femoris_faces = mesh_data(objects["Rectus femoris muscle.r"], depsgraph)
    patella_verts, patella_faces = mesh_data(objects["Patella.r"], depsgraph)
    patella_low, patella_high = bounds(patella_verts, 2)
    above_patella = []
    below_patella = []
    for face in femoris_faces:
        if not face["material"].startswith("Tendon") or face["normal"].y > -0.3:
            continue
        height = face["centre"].z
        if height > patella_high + 0.012 and height < patella_high + 0.04:
            above_patella.append(face)
        if height < patella_low - 0.006 and height > patella_low - 0.022:
            below_patella.append(face)
    if len(above_patella) > 0:
        pins["quadriceps_tendon"] = pin(middle_face(above_patella)["centre"], ANTERIOR, "Rectus femoris muscle.r", False)
    if len(below_patella) > 0:
        pins["patellar_ligament"] = pin(middle_face(below_patella)["centre"], ANTERIOR, "Rectus femoris muscle.r", False)

    # ---- vessel landmarks ---------------------------------------------------
    # The vein model runs up to the inguinal ligament; the opening lies about 3 cm below it.
    saphenous = densify(spline_points(objects["Great saphenous vein.r"], 0), 20)
    travelled = 0.0
    index = len(saphenous) - 1
    while index > 0 and travelled < SAPHENOUS_OPENING_BELOW_LIGAMENT_M:
        travelled = travelled + (saphenous[index] - saphenous[index - 1]).length
        index = index - 1
    pins["saphenous_opening"] = pin(saphenous[index], ANTERIOR, "Great saphenous vein.r", True, ["Femoral vein.r"])
    femoral = spline_points(objects["Femoral artery.r"], 0)
    vessels = ["Femoral artery.r", "Popliteal artery.r"]
    pins["adductor_hiatus"] = pin(femoral[len(femoral) - 1], Vector((0.7, 0.7, 0.0)), "Adductor magnus.r", True, vessels)

    # Femoral sheath: around the artery and vein just below the inguinal ligament, where the artery model starts.
    artery = densify(femoral, 20)
    travelled = 0.0
    index = 0
    while index < len(artery) - 1 and travelled < FEMORAL_SHEATH_BELOW_LIGAMENT_M:
        travelled = travelled + (artery[index + 1] - artery[index]).length
        index = index + 1
    vein = densify(spline_points(objects["Femoral vein.r"], 0), 20)
    beside = nearest_vertex(vein, artery[index])
    pins["femoral_sheath"] = pin((artery[index] + beside) / 2, ANTERIOR, "Femoral artery.r", True, ["Femoral vein.r"])

    # ---- nerve to vastus medialis: the femoral nerve model's long branch into that muscle
    femoral_nerve = objects["Femoral nerve.r"]
    nerve_verts, nerve_faces = mesh_data(femoral_nerve, depsgraph)
    long_branch = densify(spline_points(femoral_nerve, 0), 20)
    medialis_verts, medialis_faces = mesh_data(objects["Vastus medialis muscle.r"], depsgraph)
    ends_in_muscle = bvh_of(medialis_verts, medialis_faces).find_nearest(long_branch[len(long_branch) - 1])[3] < 0.005
    saphenous_start = spline_points(objects["Saphenous nerve.r"], 0)[0]
    below_branching = []
    for point in long_branch:
        if point.z < saphenous_start.z - 0.02:
            below_branching.append(point)
    if ends_in_muscle and len(below_branching) > 0:
        along = below_branching[(len(below_branching) * 6) // 10]
        medial_front = Vector((0.5, -0.85, 0.0))
        pins["nerve_to_vastus_medialis"] = pin(nearest_vertex(nerve_verts, along), medial_front, "Femoral nerve.r", False, ["Vastus medialis muscle.r"])

    # ---- inferior gluteal nerve: leaves below piriformis with the inferior gluteal artery
    gluteal_artery = densify(spline_points(objects["Inferior gluteal artery.r"], 0), 20)
    piriformis_verts, piriformis_faces = mesh_data(objects["Piriformis muscle.r"], depsgraph)
    piriformis_low, piriformis_high = bounds(piriformis_verts, 2)
    exit_point = gluteal_artery[len(gluteal_artery) - 1]
    for point in gluteal_artery:
        if point.z <= piriformis_low + 0.005:
            exit_point = point
            break
    companions = ["Piriformis muscle.r", "Sciatic nerve.r"]
    pins["inferior_gluteal_nerve"] = pin(exit_point, POSTERIOR, "Inferior gluteal artery.r", True, companions)

    # ---- lateral sural cutaneous nerve: leaves the common fibular nerve with the communicating branch
    communicating = densify(spline_points(objects["Sural communicating branch of common fibular nerve.r"], 0), 20)
    travelled = 0.0
    index = 0
    while index < len(communicating) - 1 and travelled < 0.005:
        travelled = travelled + (communicating[index + 1] - communicating[index]).length
        index = index + 1
    back_lateral = Vector((-0.6, 0.8, 0.0))
    stem = "Sural communicating branch of common fibular nerve.r"
    pins["lateral_sural_nerve"] = pin(communicating[index], back_lateral, stem, True, ["Common fibular nerve.r"])

    # ---- the two parts of adductor magnus -----------------------------------
    magnus_verts, magnus_faces = mesh_data(objects["Adductor magnus.r"], depsgraph)
    magnus_low, magnus_high = bounds(magnus_verts, 2)
    span = magnus_high - magnus_low
    upper_faces = []
    lowest_faces = []
    for face in magnus_faces:
        share = (face["centre"].z - magnus_low) / span
        if face["normal"].y > 0.3 and face["material"].startswith("Adductor") and share > 0.55 and share < 0.75:
            upper_faces.append(face)
        if share > 0.04 and share < 0.16:
            lowest_faces.append(face)
    if len(upper_faces) > 0:
        pins["adductor_part"] = pin(middle_face(upper_faces)["centre"], POSTERIOR, "Adductor magnus.r", False)
    if len(lowest_faces) > 0:
        lowest = middle_face(lowest_faces)
        pins["hamstring_part"] = pin(lowest["centre"], Vector((0.8, 0.6, 0.0)), "Adductor magnus.r", False)

    # ---- obturator canal: where the nerve passes the membrane ---------------
    nerve = densify(spline_points(objects["Obturator nerve.r"], 1), 20)
    membrane_verts, membrane_faces = mesh_data(objects["Obturator membrane.r"], depsgraph)
    membrane_bvh = bvh_of(membrane_verts, membrane_faces)
    canal = nerve[0]
    canal_gap = 10.0
    for point in nerve:
        gap = membrane_bvh.find_nearest(point)[3]
        if gap < canal_gap:
            canal_gap = gap
            canal = point
    contents = ["Obturator nerve.r", "Obturator artery.r"]
    pins["obturator_canal"] = pin(canal, Vector((0.9, -0.3, 0.3)), "Obturator membrane.r", True, contents)

    return pins
