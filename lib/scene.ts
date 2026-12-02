import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Layer, MANIFEST, Vec3 } from "./syllabus";

export const LAYERS: Layer[] = ["bone", "ligament", "muscle", "artery", "vein", "nerve", "fascia"];
export const LAYER_LABEL: Record<string, string> = {
  bone: "Bones",
  ligament: "Ligaments and joints",
  muscle: "Muscles and tendons",
  artery: "Arteries",
  vein: "Veins",
  nerve: "Nerves",
  fascia: "Fascia",
};

const LAYER_COLOR: Record<string, number> = {
  bone: 0xe6d9bd,
  ligament: 0xd9d3c0,
  muscle: 0xa5453c,
  artery: 0xc8322c,
  vein: 0x3460b4,
  nerve: 0xe6c53f,
  fascia: 0xd8cdbc,
  attachment: 0xe88a2e,
  region: 0xd9b8a0,
  other: 0xbbbbbb,
};
const TENDON_COLOR = 0xe9e3d2;
const CARTILAGE_COLOR = 0xc3d3d6;
const HIGHLIGHT_COLOR = 0x35c4d7;
const CORRECT_COLOR = 0x3fbf7f;
const PIN_COLOR = 0xf2c230;
const ID_SIZE = 256;
const THIN_LAYERS = ["nerve", "artery", "vein"];
const PEEL_EXPOSED_SHARE = 0.3;
// Organs with no left twin: they stay where they are when the model is mirrored into a left limb.
const UNPAIRED = ["Abdominal aorta", "Diaphragm"];

export type Side = "right" | "left";

export type PinSpec = { pos: Vec3; dir: Vec3; label: string; node?: string; keep?: string[] };
export type Pick = { nodeId: string; point: THREE.Vector3 | null };
export type Target = { nodes: string[]; pins: PinSpec[] };
export type PresentOptions = { highlight: boolean; random: boolean; label: string };

type NodeEntry = {
  id: string;
  layer: Layer;
  root: THREE.Object3D;
  meshes: THREE.Mesh[];
  idColor: number;
};

function hashJitter(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) % 1000;
  }
  return h / 1000 - 0.5;
}

