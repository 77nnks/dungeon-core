import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BUILDINGS, RULES, SPELLS, isBuildingKind } from '../config';
import type { BuildingKind, Tool } from '../config';
import type { Quality } from '../game/storage';
import type { Building, GameEvent, Simulation, Unit } from '../game/simulation';
import { CORE_CELL, CORE_POINT, FIRST_GOLD, GATE_CELL, SIZE, cellAt, inMap, isOpen, pointAt } from '../world/map';
import { BOARD_EYE, BOARD_TARGET, startingCamera } from './camera';
import { Effects } from './effects';
import { ModelKit, buildingModel, torchModel, unitModel } from './models';
import type { AnimatedModel, UnitModel } from './models';
import { CoreMonument, Gate, TerrainStage } from './terrain';

export interface Pick { cell: number; unit?: number }

interface Figure extends UnitModel {
  hp: T.Group;
  fill: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>;
  step: number;
  strike: number;
  yaw: number;
  direction: number;
  cell: number;
  slow?: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>;
}

interface Structure extends AnimatedModel {
  data: Building;
  shownLevel: number;
  baseHeight: number;
  age: number;
}

const up = new T.Vector3(0, 1, 0);
const panMin = new T.Vector3(-3, -8, -3);
const panMax = new T.Vector3(SIZE + 2, 8, SIZE + 2);
const glowReady = '#8cebba';
const glowInvalid = '#ff788c';

function tileFrame(color: string) {
  const p = 0.485;
  const l = 0.23;
  const material = new T.LineBasicMaterial({ color, transparent: true, opacity: 0.93, depthTest: true });
  const lines: number[] = [];
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      lines.push(x * (p - l), 0, z * p, x * p, 0, z * p, x * p, 0, z * p, x * p, 0, z * (p - l));
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(lines, 3));
  return new T.LineSegments(geometry, material);
}

function chevrons() {
  const shape = new T.Shape();
  shape.moveTo(-0.13, -0.08);
  shape.lineTo(-0.13, -0.02);
  shape.lineTo(0, 0.076);
  shape.lineTo(0.13, -0.02);
  shape.lineTo(0.13, -0.08);
  shape.lineTo(0, 0.009);
  shape.closePath();
  const geo = new T.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  const material = new T.MeshBasicMaterial({ color: '#bba5e9', transparent: true, opacity: 0.73, depthWrite: false });
  return new T.InstancedMesh(geo, material, SIZE * SIZE);
}

