import { describe, expect, it } from "vitest";
import { BY_ID, MANIFEST, STRUCTURES } from "./syllabus";

// Model axes: x is left (+) to right (-), y is up, z is anterior (+). Only the right limb is modelled,
// so "lateral" means a smaller x and "medial" a larger x.
function pin(id: string) {
  const asset = MANIFEST.structures[id];
  if (!asset || !asset.pin) throw new Error("no pin for " + id);
  return { x: asset.pin[0], y: asset.pin[1], z: asset.pin[2] };
}

// Centre of a structure's right-side (or midline) meshes.
function centre(id: string) {
  const nodes = (MANIFEST.structures[id]?.nodes ?? []).filter((node) => MANIFEST.nodes[node].side !== "l");
  if (nodes.length === 0) throw new Error("no meshes for " + id);
  const sum = { x: 0, y: 0, z: 0 };
  for (const node of nodes) {
    const c = MANIFEST.nodes[node].c;
    sum.x += c[0] / nodes.length;
    sum.y += c[1] / nodes.length;
    sum.z += c[2] / nodes.length;
  }
  return sum;
}

function boneOf(id: string): string {
  const node = MANIFEST.structures[id]?.node;
  return node ? MANIFEST.nodes[node].z : "";
}

type Relation = [string, "above" | "anterior" | "medial", string];

