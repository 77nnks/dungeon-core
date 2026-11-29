import * as T from 'three';
import { AREA, CORE_POINT, GATE_POINT, SIZE, isOpen, pointAt, seeded } from '../world/map';
import { ModelKit, slabGeometry, torchModel } from './models';
import type { Simulation } from '../game/simulation';

const floorColors = ['#5f5269', '#635568', '#5a5569', '#655974', '#574960'];
const rockColors = ['#343142', '#3c3850', '#423a4f', '#323040', '#423e52', '#393546'];
const floorY = 0.048;

const quad = new T.Plane(new T.Vector3(0, 1, 0), -floorY);

function instanced(geometry: T.BufferGeometry, material: T.Material, count: number) {
  const mesh = new T.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function stoneGrain() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const random = seeded(859322);
  const grain = ctx.createImageData(128, 128);
  for (let pixel = 0; pixel < grain.data.length; pixel += 4) {
    const value = 205 + Math.floor(random() * 51);
    grain.data[pixel] = value;
    grain.data[pixel + 1] = value;
    grain.data[pixel + 2] = value;
    grain.data[pixel + 3] = 255;
  }
  ctx.putImageData(grain, 0, 0);
  ctx.strokeStyle = 'rgba(50,37,58,0.16)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 11; i += 1) {
    const x = random() * 128;
    const y = random() * 128;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + random() * 7, y + random() * 9);
    ctx.lineTo(x + random() * 13, y + 6 + random() * 7);
    ctx.stroke();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

export class TerrainStage {
  readonly object = new T.Group();
  private readonly slabs = slabGeometry(0.99, 0.99, 0.15, 0.09, 0.035);
  private readonly cliff = slabGeometry(0.995, 0.995, 1, 0.17, 0.055);
  private readonly edge = slabGeometry(SIZE + 0.65, SIZE + 0.65, 2.85, 1.45, 0.11);
  private readonly groundGeo = new T.PlaneGeometry(180, 180);
  private readonly foundation = new T.MeshStandardMaterial({ color: '#201928', roughness: 0.99 });
  private readonly grain = stoneGrain();
  private readonly moonStone = new T.MeshStandardMaterial({ color: '#fff', roughness: 0.95, map: this.grain });
  private readonly oreGlow = new T.MeshStandardMaterial({ color: '#fff', roughness: 0.34, metalness: 0.36, emissive: '#49242f', emissiveIntensity: 0.55 });
  private readonly floors = instanced(this.slabs, this.moonStone, AREA);
  private readonly rocks = instanced(this.cliff, this.moonStone, AREA);
  private readonly crests: T.InstancedMesh;
  private readonly ore: T.InstancedMesh;
  private readonly crevices: T.InstancedMesh;
  private readonly scree: T.InstancedMesh;
  private readonly transform = new T.Object3D();
  private readonly tint = new T.Color();
  private readonly floorHit = new T.Vector3();
  private readonly rockCells: number[] = [];
  private readonly rocksHeight = new Float32Array(AREA);

  constructor(private kit: ModelKit) {
    this.crests = instanced(kit.rock, this.moonStone, AREA);
    this.ore = instanced(kit.octa, this.oreGlow, AREA * 3);
    this.crevices = instanced(kit.rock, kit.material('#da5324', 'stone', 1.08), 58);
    this.scree = instanced(kit.rock, this.moonStone, 148);
    const base = new T.Mesh(this.edge, this.foundation);
    base.position.set(SIZE / 2 - 0.5, -1.68, SIZE / 2 - 0.5);
    base.receiveShadow = true;
    base.castShadow = true;
    const ground = new T.Mesh(this.groundGeo, this.kit.material('#1c1222'));
    ground.rotateX(-Math.PI / 2);
    ground.position.y = -3.43;
    ground.receiveShadow = true;
    this.ore.castShadow = false;
    this.crestDetails();
    this.object.add(ground, base, this.floors, this.rocks, this.crests, this.ore, this.crevices, this.scree);
  }