export class AnatomyScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.01, 20);
  private controls: OrbitControls;
  private container: HTMLElement;
  private nodes: Record<string, NodeEntry> = {};
  private nodeByIdColor: Record<number, string> = {};
  private idTarget = new THREE.WebGLRenderTarget(ID_SIZE, ID_SIZE);
  private idMaterials = new Map<THREE.Mesh, THREE.MeshBasicMaterial>();
  private pinGroup = new THREE.Group();
  private raycaster = new THREE.Raycaster();
  private frame = 0;
  private disposed = false;
  private modelBox = new THREE.Box3();
  private model = new THREE.Group();
  private mirror = 1;
  private unpaired: { root: THREE.Object3D; world: THREE.Matrix4 }[] = [];
  private flight: { fromPos: THREE.Vector3; toPos: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; start: number } | null = null;

  private layerVisible: Record<string, boolean> = {};
  private layerOpacity: Record<string, number> = {};
  private hidden = new Set<string>();
  private hideHistory: string[][] = [];
  private ghosted = new Set<string>();
  private spotlight: Set<string> | null = null;
  private tint = new Map<string, number>();

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    const key = new THREE.DirectionalLight(0xfff4e6, 2.2);
    key.position.set(1.5, 2.5, 3);
    this.camera.add(key);
    this.scene.add(this.camera);
    this.scene.add(this.pinGroup);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 0.05;
    this.controls.maxDistance = 6;
    this.controls.addEventListener("start", () => {
      this.flight = null;
    });

    for (const layer of [...LAYERS, "attachment", "region", "other"]) {
      this.layerVisible[layer] = layer !== "fascia" && layer !== "region";
      this.layerOpacity[layer] = 1;
    }

    this.resize();
    window.addEventListener("resize", this.resize);
    this.loop();
  }

  async load(onProgress: (fraction: number) => void): Promise<void> {
    const draco = new DRACOLoader();
    draco.setDecoderPath("/draco/");
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    const gltf = await loader.loadAsync("/models/anatomy.glb", (event) => {
      if (event.total > 0) onProgress(event.loaded / event.total);
    });
    draco.dispose();
    if (this.disposed) return;

    let nextColor = 1;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((object) => {
      const info = MANIFEST.nodes[object.name];
      if (!info) return;
      const entry: NodeEntry = { id: object.name, layer: info.layer, root: object, meshes: [], idColor: nextColor };
      this.nodeByIdColor[nextColor] = object.name;
      nextColor += 1;
      object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const sourceName = (mesh.material as THREE.Material).name ?? "";
        mesh.material = this.makeMaterial(info.layer, sourceName, info.z);
        mesh.userData.baseColor = (mesh.material as THREE.MeshStandardMaterial).color.getHex();
        const idMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
        const c = entry.idColor;
        idMaterial.color.setRGB(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, THREE.LinearSRGBColorSpace);
        this.idMaterials.set(mesh, idMaterial);
        entry.meshes.push(mesh);
      });
      this.nodes[object.name] = entry;
      if (UNPAIRED.includes(info.z)) this.unpaired.push({ root: object, world: object.matrixWorld.clone() });
    });
    this.model.add(gltf.scene);
    this.scene.add(this.model);
    this.applySide();
    this.applyState();
    this.home(false);
  }

  private makeMaterial(layer: Layer, sourceName: string, zName: string): THREE.MeshStandardMaterial {
    let color = LAYER_COLOR[layer] ?? LAYER_COLOR.other;
    let roughness = 0.55;
    if (sourceName.startsWith("Tendon") || sourceName.startsWith("Ligament")) color = TENDON_COLOR;
    if (sourceName.startsWith("Cartilage")) color = CARTILAGE_COLOR;
    if (layer === "bone") roughness = 0.8;
    const material = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, side: THREE.DoubleSide });
    if (layer === "muscle" && color === LAYER_COLOR.muscle) {
      // Neighbouring muscles get slightly different reds so their borders read clearly.
      material.color.offsetHSL(hashJitter(zName) * 0.03, 0, hashJitter(zName + "x") * 0.1);
    }
    return material;
  }

  // ---- side --------------------------------------------------------------

  // The left limb is the right limb mirrored across the midline.
  private applySide(): void {
    this.model.scale.x = this.mirror;
    for (const part of this.unpaired) {
      part.root.matrixAutoUpdate = this.mirror === 1;
    }
    this.model.updateMatrixWorld(true);
    if (this.mirror === -1) {
      for (const part of this.unpaired) {
        const parent = part.root.parent as THREE.Object3D;
        part.root.matrix.copy(parent.matrixWorld).invert().multiply(part.world);
      }
      this.model.updateMatrixWorld(true);
    }
    this.modelBox.setFromObject(this.model);
  }

  setSide(side: Side): void {
    const mirror = side === "left" ? -1 : 1;
    if (mirror === this.mirror) return;
    this.mirror = mirror;
    this.applySide();
    this.clearMarks();
    this.home(true);
  }

  private flip(v: Vec3): Vec3 {
    return [v[0] * this.mirror, v[1], v[2]];
  }

  // Targets arrive in right-limb coordinates; the pins move with the model when it is mirrored.
  private worldTarget(target: Target): Target {
    const pins: PinSpec[] = [];
    for (const pin of target.pins) {
      pins.push({ ...pin, pos: this.flip(pin.pos), dir: this.flip(pin.dir) });
    }
    return { nodes: target.nodes, pins };
  }

  // ---- visibility state -------------------------------------------------

  private isShown(entry: NodeEntry): boolean {
    return this.layerVisible[entry.layer] === true && !this.hidden.has(entry.id);
  }

  private isSolid(entry: NodeEntry): boolean {
    if (!this.isShown(entry) || this.ghosted.has(entry.id)) return false;
    if (this.spotlight && !this.spotlight.has(entry.id)) return false;
    return this.layerOpacity[entry.layer] > 0.5;
  }

  private applyState(): void {
    for (const id in this.nodes) {
      const entry = this.nodes[id];
      const shown = this.isShown(entry);
      let opacity = this.layerOpacity[entry.layer];
      if (this.ghosted.has(id)) opacity = Math.min(opacity, 0.18);
      if (this.spotlight && !this.spotlight.has(id)) opacity = Math.min(opacity, entry.layer === "bone" ? 0.22 : 0.06);
      const tint = this.tint.get(id);
      for (const mesh of entry.meshes) {
        const material = mesh.material as THREE.MeshStandardMaterial;
        mesh.visible = shown && opacity > 0.01;
        material.transparent = opacity < 0.99;
        material.opacity = opacity;
        material.depthWrite = opacity >= 0.99;
        mesh.renderOrder = opacity < 0.99 ? 2 : 0;
        if (tint !== undefined) {
          material.color.setHex(tint);
          material.emissive.setHex(tint);
          material.emissiveIntensity = 0.22;
        } else {
          material.color.setHex(mesh.userData.baseColor as number);
          material.emissiveIntensity = 0;
        }
      }
    }
  }

  setLayer(layer: string, visible: boolean, opacity: number): void {
    this.layerVisible[layer] = visible;
    this.layerOpacity[layer] = opacity;
    this.applyState();
  }

  getLayer(layer: string): { visible: boolean; opacity: number } {
    return { visible: this.layerVisible[layer], opacity: this.layerOpacity[layer] };
  }

  hideNodes(ids: string[]): void {
    const fresh = ids.filter((id) => !this.hidden.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) this.hidden.add(id);
    this.hideHistory.push(fresh);
    this.applyState();
  }

  undoHide(): boolean {
    const last = this.hideHistory.pop();
    if (!last) return false;
    for (const id of last) this.hidden.delete(id);
    this.applyState();
    return true;
  }

  hiddenCount(): number {
    return this.hidden.size;
  }

  isolate(ids: string[]): void {
    const keep = new Set(ids);
    const toHide: string[] = [];
    for (const id in this.nodes) {
      if (!keep.has(id) && this.isShown(this.nodes[id])) toHide.push(id);
    }
    this.hideNodes(toHide);
  }

  setSpotlight(ids: string[] | null): void {
    this.spotlight = ids ? new Set(ids) : null;
    this.applyState();
  }

  setTint(ids: string[], kind: "highlight" | "correct" | null): void {
    for (const id of ids) {
      if (kind === null) this.tint.delete(id);
      else this.tint.set(id, kind === "correct" ? CORRECT_COLOR : HIGHLIGHT_COLOR);
    }
    this.applyState();
  }

  clearMarks(): void {
    this.tint.clear();
    this.spotlight = null;
    this.ghosted.clear();
    this.setPins([]);
    this.applyState();
  }

  resetDissection(): void {
    this.hidden.clear();
    this.hideHistory = [];
    this.ghosted.clear();
    for (const layer in this.layerVisible) {
      this.layerVisible[layer] = layer !== "fascia" && layer !== "region";
      this.layerOpacity[layer] = 1;
    }
    this.applyState();
  }

  // ---- id buffer --------------------------------------------------------

  private renderIds(camera: THREE.Camera, include: (entry: NodeEntry) => boolean, extra?: THREE.Mesh): Uint8Array {
    const saved: [THREE.Mesh, THREE.Material | THREE.Material[], boolean][] = [];
    for (const id in this.nodes) {
      const entry = this.nodes[id];
      const on = include(entry);
      for (const mesh of entry.meshes) {
        saved.push([mesh, mesh.material, mesh.visible]);
        mesh.material = this.idMaterials.get(mesh) as THREE.MeshBasicMaterial;
        mesh.visible = on;
      }
    }
    const pinsWereVisible = this.pinGroup.visible;
    this.pinGroup.visible = false;
    if (extra) this.scene.add(extra);
    const oldClear = new THREE.Color();
    this.renderer.getClearColor(oldClear);
    const oldAlpha = this.renderer.getClearAlpha();
    const environment = this.scene.environment;
    this.scene.environment = null;
    this.renderer.setRenderTarget(this.idTarget);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.scene, camera);
    const pixels = new Uint8Array(ID_SIZE * ID_SIZE * 4);
    this.renderer.readRenderTargetPixels(this.idTarget, 0, 0, ID_SIZE, ID_SIZE, pixels);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(oldClear, oldAlpha);
    this.scene.environment = environment;
    if (extra) this.scene.remove(extra);
    this.pinGroup.visible = pinsWereVisible;
    for (const [mesh, material, visible] of saved) {
      mesh.material = material;
      mesh.visible = visible;
    }
    return pixels;
  }

  private idAt(pixels: Uint8Array, index: number): number {
    return (pixels[index * 4] << 16) | (pixels[index * 4 + 1] << 8) | pixels[index * 4 + 2];
  }

  pick(clientX: number, clientY: number): Pick | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const u = (clientX - rect.left) / rect.width;
    const v = 1 - (clientY - rect.top) / rect.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    const pixels = this.renderIds(this.camera, (entry) => this.isSolid(entry));
    const cx = Math.floor(u * ID_SIZE);
    const cy = Math.floor(v * ID_SIZE);
    let best: string | null = null;
    let bestScore = Infinity;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= ID_SIZE || y >= ID_SIZE) continue;
        const nodeId = this.nodeByIdColor[this.idAt(pixels, y * ID_SIZE + x)];
        if (!nodeId) continue;
        // Nerves and vessels are a pixel or two wide, so they win over what lies behind them.
        const thin = THIN_LAYERS.includes(this.nodes[nodeId].layer);
        let score = dx * dx + dy * dy;
        if (!thin && score > 0) score += 100;
        if (score < bestScore) {
          bestScore = score;
          best = nodeId;
        }
      }
    }
    if (!best) return null;
    this.raycaster.setFromCamera(new THREE.Vector2(u * 2 - 1, v * 2 - 1), this.camera);
    const hits = this.raycaster.intersectObject(this.nodes[best].root, true);
    if (hits.length === 0) return { nodeId: best, point: null };
    // Report the point in right-limb coordinates, the ones the syllabus pins use.
    const point = hits[0].point;
    point.x = point.x * this.mirror;
    return { nodeId: best, point };
  }

  // Hide whatever currently forms the outside of the model, like reflecting the superficial layer.
  peel(keep: string[] = []): number {
    const centre = this.modelBox.getCenter(new THREE.Vector3());
    const size = this.modelBox.getSize(new THREE.Vector3());
    const probe = new THREE.OrthographicCamera(-size.x * 0.6, size.x * 0.6, size.y * 0.55, -size.y * 0.55, 0.01, 10);
    const outer = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      probe.position.set(centre.x + Math.sin(angle) * 3, centre.y, centre.z + Math.cos(angle) * 3);
      probe.lookAt(centre);
      probe.updateMatrixWorld();
      const pixels = this.renderIds(probe, (entry) => this.isSolid(entry));
      const counts: Record<string, number> = {};
      for (let p = 0; p < ID_SIZE * ID_SIZE; p++) {
        const nodeId = this.nodeByIdColor[this.idAt(pixels, p)];
        if (nodeId) counts[nodeId] = (counts[nodeId] ?? 0) + 1;
      }
      for (const nodeId in counts) {
        const layer = this.nodes[nodeId].layer;
        if (layer !== "muscle" && layer !== "fascia") continue;
        if (keep.includes(nodeId)) continue;
        // Only structures that are mostly uncovered from this side count as the outer layer.
        const exposed = counts[nodeId] / this.projectedPixels(this.nodes[nodeId].root, probe);
        if (counts[nodeId] >= 12 && exposed >= PEEL_EXPOSED_SHARE) outer.add(nodeId);
      }
    }
    this.hideNodes([...outer]);
    return outer.size;
  }

  // Area of an object's bounding box as seen by a camera, in id-buffer pixels.
  private projectedPixels(object: THREE.Object3D, camera: THREE.Camera): number {
    const box = new THREE.Box3().setFromObject(object);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          const corner = new THREE.Vector3(x, y, z).project(camera);
          minX = Math.min(minX, corner.x);
          maxX = Math.max(maxX, corner.x);
          minY = Math.min(minY, corner.y);
          maxY = Math.max(maxY, corner.y);
        }
      }
    }
    const width = ((maxX - minX) / 2) * ID_SIZE;
    const height = ((maxY - minY) / 2) * ID_SIZE;
    return Math.max(1, width * height);
  }

  // ---- camera -----------------------------------------------------------

  private boxOf(ids: string[], pins: PinSpec[]): THREE.Box3 {
    const box = new THREE.Box3();
    for (const id of ids) {
      if (this.nodes[id]) box.expandByObject(this.nodes[id].root);
    }
    for (const pin of pins) {
      box.expandByPoint(new THREE.Vector3(pin.pos[0], pin.pos[1], pin.pos[2]));
    }
    return box;
  }

  private placeCamera(centre: THREE.Vector3, direction: THREE.Vector3, radius: number): void {
    const fov = (this.camera.fov * Math.PI) / 180;
    const fit = Math.max(radius, 0.05) / Math.sin(fov / 2);
    const distance = Math.min(fit * 1.5, 5);
    this.camera.position.copy(centre).addScaledVector(direction.clone().normalize(), distance);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(centre);
    this.camera.updateMatrixWorld();
    this.controls.target.copy(centre);
  }

  private flyFrom(position: THREE.Vector3, target: THREE.Vector3): void {
    this.flight = {
      fromPos: position,
      fromTarget: target,
      toPos: this.camera.position.clone(),
      toTarget: this.controls.target.clone(),
      start: performance.now(),
    };
    this.camera.position.copy(position);
    this.controls.target.copy(target);
  }

  home(animate: boolean): void {
    const startPos = this.camera.position.clone();
    const startTarget = this.controls.target.clone();
    const sphere = this.modelBox.getBoundingSphere(new THREE.Sphere());
    this.placeCamera(sphere.center, new THREE.Vector3(-0.35, 0.1, 1), sphere.radius * 0.8);
    if (animate) this.flyFrom(startPos, startTarget);
  }

  // How much of the target can be seen past the skeleton from each direction.
  private bestDirection(targetIds: Set<string>, centre: THREE.Vector3, radius: number, random: boolean): THREE.Vector3 {
    const options: { direction: THREE.Vector3; score: number }[] = [];
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const direction = new THREE.Vector3(Math.sin(angle), 0.18, Math.cos(angle)).normalize();
      this.placeCamera(centre, direction, radius);
      const pixels = this.renderIds(this.camera, (entry) => targetIds.has(entry.id) || (entry.layer === "bone" && this.isShown(entry)));
      let score = 0;
      for (let p = 0; p < ID_SIZE * ID_SIZE; p++) {
        const nodeId = this.nodeByIdColor[this.idAt(pixels, p)];
        if (nodeId && targetIds.has(nodeId)) score += 1;
      }
      options.push({ direction, score });
    }
    options.sort((a, b) => b.score - a.score);
    if (!random) return options[0].direction;
    const good = options.filter((option) => option.score >= options[0].score * 0.7);
    return good[Math.floor(Math.random() * good.length)].direction;
  }

  // Remove soft tissue that sits between the camera and the target; ghost bone that does.
  private reveal(targetIds: Set<string>, pinHeads: THREE.Mesh | undefined, keep: Set<string>): { x: number; y: number } | null {
    const TARGET_EXTRA = 0xffffff;
    let centroid: { x: number; y: number } | null = null;
    for (let round = 0; round < 12; round++) {
      const mask = this.renderIds(this.camera, (entry) => targetIds.has(entry.id), pinHeads);
      const full = this.renderIds(this.camera, (entry) => targetIds.has(entry.id) || this.isSolid(entry), pinHeads);
      const blockers: Record<string, number> = {};
      let sumX = 0;
      let sumY = 0;
      let seen = 0;
      for (let p = 0; p < ID_SIZE * ID_SIZE; p++) {
        const wanted = this.idAt(mask, p);
        if (wanted === 0) continue;
        const got = this.idAt(full, p);
        if (got === wanted) {
          if (wanted !== TARGET_EXTRA) {
            sumX += p % ID_SIZE;
            sumY += Math.floor(p / ID_SIZE);
            seen += 1;
          }
          continue;
        }
        const blocker = this.nodeByIdColor[got];
        if (blocker && !targetIds.has(blocker) && !keep.has(blocker)) blockers[blocker] = (blockers[blocker] ?? 0) + 1;
      }
      if (seen > 0) centroid = { x: sumX / seen, y: sumY / seen };
      const names = Object.keys(blockers).filter((id) => blockers[id] >= 2);
      if (names.length === 0) break;
      for (const id of names) {
        if (this.nodes[id].layer === "bone") this.ghosted.add(id);
        else this.hidden.add(id);
      }
    }
    return centroid;
  }

  // Put a pin where the target is actually visible, closest to the middle of its visible area.
  private surfacePin(targetIds: Set<string>, centroid: { x: number; y: number }, label: string): PinSpec | null {
    const roots = [...targetIds].map((id) => this.nodes[id].root);
    const offsets = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [6, 6], [-6, -6], [6, -6], [-6, 6], [12, 0], [-12, 0], [0, 12], [0, -12]];
    for (const [dx, dy] of offsets) {
      const ndc = new THREE.Vector2(((centroid.x + dx + 0.5) / ID_SIZE) * 2 - 1, ((centroid.y + dy + 0.5) / ID_SIZE) * 2 - 1);
      this.raycaster.setFromCamera(ndc, this.camera);
      const hits = this.raycaster.intersectObjects(roots, true);
      if (hits.length === 0) continue;
      const toCamera = this.camera.position.clone().sub(hits[0].point).normalize();
      return { pos: hits[0].point.toArray() as Vec3, dir: toCamera.toArray() as Vec3, label };
    }
    return null;
  }

  // Frame a quiz target: choose an angle, dissect down to it, and pin it.
  present(rightTarget: Target, options: PresentOptions): void {
    const target = this.worldTarget(rightTarget);
    const startPos = this.camera.position.clone();
    const startTarget = this.controls.target.clone();
    this.clearMarks();
    this.resetDissection();
    const targetIds = new Set(target.nodes.filter((id) => this.nodes[id]));
    for (const id of targetIds) {
      this.layerVisible[this.nodes[id].layer] = true;
    }

    const box = this.boxOf([...targetIds], target.pins);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    let direction: THREE.Vector3;
    if (targetIds.size === 0 && target.pins.length > 0) {
      direction = new THREE.Vector3();
      for (const pin of target.pins) direction.add(new THREE.Vector3(pin.dir[0], pin.dir[1], pin.dir[2]));
      direction.normalize();
      if (options.random) {
        direction.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.9)).normalize();
      }
      this.placeCamera(sphere.center, direction, Math.max(sphere.radius, 0.09));
    } else {
      direction = this.bestDirection(targetIds, sphere.center, sphere.radius, options.random);
      if (options.random) {
        direction.add(new THREE.Vector3(Math.random() - 0.5, (Math.random() - 0.3) * 0.8, Math.random() - 0.5).multiplyScalar(0.5)).normalize();
      }
      this.placeCamera(sphere.center, direction, sphere.radius);
    }

    let pins = target.pins.map((pin) => ({ ...pin, label: options.label }));
    let heads: THREE.Mesh | undefined;
    if (pins.length > 0) {
      heads = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false }));
      // Sit the probe just proud of the surface so the pinned bone does not count as covering it.
      const first = pins[0];
      heads.position.set(first.pos[0] + first.dir[0] * 0.008, first.pos[1] + first.dir[1] * 0.008, first.pos[2] + first.dir[2] * 0.008);
    }
    const ownBones = new Set<string>();
    for (const pin of pins) {
      if (pin.node) ownBones.add(pin.node);
      for (const id of pin.keep ?? []) ownBones.add(id);
    }
    const centroid = this.reveal(targetIds, targetIds.size === 0 ? heads : undefined, ownBones);
    if (pins.length === 0 && targetIds.size === 1 && centroid) {
      const pin = this.surfacePin(targetIds, centroid, options.label);
      if (pin) pins = [pin];
    }
    if (options.highlight || targetIds.size > 1) this.setTint([...targetIds], "highlight");
    this.setPins(pins);
    this.applyState();
    this.flyFrom(startPos, startTarget);
  }

  // Explore view: keep everything in place but fade what is not selected.
  showcase(rightTarget: Target, label: string): void {
    const target = this.worldTarget(rightTarget);
    const startPos = this.camera.position.clone();
    const startTarget = this.controls.target.clone();
    this.clearMarks();
    const ids = target.nodes.filter((id) => this.nodes[id]);
    for (const id of ids) {
      this.layerVisible[this.nodes[id].layer] = true;
      this.hidden.delete(id);
    }
    const box = this.boxOf(ids, target.pins);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    if (ids.length > 0) {
      const direction = this.bestDirection(new Set(ids), sphere.center, sphere.radius, false);
      this.placeCamera(sphere.center, direction, sphere.radius);
      this.spotlight = new Set(ids);
      this.setTint(ids, "highlight");
    } else if (target.pins.length > 0) {
      const direction = new THREE.Vector3();
      for (const pin of target.pins) direction.add(new THREE.Vector3(pin.dir[0], pin.dir[1], pin.dir[2]));
      this.placeCamera(sphere.center, direction, Math.max(sphere.radius, 0.1));
      const bones = Object.keys(this.nodes).filter((id) => this.nodes[id].layer === "bone");
      this.spotlight = new Set(bones);
      // Some pins sit on a muscle or nerve rather than on bone; keep that structure solid too.
      for (const pin of target.pins) {
        const solid = [...(pin.keep ?? [])];
        if (pin.node) solid.push(pin.node);
        for (const id of solid) {
          if (!this.nodes[id]) continue;
          this.spotlight.add(id);
          this.layerVisible[this.nodes[id].layer] = true;
          this.hidden.delete(id);
        }
      }
    }
    this.setPins(target.pins.map((pin) => ({ ...pin, label })));
    this.applyState();
    this.flyFrom(startPos, startTarget);
  }

  markCorrect(rightTarget: Target): void {
    const target = this.worldTarget(rightTarget);
    this.setTint(target.nodes, "correct");
    if (target.pins.length > 0 && this.pinGroup.children.length === 0) {
      this.setPins(target.pins.map((pin) => ({ ...pin, label: "" })));
    }
  }

  // ---- pins -------------------------------------------------------------

  setPins(pins: PinSpec[]): void {
    for (const child of [...this.pinGroup.children]) {
      this.pinGroup.remove(child);
    }
    for (const spec of pins) {
      const pin = new THREE.Group();
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 1, 6),
        new THREE.MeshStandardMaterial({ color: 0xdfe5e8, metalness: 0.9, roughness: 0.25 }),
      );
      shaft.position.y = 0.5;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 20, 14),
        new THREE.MeshStandardMaterial({ color: PIN_COLOR, roughness: 0.35, depthTest: false, transparent: true }),
      );
      head.position.y = 1;
      head.renderOrder = 10;
      pin.add(shaft, head);
      if (spec.label !== "") {
        const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tagTexture(spec.label), depthTest: false, transparent: true }));
        // Offset on screen, not along the pin, so the tag never hides the pin head.
        tag.position.y = 1;
        tag.center.set(0.5, -0.45);
        tag.scale.set(0.9, 0.6, 1);
        tag.renderOrder = 11;
        pin.add(tag);
      }
      pin.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      pin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(spec.dir[0], spec.dir[1], spec.dir[2]).normalize());
      this.pinGroup.add(pin);
    }
  }

  private tagTexture(text: string): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 128;
    const context = canvas.getContext("2d") as CanvasRenderingContext2D;
    context.fillStyle = "#f2c230";
    context.beginPath();
    context.roundRect(8, 8, 176, 112, 18);
    context.fill();
    context.fillStyle = "#10262d";
    context.font = "700 76px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text, 96, 68);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  // ---- loop -------------------------------------------------------------

  private resize = (): void => {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private loop = (): void => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    if (this.flight) {
      const t = Math.min(1, (performance.now() - this.flight.start) / 650);
      const eased = t * t * (3 - 2 * t);
      this.camera.position.lerpVectors(this.flight.fromPos, this.flight.toPos, eased);
      this.controls.target.lerpVectors(this.flight.fromTarget, this.flight.toTarget, eased);
      if (t >= 1) this.flight = null;
    }
    this.controls.update();
    for (const pin of this.pinGroup.children) {
      // Pins keep a constant size on screen however far the camera is.
      const scale = Math.min(0.06, Math.max(0.004, this.camera.position.distanceTo(pin.position) * 0.035));
      pin.scale.set(scale, scale, scale);
    }
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    window.removeEventListener("resize", this.resize);
    this.controls.dispose();
    this.idTarget.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