const RELATIONS: Relation[] = [
  // Hip bone
  ["asis", "anterior", "psis"],
  ["asis", "above", "aiis"],
  ["psis", "above", "piis"],
  ["psis", "medial", "asis"],
  ["aiis", "above", "acetabulum"],
  ["piis", "above", "greater-sciatic-notch"],
  ["greater-sciatic-notch", "above", "ischial-spine"],
  ["ischial-spine", "above", "lesser-sciatic-notch"],
  ["lesser-sciatic-notch", "above", "ischial-tuberosity"],
  ["greater-sciatic-foramen", "above", "lesser-sciatic-foramen"],
  ["iliac-crest", "above", "iliac-fossa"],
  ["iliac-fossa", "above", "acetabulum"],
  ["acetabulum", "above", "ischial-tuberosity"],
  ["superior-pubic-ramus", "above", "inferior-pubic-ramus"],
  ["superior-pubic-ramus", "above", "obturator-foramen"],
  ["obturator-foramen", "above", "ischial-ramus"],
  ["pubic-crest", "medial", "pubic-tubercle"],
  ["body-of-pubis", "medial", "obturator-foramen"],
  ["body-of-pubis", "anterior", "ischial-tuberosity"],
  ["pubic-tubercle", "anterior", "acetabulum"],
  ["iliopubic-eminence", "anterior", "ischial-spine"],
  ["pectineal-line-pubis", "medial", "iliopubic-eminence"],
  ["arcuate-line", "anterior", "sacral-ala"],
  ["anterior-gluteal-line", "anterior", "posterior-gluteal-line"],
  ["anterior-gluteal-line", "above", "inferior-gluteal-line"],
  ["ilium", "above", "ischium"],
  ["pubis", "anterior", "ischium"],
  ["sacral-promontory", "above", "ischial-spine"],
  // Femur
  ["femoral-head", "medial", "greater-trochanter"],
  ["greater-trochanter", "above", "lesser-trochanter"],
  ["lesser-trochanter", "medial", "greater-trochanter"],
  ["intertrochanteric-line", "anterior", "intertrochanteric-crest"],
  ["lesser-trochanter", "above", "linea-aspera"],
  ["pectineal-line-femur", "above", "linea-aspera"],
  ["femoral-shaft", "anterior", "linea-aspera"],
  ["linea-aspera-medial-lip", "medial", "linea-aspera-lateral-lip"],
  ["linea-aspera", "above", "medial-supracondylar-ridge"],
  ["medial-supracondylar-ridge", "medial", "lateral-supracondylar-ridge"],
  ["medial-supracondylar-ridge", "above", "adductor-tubercle"],
  ["lateral-supracondylar-ridge", "above", "lateral-epicondyle"],
  ["adductor-tubercle", "above", "medial-epicondyle"],
  ["medial-epicondyle", "medial", "lateral-epicondyle"],
  ["medial-femoral-condyle", "medial", "lateral-femoral-condyle"],
  ["medial-epicondyle", "medial", "medial-femoral-condyle"],
  ["lateral-femoral-condyle", "medial", "lateral-epicondyle"],
  ["patellar-surface", "anterior", "intercondylar-fossa"],
  // Patella, tibia, fibula
  ["patella-base", "above", "patella-apex"],
  ["patella-apex", "above", "tibial-tuberosity"],
  ["patellar-ligament", "above", "tibial-tuberosity"],
  ["patella-apex", "above", "patellar-ligament"],
  ["medial-tibial-condyle", "medial", "lateral-tibial-condyle"],
  ["tibial-plateau", "above", "tibial-tuberosity"],
  ["tibial-tuberosity", "anterior", "soleal-line"],
  ["lateral-tibial-condyle", "above", "gerdys-tubercle"],
  ["gerdys-tubercle", "above", "tibial-shaft"],
  ["tibial-tuberosity", "medial", "gerdys-tubercle"],
  ["tibia-medial-surface", "medial", "tibia-lateral-surface"],
  ["tibial-tuberosity", "above", "tibial-shaft"],
  ["tibial-shaft", "above", "medial-malleolus"],
  ["medial-malleolus", "medial", "lateral-malleolus"],
  ["medial-malleolus", "above", "lateral-malleolus"],
  ["fibula-apex", "above", "fibula-head"],
  ["fibula-head", "above", "fibula-neck"],
  ["fibula-neck", "above", "fibula-shaft"],
  ["fibula-shaft", "above", "lateral-malleolus"],
  ["lateral-tibial-condyle", "medial", "fibula-head"],
  ["lateral-tibial-condyle", "above", "fibula-neck"],
  // Foot (toes point forward)
  ["metatarsal-head", "anterior", "metatarsal-shaft"],
  ["metatarsal-shaft", "anterior", "metatarsal-base"],
  ["phalanx-head", "anterior", "phalanx-shaft"],
  ["phalanx-shaft", "anterior", "phalanx-base"],
  ["phalanx-base", "anterior", "metatarsal-head"],
  ["sustentaculum-tali", "medial", "fifth-metatarsal-tuberosity"],
  ["navicular-tuberosity", "medial", "fifth-metatarsal-tuberosity"],
  ["navicular-tuberosity", "anterior", "sustentaculum-tali"],
  ["fifth-metatarsal-tuberosity", "anterior", "lateral-malleolus"],
  // Joints
  ["sacroiliac-joint", "above", "hip-joint"],
  ["hip-joint", "above", "tibiofemoral-joint"],
  ["tibiofemoral-joint", "above", "proximal-tibiofibular-joint"],
  ["proximal-tibiofibular-joint", "above", "distal-tibiofibular-joint"],
  ["distal-tibiofibular-joint", "above", "lateral-malleolus"],
  ["talocrural-joint", "above", "lateral-malleolus"],
  ["metatarsophalangeal-joints", "anterior", "tarsometatarsal-joints"],
  ["interphalangeal-joints", "anterior", "metatarsophalangeal-joints"],
  ["tarsometatarsal-joints", "anterior", "talocrural-joint"],
  // Pins placed by rule on other models
  ["xiphisternal-joint", "above", "tendinous-intersections"],
  ["manubriosternal-joint", "above", "xiphisternal-joint"],
  ["tendinous-intersections", "medial", "linea-semilunaris"],
  ["tendinous-intersections", "above", "pubic-crest"],
  ["external-oblique-aponeurosis", "anterior", "internal-oblique-aponeurosis"],
  ["internal-oblique-aponeurosis", "anterior", "transversus-abdominis-aponeurosis"],
  ["anterior-rectus-sheath", "anterior", "posterior-rectus-sheath"],
  ["lumbosacral-trunk", "above", "sacral-anterior-rami"],
  ["sacral-anterior-rami", "above", "ischial-spine"],
  ["sacral-promontory", "above", "sacral-anterior-rami"],
  ["urogenital-hiatus", "anterior", "rectal-hiatus"],
  ["pubic-crest", "anterior", "urogenital-hiatus"],
  ["ischial-spine", "above", "rectal-hiatus"],
  ["quadriceps-tendon", "above", "patella-base"],
  ["pubic-tubercle", "above", "saphenous-opening"],
  ["pubic-tubercle", "medial", "saphenous-opening"],
  ["saphenous-opening", "above", "adductor-hiatus"],
  ["adductor-hiatus", "above", "adductor-tubercle"],
  ["linea-aspera", "above", "adductor-hiatus"],
  ["adductor-magnus-adductor-part", "above", "adductor-magnus-hamstring-part"],
  ["adductor-magnus-hamstring-part", "above", "adductor-tubercle"],
  ["obturator-canal", "above", "obturator-foramen"],
  ["superior-pubic-ramus", "above", "obturator-canal"],
  // Regions, and the last rule-placed pins
  ["abdominal-cavity", "above", "greater-pelvis"],
  ["greater-pelvis", "above", "pelvic-cavity"],
  ["pelvic-cavity", "above", "lesser-pelvis"],
  ["sacral-promontory", "above", "greater-pelvis"],
  ["lesser-pelvis", "above", "ischial-tuberosity"],
  ["parietal-peritoneum", "anterior", "abdominal-cavity"],
  ["anterior-rectus-sheath", "anterior", "parietal-peritoneum"],
  ["posterior-rectus-sheath", "above", "arcuate-line-sheath"],
  ["arcuate-line-sheath", "above", "pubic-crest"],
  ["anterior-rectus-sheath", "anterior", "arcuate-line-sheath"],
  ["asis", "above", "femoral-sheath"],
  ["femoral-sheath", "above", "saphenous-opening"],
  ["femoral-sheath", "anterior", "femoral-head"],
  // The last four
  ["femoral-sheath", "above", "nerve-to-vastus-medialis"],
  ["nerve-to-vastus-medialis", "above", "adductor-hiatus"],
  ["external-oblique-aponeurosis", "anterior", "internal-oblique-anterior-lamina"],
  ["internal-oblique-anterior-lamina", "anterior", "internal-oblique-posterior-lamina"],
  ["internal-oblique-posterior-lamina", "anterior", "transversus-abdominis-aponeurosis"],
  ["piis", "above", "inferior-gluteal-nerve"],
  ["inferior-gluteal-nerve", "above", "ischial-tuberosity"],
  ["acetabulum", "anterior", "inferior-gluteal-nerve"],
  ["tibiofemoral-joint", "above", "lateral-sural-nerve"],
  ["lateral-sural-nerve", "above", "lateral-malleolus"],
  ["tibial-tuberosity", "anterior", "lateral-sural-nerve"],
  // Trunk
  ["superior-thoracic-aperture", "above", "manubriosternal-joint"],
  ["manubriosternal-joint", "above", "inferior-thoracic-aperture"],
  ["inferior-thoracic-aperture", "above", "sacral-promontory"],
  ["vertebral-body", "anterior", "transverse-process"],
];