  update(game: Simulation) {
    const random = seeded(game.state.seed ^ 0x51e31da);
    let floorCount = 0;
    let rockCount = 0;
    let oreCount = 0;
    for (let cell = 0; cell < AREA; cell += 1) {
      const { x, z } = pointAt(cell);
      const variation = random();
      const detail = random();
      const rotation = random() - 0.5;
      const skew = random() - 0.5;
      const kind = game.state.map[cell];

      if (isOpen(kind)) {
        this.rocksHeight[cell] = floorY;
        this.instance(this.floors, floorCount++, x, -0.03, z, 1, 1, 1, Math.round(variation * 4) * Math.PI / 2,
          this.tint.set(floorColors[Math.floor(detail * floorColors.length)]).multiplyScalar(kind === 'gate' ? 1.48 : 1.13));
        continue;
      }
      const facingFloor = game.isExposed(cell);
      const boundary = x === 0 || z === 0 || x === SIZE - 1 || z === SIZE - 1;
      const height = facingFloor ? 0.58 + variation * 0.48 : 0.86 + variation * (boundary ? 1.35 : 0.79);
      const oreHere = (kind === 'gold' || kind === 'mana') && facingFloor;
      this.rocksHeight[cell] = height;
      this.rockCells[rockCount] = cell;
      const tint = this.tint.set(rockColors[Math.floor(detail * rockColors.length)]).multiplyScalar(facingFloor ? 1.21 : 0.87);
      this.instance(this.rocks, rockCount, x, height * 0.5 - 0.065, z,
        0.94 + variation * 0.085, height + 0.13, 0.91 + detail * 0.10, rotation * 0.2, tint);
      this.instance(this.crests, rockCount++, x + skew * 0.19, height - 0.1, z + rotation * 0.19,
        0.30 + detail * 0.24, 0.12 + variation * 0.08, 0.28 + variation * 0.21, detail * 5,
        tint.multiplyScalar(0.9), rotation * 0.22);
      if (!oreHere) continue;

      this.tint.set(kind === 'gold' ? '#ffd37c' : '#aa72ff');
      for (let i = 0; i < 3; i += 1) {
        const angle = i * 2.09 + detail * 8;
        const scale = i === 0 ? 1.17 : 0.72;
        this.instance(this.ore, oreCount++, x + Math.sin(angle) * 0.23, height + 0.065 + i * 0.012,
          z + Math.cos(angle) * 0.24, 0.11 * scale, 0.22 * scale, 0.095 * scale, angle, this.tint, 0.32 - i * 0.28);
      }
    }

    this.rockCells.length = rockCount;
    this.flush(this.floors, floorCount);
    this.flush(this.rocks, rockCount);
    this.flush(this.crests, rockCount);
    this.flush(this.ore, oreCount);
  }

  height(cell: number) {
    return this.rocksHeight[cell];
  }

  pick(ray: T.Raycaster) {
    const rock = ray.intersectObject(this.rocks, false)[0];
    if (rock?.instanceId !== undefined) return { cell: this.rockCells[rock.instanceId], distance: rock.distance };
    if (!ray.ray.intersectPlane(quad, this.floorHit)) return null;
    const x = Math.round(this.floorHit.x);
    const z = Math.round(this.floorHit.z);
    if (x < 0 || x >= SIZE || z < 0 || z >= SIZE) return null;
    return { cell: z * SIZE + x, distance: this.floorHit.distanceTo(ray.ray.origin) };
  }

  dispose() {
    for (const mesh of [this.floors, this.rocks, this.crests, this.ore, this.crevices, this.scree]) mesh.dispose();
    for (const geometry of [this.slabs, this.cliff, this.edge, this.groundGeo]) geometry.dispose();
    for (const material of [this.foundation, this.moonStone, this.oreGlow]) material.dispose();
    this.grain.dispose();
  }

  private crestDetails() {
    const random = seeded(0x4f5622c1);
    let fissures = 0;
    let rocks = 0;
    for (let side = 0; side < 4; side += 1) {
      const axis = side % 2 === 0;
      const edge = side < 2 ? SIZE - 0.25 : -0.78;
      const sign = side < 2 ? 1 : -1;
      for (let i = 0; i < 14; i += 1) {
        const step = i * 1.73;
        const outer = edge + sign * (0.95 + Math.sin(i * 0.85) * 0.65);
        this.instance(this.crevices, fissures++, axis ? step : outer, -3.38, axis ? outer : step,
          0.78 + random() * 0.80, 0.055, 0.06 + random() * 0.24, (axis ? 0 : Math.PI / 2) + Math.sin(i) * 0.37,
          this.tint.set(i % 3 === 0 ? '#ffa553' : '#aa4835'));
      }
      for (let i = 0; i < 36; i += 1) {
        const step = -2 + random() * (SIZE + 4);
        const outer = edge + sign * (random() * 5.4);
        const scale = 0.17 + random() * 1.1;
        const y = -3.15 + random() * 0.41 + scale * 0.44;
        this.instance(this.scree, rocks++, axis ? step : outer, y, axis ? outer : step,
          scale * (0.7 + random()), scale * (0.53 + random() * 1.2), scale,
          random() * Math.PI * 2, this.tint.set(rockColors[Math.floor(random() * rockColors.length)]).multiplyScalar(0.72));
      }
    }
    this.flush(this.crevices, fissures);
    this.flush(this.scree, rocks);
  }

  private instance(mesh: T.InstancedMesh, index: number, x: number, y: number, z: number,
    sx: number, sy: number, sz: number, yaw: number, color: T.Color, tilt = 0) {
    const transform = this.transform;
    transform.position.set(x, y, z);
    transform.scale.set(sx, sy, sz);
    transform.rotation.set(0, yaw, tilt);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
    mesh.setColorAt(index, color);
  }

