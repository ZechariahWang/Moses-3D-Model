"""Export the syllabus structures from the Z-Anatomy blend file to a GLB plus a manifest.

Run headless:
  blender -b --disable-autoexec --factory-startup Startup.blend \
      --python scripts/export_zanatomy.py -- data/syllabus.json public/models/anatomy.glb data/manifest.json
"""
import json
import os
import re
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import derived_pins  # noqa: E402

REGION_KEYS = [
    "lower limb", "pelvi", "abdom", "hip bone", "femur", "tibia", "fibula", "foot", "sacr",
    "lumbar", "thoracic cage", "sternum", "rib", "coccy", "thigh", "leg", "knee", "gluteal",
    "patella", "tarsal", "ilium", "ischium", "pubis",
]
SKIP_WORDS = ["bursa", "node", "lymph", "sheath", "nutrient", "hair", "fat pad"]
# Structures that also get their left side exported, so the pelvis and rib cage are complete.
LEFT_RE = re.compile(
    r"( rib$|^Costal cartilage|^Hip bone$|^Sacrotuberous|^Sacrospinous|sacro-iliac ligament$"
    r"|^Iliolumbar ligament$|^Coccygeus|^Iliococcygeus|^Pubococcygeus|^Pubo-analis|^Obturator membrane$"
    r"|^Tendinous arch of levator ani$)"
)
EXTRA_CONTEXT_RE = re.compile(
    r"^(Vertebra [TL]\d+|Intervertebral disc (T\d+|L\d)-.*|Abdominal aorta|Inferior vena cava"
    r"|(Common|External|Internal) iliac (artery|vein)\.r)$"
)
FASCIA_RE = re.compile(r"fascia|septum", re.IGNORECASE)
SUFFIX_RE = re.compile(r"^(.*)\.([a-z0-9]{1,3})$")
CONTEXT_SYSTEMS = ["1", "3", "4", "5", "7"]


def split_name(name):
    match = SUFFIX_RE.match(name)
    if match is None:
        return name, ""
    return match.group(1), match.group(2)


def system_of(obj):
    for col in obj.users_collection:
        if re.match(r"^\d:", col.name):
            return col.name[0]
    return ""


def layer_of(obj):
    system = system_of(obj)
    base, suffix = split_name(obj.name)
    if suffix != "" and suffix[0] in "oe" and suffix not in ["l", "r"]:
        return "attachment"
    if system == "1":
        return "bone"
    if system == "2":
        return "attachment"
    if system == "3":
        return "ligament"
    if system == "4":
        if FASCIA_RE.search(base) and base not in ["Tensor fasciae latae"]:
            return "fascia"
        return "muscle"
    if system == "5":
        material_names = ""
        for slot in obj.material_slots:
            if slot.material is not None:
                material_names = material_names + " " + slot.material.name.lower()
        if "vein" in material_names or "vein" in base.lower() or "vena" in base.lower():
            return "vein"
        return "artery"
    if system == "7":
        return "nerve"
    if system == "9":
        return "region"
    return "other"


def is_context(obj):
    if obj.type not in ["MESH", "CURVE"]:
        return False
    base, suffix = split_name(obj.name)
    if EXTRA_CONTEXT_RE.match(obj.name):
        return True
    if system_of(obj) not in CONTEXT_SYSTEMS:
        return False
    if suffix == "l":
        if LEFT_RE.search(base) is None:
            return False
    elif suffix not in ["", "r"]:
        return False
    lowered = base.lower()
    for word in SKIP_WORDS:
        if word in lowered:
            return False
    collection_text = ""
    for col in obj.users_collection:
        collection_text = collection_text + " | " + col.name.lower()
    for key in REGION_KEYS:
        if key in collection_text:
            return True
    return False


def resolve_mesh_names(z_name, objects):
    found = []
    if z_name in objects:
        found.append(z_name)
    if z_name + ".r" in objects:
        found.append(z_name + ".r")
    if z_name + ".l" in objects and LEFT_RE.search(z_name) is not None:
        found.append(z_name + ".l")
    return found


def find_label(z_name, objects):
    for suffix in [".t", ".g"]:
        label = objects.get(z_name + suffix)
        if label is None:
            continue
        for child in label.children:
            if child.type == "MESH" and len(child.data.vertices) == 2:
                return label, child
    return None, None


def to_gltf(vec):
    return [round(vec.x, 5), round(vec.z, 5), round(-vec.y, 5)]


def world_verts(obj, depsgraph):
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    points = []
    for vertex in mesh.vertices:
        points.append(evaluated.matrix_world @ vertex.co)
    evaluated.to_mesh_clear()
    return points


def centroid_of(sources, objects, depsgraph, unresolved, item_id):
    total = Vector((0.0, 0.0, 0.0))
    count = 0
    for z_name in sources:
        target = objects.get(z_name[1:])
        if target is None:
            unresolved.append(item_id + ": " + z_name)
            continue
        points = world_verts(target, depsgraph)
        centre = Vector((0.0, 0.0, 0.0))
        for point in points:
            centre = centre + point
        total = total + centre / len(points)
        count = count + 1
    if count == 0:
        return None
    return total / count


