import rawSyllabus from "../data/syllabus.json";
import rawManifest from "../data/manifest.json";

export type Status = "lab" | "image" | "notseen" | "nonexam";
export type Kind = "mesh" | "pin" | "group" | "none";
export type Layer = "bone" | "ligament" | "muscle" | "artery" | "vein" | "nerve" | "fascia" | "attachment" | "region" | "other";

export type Structure = {
  id: string;
  name: string;
  aka?: string[];
  labs: number[];
  sec: string;
  s?: Status;
  kind: Kind;
  members?: string[];
  tip?: string;
  confuse?: string[];
  missing?: string;
  approx?: string;
  derive?: string;
  quiz?: boolean;
  img?: { src: string; caption: string }[];
};

export type Vec3 = [number, number, number];
export type Asset = { nodes?: string[]; pin?: Vec3; dir?: Vec3; node?: string; keep?: string[]; floating?: boolean };
export type NodeInfo = { z: string; layer: Layer; side: string; c: Vec3 };
export type Manifest = {
  source: string;
  nodes: Record<string, NodeInfo>;
  structures: Record<string, Asset>;
  unresolved: string[];
};

export const STRUCTURES = rawSyllabus as unknown as Structure[];
export const MANIFEST = rawManifest as unknown as Manifest;
export const LABS = [8, 9, 10];

export const BY_ID: Record<string, Structure> = {};
for (const s of STRUCTURES) {
  BY_ID[s.id] = s;
}

export const STATUS_LABEL: Record<Status, string> = {
  lab: "Examinable in lab",
  image: "Identify on images",
  notseen: "Will not be seen in lab",
  nonexam: "Not examinable",
};

export function statusOf(s: Structure): Status {
  return s.s ?? "lab";
}

export function hasAsset(s: Structure): boolean {
  if (s.kind === "mesh" || s.kind === "pin") {
    return MANIFEST.structures[s.id] !== undefined;
  }
  if (s.kind === "group") {
    for (const member of s.members ?? []) {
      if (hasAsset(BY_ID[member])) return true;
    }
  }
  return false;
}

// Two list entries with the same key are the same physical thing in the model.
export function assetKey(s: Structure): string {
  const asset = MANIFEST.structures[s.id];
  if (!asset) return "";
  if (asset.nodes) return [...asset.nodes].sort().join(",");
  return "pin:" + (asset.pin ?? []).join(",");
}

export function examinable(s: Structure): boolean {
  const status = statusOf(s);
  return hasAsset(s) && s.quiz !== false && (status === "lab" || status === "image");
}

export function practicable(s: Structure): boolean {
  return hasAsset(s) && s.quiz !== false && statusOf(s) !== "nonexam";
}

export type TargetPin = { pos: Vec3; dir: Vec3; label: string; node?: string; keep?: string[]; floating: boolean };
export type Target = { nodes: string[]; pins: TargetPin[] };

// Everything in the model that stands for a structure; a group is the union of its members.
export function targetOf(s: Structure): Target {
  const target: Target = { nodes: [], pins: [] };
  const queue = [s];
  while (queue.length > 0) {
    const current = queue.shift() as Structure;
    for (const member of current.members ?? []) {
      queue.push(BY_ID[member]);
    }
    const asset = MANIFEST.structures[current.id];
    if (!asset) continue;
    for (const node of asset.nodes ?? []) {
      if (!target.nodes.includes(node)) target.nodes.push(node);
    }
    if (asset.pin && asset.dir) {
      target.pins.push({ pos: asset.pin, dir: asset.dir, label: "", node: asset.node, keep: asset.keep, floating: asset.floating === true });
    }
  }
  return target;
}

// The most specific list entry that a clicked model part belongs to.
export function structureForNode(nodeId: string): Structure | null {
  let best: Structure | null = null;
  let bestSize = Infinity;
  for (const s of STRUCTURES) {
    const nodes = MANIFEST.structures[s.id]?.nodes;
    if (!nodes || !nodes.includes(nodeId)) continue;
    if (nodes.length < bestSize) {
      best = s;
      bestSize = nodes.length;
    }
  }
  return best;
}

export type Tissue = "bone" | "muscle" | "nerve" | "vessel" | "ligament";

const LAYER_TISSUE: Partial<Record<Layer, Tissue>> = {
  bone: "bone",
  muscle: "muscle",
  nerve: "nerve",
  artery: "vessel",
  vein: "vessel",
  ligament: "ligament",
};

// The one tissue a structure is made of, read from the model parts it stands on.
// Mixed regions and spaces marked by a floating pin have none.
export function tissueOf(s: Structure): Tissue | null {
  const target = targetOf(s);
  const layers: Layer[] = [];
  for (const node of target.nodes) {
    layers.push(MANIFEST.nodes[node].layer);
  }
  for (const pin of target.pins) {
    if (pin.floating || !pin.node) return null;
    layers.push(MANIFEST.nodes[pin.node].layer);
  }
  let found: Tissue | null = null;
  for (const layer of layers) {
    const tissue = LAYER_TISSUE[layer];
    if (!tissue) return null;
    if (found && found !== tissue) return null;
    found = tissue;
  }
  return found;
}