  private flush(mesh: T.InstancedMesh, count: number) {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}

function crystalGeometry() {
  const positions: number[] = [];
  const colors: number[] = [];
  const tones = ['#7637c3', '#a754f9', '#371960', '#dbc0fd', '#8441bc', '#362268'];
  const top = new T.Vector3(0.21, 1.43, 0.02);
  const bottom = new T.Vector3(-0.07, -1.03, -0.02);
  const mid = Array.from({ length: 6 }, (_, i) => {
    const a = i * Math.PI / 3;
    const radius = i % 2 === 0 ? 0.56 : 0.46;
    return new T.Vector3(Math.cos(a) * radius, Math.sin(i * 2.3) * 0.17 - 0.08, Math.sin(a) * radius);
  });
  const neck = mid.map((p, i) => new T.Vector3(p.x * 0.69 + 0.10, 0.73 + Math.sin(i * 2.3) * 0.11, p.z * 0.75));

  const triangle = (a: T.Vector3, b: T.Vector3, c: T.Vector3, hex: string, value: number) => {
    const tint = new T.Color(hex).multiplyScalar(value);
    for (const p of [a, b, c]) {
      positions.push(p.x, p.y, p.z);
      colors.push(tint.r, tint.g, tint.b);
    }
  };
  for (let i = 0; i < mid.length; i += 1) {
    const j = (i + 1) % mid.length;
    triangle(neck[j], neck[i], top, tones[i], 1.15);
    triangle(mid[i], neck[i], neck[j], tones[i], 1.0);
    triangle(mid[i], neck[j], mid[j], tones[i], 0.77);
    triangle(mid[i], mid[j], bottom, tones[i], 0.66);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function sigilTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(256, 256);
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  for (const radius of [111, 152, 190, 224]) {
    ctx.lineWidth = radius === 190 ? 3 : 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 2;
  for (let i = 0; i < 24; i += 1) {
    ctx.save();
    ctx.rotate(i * Math.PI / 12);
    ctx.beginPath();
    ctx.moveTo(162, 0);
    ctx.lineTo(174, -7);
    ctx.lineTo(183, 0);
    ctx.lineTo(174, 7);
    ctx.lineTo(162, 0);
    if (i % 3 === 0) {
      ctx.moveTo(204, 0);
      ctx.lineTo(239, 0);
      ctx.fillRect(206, -2, 5, 4);
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath();
  for (let i = 0; i <= 12; i += 1) {
    const a = i * Math.PI / 6;
    const r = i % 2 === 0 ? 147 : 112;
    if (i === 0) ctx.moveTo(r, 0);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.stroke();
  return new T.CanvasTexture(canvas);
}

export class CoreMonument {
  readonly object = new T.Group();
  private readonly geometry = crystalGeometry();
  private readonly edges = new T.EdgesGeometry(this.geometry, 25);
  private readonly litEdges = new T.LineBasicMaterial({ color: '#c690ff', transparent: true, opacity: 0.52, blending: T.AdditiveBlending });
  private readonly quartz = new T.MeshPhysicalMaterial({
    color: '#e2c6ff', vertexColors: true, roughness: 0.27, metalness: 0.30, clearcoat: 0.45,
    emissive: '#6b24cc', emissiveIntensity: 0.56, flatShading: true, side: T.DoubleSide,
  });
  private readonly crystal = new T.Group();
  private readonly satellites = new T.Group();
  private readonly moon = new T.PointLight('#a259ff', 22, 7.4, 2);
  private readonly sigil = sigilTexture();
  private readonly sigilPlane = new T.PlaneGeometry(3.24, 3.24);
  private readonly sigilMat = new T.MeshBasicMaterial({
    color: '#be89ff', map: this.sigil, transparent: true, opacity: 0.88, depthWrite: false, blending: T.AdditiveBlending,
  });
  private readonly ring = new T.Mesh(this.sigilPlane, this.sigilMat);
  private readonly purple = new T.Color('#9145ff');
  private readonly ember = new T.Color('#fe4b55');

  constructor(kit: ModelKit) {
    this.object.position.set(CORE_POINT.x, 0, CORE_POINT.z);
    kit.place(this.object, kit.column, kit.material('#252233'), 0, 0.139, 0, 0.94, 0.24, 0.94);
    kit.place(this.object, kit.column, kit.material('#695062', 'metal'), 0, 0.274, 0, 0.84, 0.063, 0.84);
    kit.place(this.object, kit.column, kit.material('#353047'), 0, 0.379, 0, 0.695, 0.15, 0.695);
    kit.place(this.object, kit.column, kit.material('#592d88', 'metal', 1.6), 0, 0.46, 0, 0.52, 0.041, 0.52);
    for (let i = 0; i < 8; i += 1) {
      const a = i * Math.PI / 4;
      const monolith = kit.place(this.object, kit.stone, kit.material('#514051'), Math.cos(a) * 0.85, 0.25,
        Math.sin(a) * 0.85, 0.17, 0.32, 0.25);
      monolith.rotation.y = -a;
      kit.place(this.object, kit.octa, kit.material('#b274fd', 'metal', 1.7), Math.cos(a) * 0.86, 0.435, Math.sin(a) * 0.86, 0.052, 0.083, 0.052);
    }
    const crystal = new T.Mesh(this.geometry, this.quartz);
    crystal.castShadow = true;
    crystal.add(new T.LineSegments(this.edges, this.litEdges));
    this.crystal.add(crystal);
    for (let i = 0; i < 7; i += 1) {
      const piece = kit.place(this.satellites, kit.octa, kit.material(i % 2 === 0 ? '#a45bff' : '#c893ff', 'metal', 1.25),
        Math.cos(i * 2.399) * (0.77 + i * 0.055), 0.74 + (i % 4) * 0.37,
        Math.sin(i * 2.399) * (0.77 + i * 0.055), 0.064 + (i % 3) * 0.026, 0.20 + (i % 3) * 0.072, 0.076);
      piece.rotation.set(i * 0.15, 0, i * 0.56);
      piece.castShadow = false;
    }
    this.moon.position.y = 1.63;
    this.ring.rotateX(-Math.PI / 2);
    this.ring.position.y = 0.067;
    this.object.add(this.crystal, this.satellites, this.ring, this.moon);
  }

  animate(time: number, ratio: number) {
    const pulse = Math.sin(time * 1.45);
    this.crystal.position.y = 1.80 + Math.sin(time * 1.15) * 0.11;
    this.crystal.rotation.set(0.079, time * 0.21, -0.091);
    this.satellites.rotation.y = -time * 0.157;
    this.satellites.position.y = Math.sin(time * 1.43) * 0.11;
    this.ring.rotation.z = -time * 0.07;
    this.sigilMat.opacity = 0.72 + pulse * 0.14;
    this.quartz.emissive.copy(this.purple).lerp(this.ember, Math.max(0, 1 - ratio * 1.72));
    this.quartz.emissiveIntensity = 0.46 + pulse * 0.09;
    this.moon.color.copy(this.quartz.emissive);
    this.moon.intensity = 22 + pulse * 3.5;
  }

  dispose() {
    this.geometry.dispose();
    this.edges.dispose();
    this.litEdges.dispose();
    this.quartz.dispose();
    this.sigil.dispose();
    this.sigilPlane.dispose();
    this.sigilMat.dispose();
  }
}

export class Gate {
  readonly object = new T.Group();
  private readonly arch = new T.TorusGeometry(0.71, 0.147, 5, 11, Math.PI);
  private readonly fire: T.Object3D[] = [];
  private readonly light = new T.PointLight('#ffaa50', 19, 6.5, 2);

  constructor(kit: ModelKit) {
    this.object.position.set(GATE_POINT.x, 0, GATE_POINT.z - 0.33);
    const stone = kit.material('#57414c');
    const iron = kit.material('#76594b', 'metal');
    const amber = kit.material('#ffaf64', 'metal', 1.7);
    for (const x of [-0.72, 0.72]) {
      for (let i = 0; i < 4; i += 1) {
        const block = kit.place(this.object, kit.stone, stone, x, 0.21 + i * 0.36, 0, 0.34, 0.36, 0.49);
        block.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.035;
      }
      kit.place(this.object, kit.stone, iron, x, 1.28, 0, 0.40, 0.12, 0.52);
      const torch = torchModel(kit, 1.16);
      torch.object.position.set(x * 1.46, 0.22, 0.36);
      this.object.add(torch.object);
      this.fire.push(torch.moving);
    }
    kit.place(this.object, this.arch, stone, 0, 1.42, 0, 1, 1, 1.8);
    kit.place(this.object, kit.octa, amber, 0, 2.17, 0.19, 0.16, 0.22, 0.12);
    kit.place(this.object, kit.box, amber, 0, 0.063, 0.13, 1.28, 0.022, 0.055);
    this.light.position.set(0, 1.23, 0.52);
    this.object.add(this.light);
  }

  animate(time: number) {
    this.light.intensity = 17 + Math.sin(time * 8) * 2.5 + Math.cos(time * 11) * 1.2;
    for (const [index, fire] of this.fire.entries()) {
      fire.rotation.z = Math.sin(time * 5 + index) * 0.17;
      fire.scale.y = 0.85 + Math.sin(time * 7 + index * 1.8) * 0.15;
    }
  }

  dispose() {
    this.arch.dispose();
  }
}