export class DungeonView {
  readonly renderer: T.WebGLRenderer;
  readonly controls: OrbitControls;
  private readonly scene = new T.Scene();
  private readonly camera = startingCamera(1);
  private readonly titleCamera = new T.PerspectiveCamera(39, 1, 0.08, 155);
  private readonly renderPass = new RenderPass(this.scene, this.titleCamera);
  private readonly bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.52, 0.39, 0.89);
  private readonly output = new OutputPass();
  private readonly composer: EffectComposer;
  private readonly kit = new ModelKit();
  private readonly terrain = new TerrainStage(this.kit);
  private readonly core = new CoreMonument(this.kit);
  private readonly gate = new Gate(this.kit);
  private readonly effects: Effects;
  private readonly titleRuins = new T.Group();
  private readonly titleFlames: T.Object3D[] = [];
  private readonly sconces: { cell: number; object: T.Group; flame: T.Object3D; light: T.PointLight }[] = [];
  private readonly key = new T.DirectionalLight('#e2cef9', 2.0);
  private readonly selected = tileFrame('#d1adff');
  private readonly hover = tileFrame(glowReady);
  private readonly previewMaterial = new T.MeshBasicMaterial({ color: glowReady, opacity: 0.26, transparent: true, depthWrite: false });
  private readonly range = new T.Mesh(new T.RingGeometry(0.98, 1, 64), new T.MeshBasicMaterial({
    color: glowReady, transparent: true, opacity: 0.56, side: T.DoubleSide, depthWrite: false,
  }));
  private readonly rally = new T.Mesh(new T.RingGeometry(0.31, 0.355, 32), new T.MeshBasicMaterial({
    color: '#8ed6cc', transparent: true, opacity: 0.67, side: T.DoubleSide, depthWrite: false,
  }));
  private readonly route = chevrons();
  private readonly ghost = new T.Group();
  private ghostKind: BuildingKind | null = null;
  private readonly structures = new Map<number, Structure>();
  private readonly figures = new Map<number, Figure>();
  private readonly visibleFigures = new Set<number>();
  private readonly slowGeometry = new T.RingGeometry(0.32, 0.364, 32);
  private readonly slowMaterial = new T.MeshBasicMaterial({ color: '#9eecd5', transparent: true, opacity: 0.7, depthWrite: false });
  private readonly hpPlane = new T.PlaneGeometry(1, 1);
  private readonly hpBack = new T.MeshBasicMaterial({ color: '#120d17', depthWrite: false });
  private readonly hpAllied = new T.MeshBasicMaterial({ color: '#80ddb3', depthWrite: false });
  private readonly hpEnemy = new T.MeshBasicMaterial({ color: '#ff7d74', depthWrite: false });
  private readonly ray = new T.Raycaster();
  private readonly scratch = new T.Vector3();
  private readonly direction = new T.Vector3();
  private readonly transform = new T.Object3D();
  private readonly hitSphere = new T.Sphere();
  private readonly mouse = new T.Vector2();
  private readonly focusTarget = new T.Vector3();
  private readonly resizeObserver: ResizeObserver;
  private game: Simulation | undefined;
  private revision = -1;
  private title = true;
  private focusing = false;
  private useBloom = true;
  private quality: Quality = 'high';
  private time = 0;
  private shadowTime = 0;
  private width = 1;
  private height = 1;

  constructor(readonly canvas: HTMLCanvasElement, overlay: HTMLElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.scene.background = new T.Color('#130f1e');
    this.scene.fog = new T.FogExp2('#151226', 0.024);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(...BOARD_TARGET);
    this.controls.mouseButtons = { LEFT: null, MIDDLE: T.MOUSE.PAN, RIGHT: null };
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.zoomSpeed = 0.91;
    this.controls.minDistance = 7.2;
    this.controls.maxDistance = 52;
    this.controls.minPolarAngle = 0.32;
    this.controls.maxPolarAngle = 1.25;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener('start', () => { this.focusing = false; });
    this.controls.update();

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.effects = new Effects(this.kit, overlay);
    this.makeLights();
    this.makeShrine();
    this.makeSconces();
    this.selected.visible = this.hover.visible = this.range.visible = this.rally.visible = false;
    this.range.rotation.x = this.rally.rotation.x = -Math.PI / 2;
    this.ghost.visible = false;
    this.route.frustumCulled = false;
    this.scene.add(this.terrain.object, this.core.object, this.gate.object, this.effects.object, this.titleRuins,
      this.selected, this.hover, this.range, this.ghost, this.rally, this.route);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.setQuality('high');
  }

  setGame(game: Simulation, title: boolean) {
    this.game = game;
    this.title = title;
    this.controls.enabled = !title;
    this.titleRuins.visible = title;
    this.rally.visible = this.route.visible = !title;
    this.effects.clear();
    for (const structure of this.structures.values()) this.scene.remove(structure.object);
    for (const figure of this.figures.values()) this.scene.remove(figure.object);
    this.structures.clear();
    this.figures.clear();
    this.camera.position.set(...BOARD_EYE);
    this.controls.target.set(...BOARD_TARGET);
    this.controls.update();
    this.focusing = false;
    this.revision = -1;
    this.key.shadow.needsUpdate = true;
    this.renderPass.camera = title ? this.titleCamera : this.camera;
    this.syncTerrain(game);
    this.mark(null, null, 'inspect', false);
  }

  setQuality(quality: Quality) {
    this.quality = quality;
    this.useBloom = quality !== 'low';
    this.bloom.strength = quality === 'high' ? 0.54 : 0.43;
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.key.shadow.mapSize.setScalar(quality === 'high' ? 1536 : 768);
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
    this.key.shadow.needsUpdate = true;
    this.effects.setDetail(quality === 'high' ? 1 : quality === 'medium' ? 0.74 : 0.49);
    this.resize();
  }

  get cameraCell() {
    const x = Math.round(this.controls.target.x);
    const z = Math.round(this.controls.target.z);
    return inMap(x, z) ? cellAt(x, z) : null;
  }

  focus(cell = CORE_CELL) {
    const { x, z } = pointAt(cell);
    this.focusTarget.set(x, 0, z);
    this.focusing = true;
  }

  moveCamera(keys: ReadonlySet<string>, dt: number) {
    if (keys.size === 0 || this.title) return;
    this.focusing = false;
    this.direction.subVectors(this.camera.position, this.controls.target);
    const rotate = Number(keys.has('KeyQ')) - Number(keys.has('KeyE'));
    if (rotate) this.direction.applyAxisAngle(up, rotate * 1.18 * dt);
    this.camera.position.copy(this.controls.target).add(this.direction);
    this.scratch.set(this.direction.x, 0, this.direction.z).normalize();
    this.direction.crossVectors(up, this.scratch).normalize();
    const factor = 6.2 * dt * Math.min(1.55, this.camera.position.distanceTo(this.controls.target) / 27);
    this.scratch.multiplyScalar((Number(keys.has('KeyS')) - Number(keys.has('KeyW'))) * factor);
    this.scratch.addScaledVector(this.direction, (Number(keys.has('KeyD')) - Number(keys.has('KeyA'))) * factor);
    this.controls.target.add(this.scratch);
    this.camera.position.add(this.scratch);
  }

  play(event: GameEvent) {
    this.effects.handle(event, event.type === 'mine' ? this.terrain.height(event.cell) : 0);
    if (event.type === 'mine' && this.game) this.syncTerrain(this.game);
    if (event.type === 'build' || event.type === 'upgrade' || event.type === 'summon') this.key.shadow.needsUpdate = true;
    if (event.type === 'hit' && event.attacker !== undefined) {
      const figure = this.figures.get(event.attacker);
      if (figure) {
        figure.strike = 0.24;
        figure.direction = Math.atan2(event.at.x - event.from.x, event.at.z - event.from.z);
      }
    }
  }

  pick(x: number, y: number, inspect: boolean): Pick | null {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse.set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2);
    this.ray.setFromCamera(this.mouse, this.camera);
    const terrain = this.terrain.pick(this.ray);
    if (!inspect) return terrain ? { cell: terrain.cell } : null;
    let best: Pick | null = terrain ? { cell: terrain.cell } : null;
    let range = terrain?.distance ?? Infinity;
    const check = (radius: number, cell: number, unit?: number) => {
      this.hitSphere.set(this.scratch, radius);
      if (!this.ray.ray.intersectSphere(this.hitSphere, this.direction)) return;
      const distance = this.direction.distanceTo(this.ray.ray.origin);
      if (distance < range) {
        range = distance;
        best = { cell, unit };
      }
    };
    for (const [id, figure] of this.figures) {
      this.scratch.copy(figure.object.position).y += figure.tall * 0.48;
      check(figure.tall * 0.41, figure.cell, id);
    }
    for (const [cell, structure] of this.structures) {
      if (structure.data.kind === 'spike') continue;
      this.scratch.copy(structure.object.position).y += structure.data.kind === 'turret' ? 0.66 : 0.42;
      check(0.38, cell);
    }
    this.scratch.set(CORE_POINT.x, 1.56, CORE_POINT.z);
    check(0.74, CORE_CELL);
    return best;
  }

  mark(selected: number | null, hover: number | null, tool: Tool, permitted: boolean) {
    this.selected.visible = !this.title && selected !== null && (hover !== selected || tool === 'inspect');
    if (selected !== null) {
      const at = pointAt(selected);
      this.selected.position.set(at.x, this.terrain.height(selected) + 0.045, at.z);
    }
    this.hover.visible = !this.title && hover !== null && (hover !== selected || tool !== 'inspect');
    this.ghost.visible = false;
    this.range.visible = false;
    if (hover === null || this.title) return;
    const at = pointAt(hover);
    this.hover.position.set(at.x, this.terrain.height(hover) + 0.047, at.z);
    const color = tool === 'inspect' ? '#d3beff' : permitted ? glowReady : glowInvalid;
    this.hover.material.color.set(color);
    let radius = 0;
    if (isBuildingKind(tool)) {
      if (this.ghostKind !== tool) {
        this.ghost.clear();
        const model = buildingModel(this.kit, tool, 1);
        model.object.traverse(part => {
          if (!(part instanceof T.Mesh)) return;
          part.material = this.previewMaterial;
          part.castShadow = part.receiveShadow = false;
          part.renderOrder = 8;
        });
        this.ghost.add(model.object);
        this.ghostKind = tool;
      }
      this.previewMaterial.color.set(color);
      this.ghost.position.set(at.x, this.terrain.height(hover), at.z);
      this.ghost.visible = true;
      const data = BUILDINGS[tool];
      if ('reach' in data) radius = data.reach;
    }
    if (tool === 'burst' || tool === 'regen') radius = SPELLS[tool].reach;
    if (radius > 0) {
      this.range.visible = true;
      this.range.material.color.set(color);
      this.range.position.set(at.x, 0.081, at.z);
      this.range.scale.setScalar(radius);
    }
  }

  draw(elapsed: number, paused: boolean) {
    const game = this.game;
    if (!game) return;
    const dt = Math.min(elapsed, 0.08);
    this.time += dt;
    this.syncTerrain(game);
    if (this.time >= this.shadowTime && (this.title || !paused)) {
      this.shadowTime = this.time + 0.21;
      this.key.shadow.needsUpdate = true;
    }
    if (this.title) {
      const t = this.time;
      this.titleCamera.position.set(17.9 + 0.23 * Math.sin(t * 0.2), 5.1 + 0.12 * Math.sin(t * 0.29), 19.9);
      this.titleCamera.lookAt(CORE_POINT.x - 0.09, 1.48, CORE_POINT.z);
      this.titleCamera.updateMatrixWorld();
      for (const [i, flame] of this.titleFlames.entries()) {
        flame.scale.y = 0.90 + Math.cos(t * 8 + i) * 0.20;
        flame.rotation.z = Math.sin(t * 4 + i) * 0.22;
      }
    } else {
      if (this.focusing) {
        this.scratch.subVectors(this.focusTarget, this.controls.target);
        if (this.scratch.lengthSq() < 0.001) this.focusing = false;
        this.scratch.multiplyScalar(1 - Math.exp(-7 * dt));
        this.controls.target.add(this.scratch);
        this.camera.position.add(this.scratch);
      }
      this.scratch.copy(this.controls.target).clamp(panMin, panMax)
        .sub(this.controls.target);
      this.controls.target.add(this.scratch);
      this.camera.position.add(this.scratch);
      this.controls.update(dt);
      this.camera.updateMatrixWorld();
    }
    const camera = this.title ? this.titleCamera : this.camera;
    this.core.animate(this.time, game.state.coreHp / RULES.coreHp);
    this.gate.animate(this.time);
    for (const [i, { object, flame, light }] of this.sconces.entries()) {
      if (!object.visible) continue;
      flame.rotation.z = Math.sin(this.time * 6.1 + i) * 0.22;
      flame.scale.y = 0.81 + Math.sin(this.time * 10 + i * 2) * 0.1;
      light.intensity = 5.8 + Math.cos(this.time * 7 + i) * 0.75;
    }
    this.route.material.color.set(game.phase === 'defense' ? '#ed9d79' : '#bba5e9');
    const guard = pointAt(game.state.guard);
    this.rally.position.set(guard.x, 0.073, guard.z);
    this.rally.material.opacity = 0.64 + Math.sin(this.time * 2.15) * 0.17;
    this.syncBuildings(game, dt);
    this.syncUnits(game, camera, paused ? 0 : dt);
    this.effects.update(this.time, paused ? 0 : dt, camera, this.width, this.height);
    this.renderFrame(dt);
  }

  capture() {
    this.renderFrame(0);
    return new Promise<Blob | null>(resolve => this.canvas.toBlob(resolve, 'image/png'));
  }

  private renderFrame(dt: number) {
    if (this.useBloom) this.composer.render(dt);
    else this.renderer.render(this.scene, this.title ? this.titleCamera : this.camera);
  }

  placeLabel(node: HTMLElement, cell: number, height: number) {
    const at = pointAt(cell);
    this.scratch.set(at.x, height, at.z).project(this.camera);
    const x = (this.scratch.x + 1) * this.width / 2;
    const y = (1 - this.scratch.y) * this.height / 2;
    node.hidden = this.scratch.z <= 0 || this.scratch.z >= 1 || x < 4 || x > this.width - 4 || y < 6 || y > this.height - 6;
    if (!node.hidden) node.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
  }

  placeLabels(labels: { core: HTMLElement; gate: HTMLElement; ore: HTMLElement; placement: HTMLElement }, guide: number | null) {
    this.placeLabel(labels.core, CORE_CELL, 3.25);
    this.placeLabel(labels.gate, GATE_CELL, 2.58);
    if (guide === FIRST_GOLD) this.placeLabel(labels.ore, FIRST_GOLD, this.terrain.height(FIRST_GOLD) + 0.72);
    else labels.ore.hidden = true;
    if (guide !== null && guide !== FIRST_GOLD) this.placeLabel(labels.placement, guide, 0.79);
    else labels.placement.hidden = true;
  }

  dispose() {
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.terrain.dispose();
    this.core.dispose();
    this.gate.dispose();
    this.effects.dispose();
    this.kit.dispose();
    this.selected.geometry.dispose();
    this.selected.material.dispose();
    this.hover.geometry.dispose();
    this.hover.material.dispose();
    this.previewMaterial.dispose();
    for (const mesh of [this.range, this.rally, this.route]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.route.dispose();
    this.hpPlane.dispose();
    this.slowGeometry.dispose();
    this.slowMaterial.dispose();
    for (const material of [this.hpBack, this.hpAllied, this.hpEnemy]) material.dispose();
    this.key.shadow.dispose();
    this.bloom.dispose();
    this.output.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }

  private resize() {
    this.width = Math.max(1, this.canvas.clientWidth);
    this.height = Math.max(1, this.canvas.clientHeight);
    const ratio = Math.min(devicePixelRatio || 1, this.quality === 'high' ? 1.45 : this.quality === 'medium' ? 1 : 0.80);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    const offset = this.width > 900 ? -this.width * 0.215 : -this.width * 0.18;
    this.titleCamera.setViewOffset(this.width, this.height, offset, -this.height * 0.048, this.width, this.height);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(this.width, this.height);
    const bloomScale = this.quality === 'high' ? 0.79 : 0.55;
    this.bloom.setSize(this.width * ratio * bloomScale, this.height * ratio * bloomScale);
  }

  private makeLights() {
    this.scene.add(new T.HemisphereLight('#c8c2f4', '#78505c', 1.71));
    const fill = new T.DirectionalLight('#f1ac93', 0.91);
    fill.position.set(26, 9, -4);
    this.scene.add(fill);
    this.key.position.set(6, 16, 22);
    this.key.target.position.set(11, 0, 11);
    this.key.castShadow = true;
    this.key.shadow.autoUpdate = false;
    Object.assign(this.key.shadow.camera, { left: -19, right: 19, top: 17, bottom: -17, near: 0.4, far: 58 });
    this.key.shadow.camera.updateProjectionMatrix();
    this.key.shadow.bias = -0.00026;
    this.key.shadow.normalBias = 0.037;
    this.key.shadow.radius = 2.4;
    this.scene.add(this.key, this.key.target);
  }

  private makeShrine() {
    const positions = [[9.25, 12.2], [14.77, 12.56], [10.2, 16.22], [15.15, 15.4]];
    for (const [i, [x, z]] of positions.entries()) {
      const torch = torchModel(this.kit, i < 2 ? 1.51 : 1.84);
      torch.object.position.set(x, 0.11, z);
      this.titleRuins.add(torch.object);
      this.titleFlames.push(torch.moving);
      const light = new T.PointLight('#ffa365', i < 2 ? 7.9 : 6.3, 5.4);
      light.position.set(x, i < 2 ? 2.16 : 2.43, z);
      this.titleRuins.add(light);
    }
    for (const [x, z, height] of [[8.75, 9.65, 4.2], [12.95, 8.85, 4.75], [15.3, 9.15, 3.8], [7.15, 13.5, 4.2]]) {
      const column = new T.Group();
      column.position.set(x, 0.65, z);
      const granite = this.kit.material('#403342');
      const ridge = this.kit.material('#56444a', 'metal');
      this.kit.place(column, this.kit.stone, granite, 0, 0.20, 0, 1.11, 0.40, 1.07);
      for (let y = 0.58; y < height; y += 0.64) {
        const stone = this.kit.place(column, this.kit.column, granite, 0, y, 0, 0.53 - y * 0.027, 0.67, 0.51);
        stone.rotation.y = y * 0.07;
      }
      this.kit.place(column, this.kit.stone, ridge, 0, height, 0, 0.97, 0.18, 0.92);
      this.kit.place(column, this.kit.rock, granite, 0, height + 0.29, 0, 0.54, 0.35, 0.49);
      this.titleRuins.add(column);
    }
  }

  private makeSconces() {
    for (const [cell, x, z] of [[cellAt(7, 7), 7.36, 7.0], [cellAt(11, 9), 11, 9.4]]) {
      const { object, moving: flame } = torchModel(this.kit, 0.58);
      object.position.set(x, 0.60, z);
      object.scale.setScalar(0.78);
      const light = new T.PointLight('#ffb175', 5.8, 4.1, 2);
      light.position.y = 1.02;
      object.add(light);
      this.sconces.push({ cell, object, flame, light });
      this.scene.add(object);
    }
  }

  private syncTerrain(game: Simulation) {
    if (this.revision === game.mapRevision) return;
    this.terrain.update(game);
    this.routeFor(game);
    this.key.shadow.needsUpdate = true;
    for (const sconce of this.sconces) sconce.object.visible = !isOpen(game.state.map[sconce.cell]);
    this.revision = game.mapRevision;
  }

  private routeFor(game: Simulation) {
    const cells = game.route;
    const count = Math.max(0, cells.length - 2);
    for (let index = 0; index < count; index += 1) {
      const from = pointAt(cells[index]);
      const end = pointAt(cells[index + 1]);
      this.transform.position.set(from.x * 0.31 + end.x * 0.69, 0.061, from.z * 0.31 + end.z * 0.69);
      this.transform.rotation.set(0, Math.atan2(from.x - end.x, from.z - end.z), 0);
      this.transform.updateMatrix();
      this.route.setMatrixAt(index, this.transform.matrix);
    }
    this.route.count = count;
    this.route.instanceMatrix.needsUpdate = true;
  }

  private syncBuildings(game: Simulation, dt: number) {
    for (const data of game.state.buildings) {
      let structure = this.structures.get(data.cell);
      if (!structure || structure.shownLevel !== data.level) {
        if (structure) this.scene.remove(structure.object);
        const model = buildingModel(this.kit, data.kind, data.level);
        const at = pointAt(data.cell);
        model.object.position.set(at.x, 0.041, at.z);
        model.object.rotation.y = (data.cell % 4) * Math.PI / 2;
        structure = { ...model, data, shownLevel: data.level, baseHeight: model.moving?.position.y ?? 0, age: this.title ? 1 : 0.13 };
        this.structures.set(data.cell, structure);
        this.scene.add(model.object);
      }
      if (structure.age < 1) {
        structure.age = Math.min(1, structure.age + dt * 2.7);
        const size = 1 - (1 - structure.age) ** 3;
        structure.object.scale.set(size, size, size);
      }
      const moving = structure.moving;
      if (!moving) continue;
      const progress = this.time + data.cell * 0.21;
      if (data.kind === 'spike') {
        const interval = BUILDINGS.spike.interval;
        moving.position.y = data.cooldown > interval - 0.32 ? 0.22 + Math.sin((interval - data.cooldown) * 7) * 0.13 : 0;
      } else if (data.kind === 'flame') {
        moving.scale.y = data.cooldown > BUILDINGS.flame.interval - 0.52 ? 0.42 + Math.sin(progress * 23) * 0.17 : 0.18 + Math.sin(progress * 6) * 0.03;
      } else {
        moving.rotation.y = progress * (data.kind === 'turret' ? 0.86 : 0.61);
        moving.position.y = structure.baseHeight + Math.sin(progress * 1.91) * 0.075;
      }
    }
  }

  private syncUnits(game: Simulation, camera: T.Camera, dt: number) {
    const active = this.visibleFigures;
    active.clear();
    for (const team of [game.state.monsters, game.enemies] as const) {
      for (const data of team) {
        active.add(data.id);
        const figure = this.figures.get(data.id) ?? this.makeFigure(data);
        const dx = data.x - figure.object.position.x;
        const dz = data.z - figure.object.position.z;
        const moving = Math.hypot(dx, dz) > 0.036;
        const responsiveness = 1 - Math.exp(-dt * 20);
        const variance = (data.id * 2.399) % (Math.PI * 2);
        figure.cell = data.cell;
        figure.object.position.x += (dx + Math.sin(variance) * 0.12) * responsiveness;
        figure.object.position.z += (dz + Math.cos(variance) * 0.12) * responsiveness;
        if (figure.strike > 0) figure.strike = Math.max(0, figure.strike - dt);
        else if (moving) figure.direction = Math.atan2(dx, dz);
        const turn = Math.atan2(Math.sin(figure.direction - figure.yaw), Math.cos(figure.direction - figure.yaw));
        figure.yaw += turn * responsiveness;
        figure.body.rotation.y = figure.yaw;
        figure.body.rotation.x = Math.sin((figure.strike / 0.24) * Math.PI) * 0.41;
        figure.step += dt * (moving ? 13 : 3);
        figure.body.position.y = data.kind === 'imp' ? 0.12 + Math.sin(figure.step) * 0.055 : moving ? Math.abs(Math.sin(figure.step)) * 0.045 : 0;
        if (data.kind === 'slime') figure.body.scale.y = 0.93 + Math.sin(figure.step) * (moving ? 0.14 : 0.07);
        if (figure.slow && data.team === 'enemy') figure.slow.visible = data.slow > 0;
        for (const [i, foot] of figure.feet.entries()) foot.rotation.x = Math.sin(figure.step + i * Math.PI) * (moving ? 0.40 : 0.055);
        figure.hp.quaternion.copy(camera.quaternion);
        figure.hp.visible = data.hp < data.maxHp || data.kind === 'hero';
        const ratio = data.hp / data.maxHp;
        figure.fill.scale.x = ratio * 0.49;
        figure.fill.position.x = (ratio - 1) * 0.245;
      }
    }
    for (const [id, figure] of this.figures) {
      if (active.has(id)) continue;
      this.scene.remove(figure.object);
      this.figures.delete(id);
    }
  }

  private makeFigure(unit: Unit) {
    const model = unitModel(this.kit, unit);
    model.object.position.set(unit.x, 0.055, unit.z);
    const hp = new T.Group();
    hp.position.y = model.tall + 0.14;
    const back = new T.Mesh(this.hpPlane, this.hpBack);
    const fill = new T.Mesh(this.hpPlane, unit.team === 'monster' ? this.hpAllied : this.hpEnemy);
    back.scale.set(0.54, 0.054, 1);
    fill.scale.set(0.49, 0.029, 1);
    fill.position.z = 0.004;
    hp.add(back, fill);
    model.object.add(hp);
    const figure: Figure = { ...model, hp, fill, step: unit.id, strike: 0, yaw: 0, direction: 0, cell: unit.cell };
    if (unit.team === 'enemy') {
      figure.slow = new T.Mesh(this.slowGeometry, this.slowMaterial);
      figure.slow.rotation.x = -Math.PI / 2;
      figure.slow.position.y = 0.022;
      figure.slow.visible = false;
      model.object.add(figure.slow);
    }
    this.figures.set(unit.id, figure);
    this.scene.add(figure.object);
    return figure;
  }
}