const MESH_RELATIONS: Relation[] = [
  ["manubrium", "above", "body-of-sternum"],
  ["body-of-sternum", "above", "xiphoid"],
  ["sacrum", "above", "coccyx"],
  ["femur", "above", "patella"],
  ["patella", "above", "tibia"],
  ["tibia", "medial", "fibula"],
  ["talus", "above", "calcaneus"],
  ["navicular", "anterior", "talus"],
  ["navicular", "medial", "cuboid"],
  ["medial-cuneiform", "medial", "intermediate-cuneiform"],
  ["intermediate-cuneiform", "medial", "lateral-cuneiform"],
  ["lateral-cuneiform", "medial", "cuboid"],
  ["metatarsals", "anterior", "cuboid"],
  ["proximal-phalanges", "anterior", "metatarsals"],
  ["middle-phalanges", "anterior", "proximal-phalanges"],
  ["distal-phalanges", "anterior", "middle-phalanges"],
  ["medial-meniscus", "medial", "lateral-meniscus"],
  ["tibial-collateral-ligament", "medial", "fibular-collateral-ligament"],
  ["pcl", "medial", "acl"],
  ["anterior-si-ligament", "anterior", "posterior-si-ligament"],
  ["sacrospinous-ligament", "above", "sacrotuberous-ligament"],
  ["iliolumbar-ligament", "above", "sacrospinous-ligament"],
  ["superior-extensor-retinaculum", "above", "inferior-extensor-retinaculum"],
  ["psoas-major", "medial", "iliacus"],
  ["psoas-major", "anterior", "quadratus-lumborum"],
  ["rectus-abdominis", "anterior", "quadratus-lumborum"],
  ["rectus-abdominis", "medial", "external-oblique"],
  ["gluteus-medius", "above", "gluteus-maximus"],
  ["piriformis", "above", "superior-gemellus"],
  ["superior-gemellus", "above", "inferior-gemellus"],
  ["inferior-gemellus", "above", "quadratus-femoris"],
  ["obturator-externus", "anterior", "obturator-internus"],
  ["pubococcygeus", "anterior", "coccygeus"],
  ["iliococcygeus", "anterior", "coccygeus"],
  ["vastus-medialis", "medial", "vastus-lateralis"],
  ["rectus-femoris", "anterior", "vastus-intermedius"],
  ["semitendinosus", "medial", "biceps-femoris-long-head"],
  ["semimembranosus", "medial", "biceps-femoris-long-head"],
  ["biceps-femoris-long-head", "above", "biceps-femoris-short-head"],
  ["gracilis", "medial", "sartorius"],
  ["adductor-longus", "anterior", "adductor-magnus"],
  ["pectineus", "above", "adductor-longus"],
  ["gastrocnemius-medial-head", "medial", "gastrocnemius-lateral-head"],
  ["soleus", "anterior", "gastrocnemius-medial-head"],
  ["tibialis-anterior", "anterior", "tibialis-posterior"],
  ["tibialis-anterior", "medial", "fibularis-longus"],
  ["flexor-digitorum-longus", "medial", "extensor-digitorum-longus"],
  ["fibularis-longus", "above", "fibularis-brevis"],
  ["superior-gluteal-artery", "above", "inferior-gluteal-artery"],
  ["femoral-artery", "above", "popliteal-artery"],
  ["femoral-vein", "above", "popliteal-vein"],
  ["popliteal-artery", "above", "posterior-tibial-artery"],
  ["anterior-tibial-artery", "anterior", "posterior-tibial-artery"],
  ["posterior-tibial-artery", "medial", "fibular-artery"],
  ["anterior-tibial-artery", "above", "dorsalis-pedis"],
  ["sciatic-nerve", "above", "tibial-nerve"],
  ["tibial-nerve", "medial", "common-fibular-nerve"],
  ["deep-fibular-nerve", "anterior", "tibial-nerve"],
  ["medial-plantar-nerve", "medial", "lateral-plantar-nerve"],
  ["femoral-nerve", "anterior", "sciatic-nerve"],
  ["obturator-nerve", "medial", "femoral-nerve"],
  ["iliohypogastric-nerve", "above", "ilioinguinal-nerve"],
  ["superior-gluteal-nerve", "above", "posterior-femoral-cutaneous-nerve"],
];