def snap_to_bone(anchor, direction, bone_bvh):
    # Follow the leader line onto the bone; fall back to the closest surface point.
    start = anchor + direction * 0.03
    hit = bone_bvh.ray_cast(start, -direction, 0.08)
    if hit[0] is not None:
        return hit[0]
    nearest = bone_bvh.find_nearest(anchor)
    if nearest[0] is not None:
        return nearest[0]
    return anchor


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    syllabus_path = args[0]
    glb_path = args[1]
    manifest_path = args[2]

    with open(syllabus_path, encoding="utf-8") as handle:
        syllabus = json.load(handle)

    objects = {}
    for obj in bpy.data.objects:
        objects[obj.name] = obj

    unresolved = []
    export_names = []
    structure_nodes = {}
    pin_sources = {}
    pin_items = {}
    derived_items = {}

    for obj in bpy.data.objects:
        if is_context(obj):
            export_names.append(obj.name)

    for item in syllabus:
        if item["kind"] == "mesh":
            names = []
            for z_name in item["z"]:
                found = resolve_mesh_names(z_name, objects)
                if len(found) == 0:
                    unresolved.append(item["id"] + ": " + z_name)
                names.extend(found)
            structure_nodes[item["id"]] = names
            for name in names:
                if name not in export_names:
                    export_names.append(name)
        if item["kind"] == "pin" and "derive" in item:
            derived_items[item["id"]] = item
        elif item["kind"] == "pin":
            pin_sources[item["id"]] = item["z"]
            pin_items[item["id"]] = item

    # Everything that must be evaluated goes into one visible collection.
    source_col = bpy.data.collections.new("EXPORT_SRC")
    bpy.context.scene.collection.children.link(source_col)
    eval_objects = []
    for name in export_names:
        eval_objects.append(objects[name])
    for item_id in pin_sources:
        for z_name in pin_sources[item_id]:
            if z_name.startswith("@"):
                target = objects.get(z_name[1:])
                if target is not None:
                    eval_objects.append(target)
            else:
                label, line = find_label(z_name, objects)
                if label is not None:
                    eval_objects.append(label)
                    eval_objects.append(line)
    for name in derived_pins.NEEDED:
        eval_objects.append(objects[name])
    for obj in eval_objects:
        if obj.name not in source_col.objects:
            source_col.objects.link(obj)
        obj.hide_viewport = False
        obj.hide_set(False)
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()

    out_col = bpy.data.collections.new("EXPORT_OUT")
    bpy.context.scene.collection.children.link(out_col)
    node_ids = {}
    nodes = {}
    bone_points = []
    bone_point_nodes = []
    bone_meshes = {}
    material_names = set()
    skipped_empty = []
    for index, name in enumerate(export_names):
        obj = objects[name]
        evaluated = obj.evaluated_get(depsgraph)
        mesh = bpy.data.meshes.new_from_object(evaluated)
        if len(mesh.polygons) == 0:
            skipped_empty.append(name)
            continue
        node_id = "n" + str(index)
        copy = bpy.data.objects.new(node_id, mesh)
        copy.matrix_world = obj.matrix_world.copy()
        out_col.objects.link(copy)
        layer = layer_of(obj)
        base, suffix = split_name(name)
        node_ids[name] = node_id
        centre = Vector((0.0, 0.0, 0.0))
        for vertex in mesh.vertices:
            centre = centre + obj.matrix_world @ vertex.co
        centre = centre / len(mesh.vertices)
        nodes[node_id] = {"z": base, "layer": layer, "side": suffix, "c": to_gltf(centre)}
        for material in mesh.materials:
            if material is not None:
                material_names.add(material.name)
        if layer == "bone":
            world_points = []
            for vertex in mesh.vertices:
                world_point = obj.matrix_world @ vertex.co
                world_points.append(world_point)
                bone_points.append(world_point)
                bone_point_nodes.append(node_id)
            polygons = []
            for polygon in mesh.polygons:
                polygons.append(tuple(polygon.vertices))
            bone_meshes[node_id] = BVHTree.FromPolygons(world_points, polygons)

    tree = KDTree(len(bone_points))
    for index, point in enumerate(bone_points):
        tree.insert(point, index)
    tree.balance()

    structures = {}
    for item_id in structure_nodes:
        ids = []
        for name in structure_nodes[item_id]:
            if name in node_ids:
                ids.append(node_ids[name])
        if len(ids) > 0:
            structures[item_id] = {"nodes": ids}

    pin_report = []
    for item_id in pin_sources:
        sources = pin_sources[item_id]
        anchor = None
        direction = None
        snap = True
        if sources[0].startswith("="):
            label = objects.get(sources[0][1:])
            if label is None:
                unresolved.append(item_id + ": " + sources[0])
            else:
                anchor = label.matrix_world.translation.copy()
                snap = False
        elif sources[0].startswith("@"):
            anchor = centroid_of(sources, objects, depsgraph, unresolved, item_id)
            if len(sources) > 1:
                snap = False
        else:
            label, line = find_label(sources[0], objects)
            if label is None:
                unresolved.append(item_id + ": " + sources[0])
            else:
                points = world_verts(line, depsgraph)
                label_origin = label.matrix_world.translation
                first_distance = (points[0] - label_origin).length
                second_distance = (points[1] - label_origin).length
                if first_distance > second_distance:
                    anchor = points[0]
                    label_end = points[1]
                else:
                    anchor = points[1]
                    label_end = points[0]
                # Group labels are sometimes drawn on the left limb, which is not exported.
                mirrored = Vector((-anchor.x, anchor.y, anchor.z))
                gap_here = tree.find(anchor)[2]
                gap_mirrored = tree.find(mirrored)[2]
                if gap_mirrored < gap_here:
                    anchor = mirrored
                    label_end = Vector((-label_end.x, label_end.y, label_end.z))
                direction = (label_end - anchor).normalized()
                lowered = sources[0].lower()
                if "foramen" in lowered or "joint" in lowered or "syndesmosis" in lowered:
                    snap = False
        if anchor is None:
            continue
        item = pin_items[item_id]
        if item.get("nosnap") is True:
            snap = False
        if "offsetMm" in item:
            # Syllabus offsets are in model axes (left, up, anterior); Blender is (left, posterior, up).
            offset = item["offsetMm"]
            anchor = anchor + Vector((offset[0], -offset[2], offset[1])) / 1000.0
            nearest_point, nearest_index, nearest_distance = tree.find(anchor)
            anchor = bone_meshes[bone_point_nodes[nearest_index]].find_nearest(anchor)[0]
            snap = False
        if "view" in item:
            view = item["view"]
            direction = Vector((view[0], -view[2], view[1])).normalized()
        nearest_point, nearest_index, nearest_distance = tree.find(anchor)
        node_id = bone_point_nodes[nearest_index]
        if direction is None:
            direction = anchor - nearest_point
            if direction.length < 0.0005:
                direction = Vector((0.0, -1.0, 0.0))
            direction = direction.normalized()
        moved = 0.0
        if snap and sources[0].startswith("@"):
            # A footprint centroid sits just inside the bone, so the way out is toward the surface.
            snapped = bone_meshes[node_id].find_nearest(anchor)[0]
            moved = (snapped - anchor).length
            if moved > 0.0005:
                direction = (snapped - anchor).normalized()
            anchor = snapped
        elif snap:
            snapped = snap_to_bone(anchor, direction, bone_meshes[node_id])
            moved = (snapped - anchor).length
            anchor = snapped
        structures[item_id] = {
            "pin": to_gltf(anchor),
            "dir": to_gltf(direction),
            "node": node_id,
            "movedMm": round(moved * 1000, 1),
            "floating": not snap and "offsetMm" not in item,
        }
        pin_report.append((round(moved * 1000, 1), round(nearest_distance * 1000, 1), item_id, nodes[node_id]["z"]))

    derived = derived_pins.compute(objects, depsgraph)
    derived_report = []
    for item_id in derived_items:
        rule = derived_items[item_id]["derive"]
        if rule not in derived or derived[rule]["on"] not in node_ids:
            unresolved.append(item_id + ": derived rule " + rule)
            continue
        found = derived[rule]
        keep_ids = []
        for name in found["keep"]:
            if name in node_ids:
                keep_ids.append(node_ids[name])
        structures[item_id] = {
            "pin": to_gltf(found["anchor"]),
            "dir": to_gltf(found["direction"]),
            "node": node_ids[found["on"]],
            "keep": keep_ids,
            "movedMm": 0.0,
            "floating": found["floating"],
        }
        derived_report.append((item_id, to_gltf(found["anchor"]), found["on"]))

    for obj in bpy.context.selected_objects:
        obj.select_set(False)
    for obj in out_col.objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_draco_mesh_compression_enable=True,
    )

    manifest = {
        "source": "Z-Anatomy (CC BY-SA 4.0), based on BodyParts3D (CC BY-SA 2.1 Japan)",
        "nodes": nodes,
        "structures": structures,
        "unresolved": unresolved,
    }
    with open(manifest_path, "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, separators=(",", ":"))

    print("EXPORTED nodes:", len(nodes), "structures:", len(structures))
    print("UNRESOLVED:", unresolved)
    print("EMPTY:", skipped_empty)
    print("MATERIALS:", sorted(material_names))
    print("DERIVED PINS (model axes: left, up, anterior):")
    for item_id, position, on in derived_report:
        print("  ", item_id, position, "on", on)
    pin_report.sort(reverse=True)
    print("PINS (mm moved by snapping, mm to nearest bone vertex before snapping):")
    for moved, gap, item_id, bone in pin_report:
        print("  ", moved, gap, item_id, "->", bone)


main()