const EXPECTED_BONE: Record<string, string> = {
  "Hip bone": "Hip bone",
  "Hip bone: ilium": "Hip bone",
  "Hip bone: ischium": "Hip bone",
  "Hip bone: pubis": "Hip bone",
  Femur: "Femur",
  Tibia: "Tibia",
  Fibula: "Fibula",
  Patella: "Patella",
};

describe("landmark positions", () => {
  it("places landmarks in the right anatomical relation to each other", () => {
    const wrong: string[] = [];
    for (const [a, relation, b] of RELATIONS) {
      const first = pin(a);
      const second = pin(b);
      let holds = false;
      if (relation === "above") holds = first.y > second.y;
      if (relation === "anterior") holds = first.z > second.z;
      if (relation === "medial") holds = first.x > second.x;
      if (!holds) wrong.push(a + " should be " + relation + " " + b);
    }
    expect(wrong).toEqual([]);
  });

  it("has muscles, ligaments, vessels and nerves on the correct side of their neighbours", () => {
    const wrong: string[] = [];
    for (const [a, relation, b] of MESH_RELATIONS) {
      const first = centre(a);
      const second = centre(b);
      let holds = false;
      if (relation === "above") holds = first.y > second.y;
      if (relation === "anterior") holds = first.z > second.z;
      if (relation === "medial") holds = first.x > second.x;
      if (!holds) wrong.push(a + " should be " + relation + " " + b);
    }
    expect(wrong).toEqual([]);
  });

  it("pins each bony landmark to the bone it belongs to", () => {
    const wrong: string[] = [];
    for (const s of STRUCTURES) {
      const expected = EXPECTED_BONE[s.sec];
      if (s.kind !== "pin" || !expected || s.derive !== undefined) continue;
      if (boneOf(s.id) !== expected) wrong.push(s.id + " is on " + boneOf(s.id) + ", expected " + expected);
    }
    for (const [id, bone] of [
      ["sacral-promontory", "Sacrum"],
      ["sacral-ala", "Sacrum"],
      ["sustentaculum-tali", "Calcaneus"],
      ["navicular-tuberosity", "Navicular bone"],
      ["fifth-metatarsal-tuberosity", "Fifth metatarsal bone"],
      ["vertebral-body", "Vertebra L3"],
    ]) {
      if (boneOf(id) !== bone) wrong.push(id + " is on " + boneOf(id) + ", expected " + bone);
    }
    expect(wrong).toEqual([]);
  });

  it("keeps the model on the right side of the body and the midline at the midline", () => {
    for (const id of ["asis", "greater-trochanter", "lateral-malleolus", "fibula-head"]) {
      expect(pin(id).x).toBeLessThan(-0.03);
    }
    expect(Math.abs(pin("sacral-promontory").x)).toBeLessThan(0.01);
    expect(BY_ID["asis"]).toBeDefined();
  });
});
