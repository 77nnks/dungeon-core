import * as T from 'three';
import { BUILDINGS, ENEMIES, MONSTERS } from '../config';
import type { BuildingKind } from '../config';
import type { Unit } from '../game/simulation';

type Finish = 'stone' | 'metal' | 'cloth';
const finishes = {
  stone: { roughness: 0.87, metalness: 0.06 },
  metal: { roughness: 0.34, metalness: 0.69 },
  cloth: { roughness: 0.94, metalness: 0 },
};

export function slabGeometry(width: number, depth: number, height: number, corner: number, bevel: number) {
  const x = width / 2 - bevel;
  const y = depth / 2 - bevel;
  const c = corner;
  const shape = new T.Shape();
  shape.moveTo(-x + c, -y);
  shape.lineTo(x - c, -y);
  shape.lineTo(x, -y + c);
  shape.lineTo(x, y - c);
  shape.lineTo(x - c, y);
  shape.lineTo(-x + c, y);
  shape.lineTo(-x, y - c);
  shape.lineTo(-x, -y + c);
  shape.closePath();
  const geometry = new T.ExtrudeGeometry(shape, {
    depth: height - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
  });
  geometry.rotateX(-Math.PI / 2);
  return geometry.translate(0, -(height / 2 - bevel), 0);
}

export class ModelKit {
  readonly box = new T.BoxGeometry();
  readonly octa = new T.OctahedronGeometry(1);
  readonly rock = new T.DodecahedronGeometry(1, 0);
  readonly sphere = new T.IcosahedronGeometry(1, 1);
  readonly cone = new T.ConeGeometry(1, 1, 6);
  readonly cylinder = new T.CylinderGeometry(1, 1, 1, 12);
  readonly column = new T.CylinderGeometry(0.82, 1, 1, 8);
  readonly torus = new T.TorusGeometry(1, 0.035, 4, 40);
  readonly stone = slabGeometry(1, 1, 1, 0.13, 0.06);
  private readonly materials = new Map<string, T.MeshStandardMaterial>();

  material(color: string, finish: Finish = 'stone', glow = 0) {
    const key = `${color}:${finish}:${glow}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new T.MeshStandardMaterial({
        color, ...finishes[finish], emissive: glow > 0 ? color : '#000', emissiveIntensity: glow,
      });
      this.materials.set(key, material);
    }
    return material;
  }

  place(group: T.Group, geometry: T.BufferGeometry, material: T.Material,
    x: number, y: number, z: number, sx: number, sy: number, sz: number) {
    const part = new T.Mesh(geometry, material);
    part.position.set(x, y, z);
    part.scale.set(sx, sy, sz);
    part.castShadow = true;
    part.receiveShadow = true;
    group.add(part);
    return part;
  }

  dispose() {
    for (const geometry of [this.box, this.octa, this.rock, this.sphere, this.cone, this.cylinder, this.column, this.torus, this.stone]) geometry.dispose();
    for (const material of this.materials.values()) material.dispose();
  }
}

export interface AnimatedModel { object: T.Group; moving?: T.Object3D }
const bronze = '#a27846';
const basalt = '#2c273e';
const iron = '#565062';

export function buildingModel(kit: ModelKit, kind: BuildingKind, level: number): AnimatedModel {
  const object = new T.Group();
  const metal = kit.material(bronze, 'metal');
  const base = kit.material(basalt);
  const steel = kit.material(iron, 'metal');
  const color = BUILDINGS[kind].color;
  const rune = kit.material(color, 'metal', kind === 'flame' ? 1.65 : 1.05);
  const plate = (radius: number, height: number, y: number, material: T.Material) =>
    kit.place(object, kit.column, material, 0, y, 0, radius, height, radius);
  let moving: T.Object3D | undefined;

  if (kind === 'vault') {
    kit.place(object, kit.stone, base, 0, 0.1, 0, 0.88, 0.16, 0.76);
    kit.place(object, kit.stone, kit.material('#68402d'), 0, 0.29, 0, 0.65, 0.35, 0.45);
    kit.place(object, kit.stone, kit.material('#905534'), 0, 0.46, 0, 0.69, 0.17, 0.49);
    for (const x of [-0.25, 0.25]) {
      kit.place(object, kit.stone, metal, x, 0.378, 0.0, 0.065, 0.33, 0.52);
      kit.place(object, kit.sphere, rune, x, 0.18, 0.29, 0.086, 0.034, 0.086);
    }
    kit.place(object, kit.box, rune, 0, 0.35, 0.256, 0.11, 0.10, 0.026);
  } else if (kind === 'well') {
    plate(0.45, 0.15, 0.105, base);
    plate(0.35, 0.078, 0.22, metal);
    const shard = kit.place(object, kit.octa, rune, 0, 0.57, 0, 0.235, 0.49, 0.20);
    shard.rotation.z = -0.17;
    moving = shard;
    for (let i = 0; i < 4; i += 1) {
      const a = i * Math.PI / 2 + 0.38;
      const tine = kit.place(object, kit.octa, kit.material('#7461a6', 'stone', 0.32),
        Math.cos(a) * 0.29, 0.35, Math.sin(a) * 0.29, 0.087, 0.23, 0.10);
      tine.rotation.z = Math.cos(a) * -0.26;
    }
  } else if (kind === 'altar') {
    plate(0.46, 0.17, 0.11, base);
    plate(0.35, 0.07, 0.22, steel);
    plate(0.20, 0.25, 0.3, base);
    plate(0.30, 0.09, 0.45, metal);
    const halo = kit.place(object, kit.torus, rune, 0, 0.49, 0, 0.29, 0.29, 0.29);
    halo.rotation.x = Math.PI / 2;
    const sigil = kit.place(object, kit.octa, rune, 0, 0.71, 0, 0.11, 0.19, 0.11);
    moving = sigil;
    for (const x of [-0.33, 0.33]) kit.place(object, kit.cone, steel, x, 0.34, 0, 0.083, 0.39, 0.083);
  } else if (kind === 'turret') {
    plate(0.44, 0.15, 0.105, base);
    plate(0.37, 0.065, 0.205, metal);
    plate(0.22, 0.48, 0.39, base);
    plate(0.28, 0.12, 0.65, steel);
    const crown = new T.Group();
    crown.position.y = 0.67;
    object.add(crown);
    for (let i = 0; i < 4; i += 1) {
      const angle = Math.PI * i / 2;
      const claw = kit.place(crown, kit.cone, steel, Math.cos(angle) * 0.23, 0.14,
        Math.sin(angle) * 0.23, 0.095, 0.49, 0.095);
      claw.rotation.z = Math.cos(angle) * 0.38;
      claw.rotation.x = -Math.sin(angle) * 0.38;
    }
    kit.place(crown, kit.octa, rune, 0, 0.26, 0, 0.16, 0.29, 0.16);
    moving = crown;
  } else if (kind === 'spike') {
    kit.place(object, kit.stone, base, 0, 0.09, 0, 0.92, 0.13, 0.9);
    kit.place(object, kit.box, steel, 0, 0.165, 0, 0.74, 0.045, 0.74);
    const spikes = new T.Group();
    object.add(spikes);
    for (const x of [-0.22, 0, 0.22]) {
      for (const z of [-0.22, 0, 0.22]) {
        kit.place(spikes, kit.cone, metal, x, 0.265, z, 0.068, 0.23, 0.068);
      }
    }
    moving = spikes;
  } else if (kind === 'flame') {
    plate(0.46, 0.18, 0.11, base);
    plate(0.36, 0.07, 0.23, steel);
    plate(0.25, 0.035, 0.269, rune);
    for (let i = 0; i < 6; i += 1) {
      const a = i * Math.PI / 3;
      const grate = kit.place(object, kit.box, metal, Math.cos(a) * 0.28, 0.31, Math.sin(a) * 0.28, 0.13, 0.12, 0.12);
      grate.rotation.y = -a;
    }
    moving = kit.place(object, kit.octa, rune, 0, 0.39, 0, 0.10, 0.20, 0.10);
  } else if (kind === 'training') {
    kit.place(object, kit.stone, base, 0, 0.083, 0, 0.88, 0.14, 0.84);
    kit.place(object, kit.column, metal, 0, 0.22, 0, 0.26, 0.18, 0.23);
    const dummy = kit.material('#7c5645');
    kit.place(object, kit.box, metal, 0, 0.38, 0, 0.08, 0.36, 0.08);
    kit.place(object, kit.stone, dummy, 0, 0.49, 0, 0.34, 0.20, 0.19);
    kit.place(object, kit.sphere, metal, 0, 0.672, 0, 0.106, 0.104, 0.105);
    kit.place(object, kit.octa, rune, 0, 0.50, 0.113, 0.075, 0.112, 0.036);
    for (const side of [-1, 1]) {
      const blade = kit.place(object, kit.octa, steel, side * 0.239, 0.39, 0.10, 0.044, 0.214, 0.032);
      blade.rotation.z = -side * 0.36;
    }
  } else {
    plate(0.45, 0.16, 0.105, base);
    plate(0.34, 0.08, 0.21, metal);
    plate(0.27, 0.08, 0.28, kit.material('#24524f', 'metal', 0.6));
    const ring = kit.place(object, kit.torus, rune, 0, 0.321, 0, 0.265, 0.265, 0.265);
    ring.rotation.x = Math.PI / 2;
    for (const side of [-1, 1]) {
      const wing = kit.place(object, kit.octa, kit.material('#537e71', 'metal', 0.24), side * 0.266, 0.38, 0, 0.085, 0.17, 0.10);
      wing.rotation.z = side * 0.27;
    }
    moving = kit.place(object, kit.octa, rune, 0, 0.61, 0, 0.102, 0.19, 0.102);
  }

  for (let i = 1; i < level; i += 1) {
    kit.place(object, kit.octa, rune, i === 1 ? -0.24 : 0.24, 0.24, 0.34, 0.045, 0.075, 0.043);
  }
  return { object, moving };
}

export interface UnitModel { object: T.Group; body: T.Group; feet: T.Group[]; tall: number }

export function unitModel(kit: ModelKit, unit: Unit): UnitModel {
  const object = new T.Group();
  const body = new T.Group();
  object.add(body);
  const type = unit.kind;
  const monster = unit.team === 'monster';
  if (type === 'slime') {
    const gel = kit.material(MONSTERS.slime.color, 'metal', 0.17);
    const face = kit.material('#2e304e', 'cloth');
    kit.place(body, kit.sphere, gel, 0, 0.206, 0, 0.331, 0.24, 0.302);
    kit.place(body, kit.sphere, kit.material('#b1f7d7', 'metal', 0.32), -0.09, 0.344, 0.11, 0.102, 0.066, 0.103);
    for (const x of [-0.106, 0.106]) kit.place(body, kit.sphere, face, x, 0.228, 0.267, 0.039, 0.048, 0.027);
    return { object, body, feet: [], tall: 0.48 };
  }
  const giant = type === 'golem' || type === 'hero' || (!monster && unit.elite);
  const size = giant ? (type === 'hero' ? 1.55 : 1.3) : type === 'goblin' || type === 'imp' ? 0.82 : 1;
  body.scale.setScalar(size);
  const color = monster ? MONSTERS[unit.kind].color : ENEMIES[unit.kind].color;
  const skin = kit.material(monster ? color : '#b68170', 'cloth');
  const leather = kit.material(monster ? '#322b44' : type === 'rogue' ? '#5a2e42' : '#514439', 'cloth');
  const mail = kit.material(monster ? '#4b4768' : giant || type === 'paladin' ? '#be9457' : '#777486', 'metal');
  const eyes = kit.material(monster ? '#bdf8b3' : '#fff2c4', 'metal', 1.6);
  const magic = kit.material(color, 'metal', 0.88);

  const feet: T.Group[] = [];
  for (const side of [-1, 1]) {
    const leg = new T.Group();
    leg.position.set(side * 0.105, 0.33, 0);
    kit.place(leg, kit.stone, type === 'skeleton' ? skin : leather, 0, -0.11, 0, 0.105, 0.24, 0.105);
    kit.place(leg, kit.stone, mail, 0, -0.25, 0.042, 0.13, 0.105, 0.21);
    body.add(leg);
    feet.push(leg);
  }

  if (type === 'golem') {
    kit.place(body, kit.rock, mail, 0, 0.50, 0, 0.34, 0.31, 0.23);
    kit.place(body, kit.octa, magic, 0, 0.51, 0.22, 0.095, 0.13, 0.055);
    kit.place(body, kit.rock, skin, 0, 0.80, 0, 0.20, 0.18, 0.18);
  } else {
    kit.place(body, kit.stone, type === 'goblin' || type === 'imp' ? leather : mail, 0, 0.46, 0, 0.27, 0.30, 0.19);
    if (type === 'skeleton') {
      for (const y of [0.37, 0.45, 0.52]) kit.place(body, kit.stone, skin, 0, y, 0.105, 0.27, 0.042, 0.058);
    }
    if (type === 'mage' || type === 'hero' || type === 'rogue') {
      kit.place(body, kit.column, leather, 0, 0.38, -0.02, 0.205, 0.43, 0.13);
    }
    kit.place(body, kit.sphere, skin, 0, 0.725, 0.015, 0.153, 0.162, 0.145);
    if (!monster) {
      kit.place(body, kit.rock, mail, 0, 0.79, -0.015, 0.17, 0.13, 0.145);
      if (giant) {
        for (let i = -1; i <= 1; i += 1) kit.place(body, kit.cone, magic, i * 0.09, 0.91, 0.025, 0.052, 0.15, 0.052);
      }
    }
  }

  for (const side of [-1, 1]) {
    const x = side * (type === 'golem' ? 0.31 : 0.195);
    const arm = kit.place(body, kit.stone, type === 'goblin' ? skin : mail, x, 0.43, 0.04,
      type === 'golem' ? 0.19 : 0.11, 0.25, type === 'golem' ? 0.19 : 0.115);
    arm.rotation.z = side * 0.2;
    kit.place(body, kit.box, eyes, side * 0.053, 0.745, 0.143, 0.044, 0.022, 0.02);
    if (type === 'goblin' || type === 'imp') {
      const ear = kit.place(body, kit.cone, skin, side * 0.156, 0.77, 0.01, 0.065, 0.24, 0.056);
      ear.rotation.z = -side * (type === 'imp' ? 0.48 : 1.14);
    }
    if (type === 'imp') {
      const wing = kit.place(body, kit.octa, magic, side * 0.23, 0.55, -0.122, 0.19, 0.29, 0.055);
      wing.rotation.z = -side * 0.61;
    }
  }

  if (type === 'mage' || type === 'imp') {
    kit.place(body, kit.box, mail, 0.27, 0.56, 0.15, 0.042, 0.64, 0.047);
    kit.place(body, kit.octa, magic, 0.27, 0.91, 0.15, 0.095, 0.13, 0.095);
  } else if (type === 'archer') {
    const bow = kit.place(body, kit.torus, kit.material('#c98855'), 0.265, 0.47, 0.24, 0.14, 0.28, 0.13);
    bow.rotation.y = Math.PI / 2.4;
  } else if (type !== 'golem') {
    const blade = kit.place(body, kit.octa, giant ? magic : mail, 0.26, 0.55, 0.21, 0.055, giant ? 0.41 : 0.265, 0.035);
    blade.rotation.z = -0.33;
    kit.place(body, kit.box, mail, 0.213, 0.38, 0.21, 0.14, 0.04, 0.05);
    if (type === 'warrior' || type === 'paladin' || type === 'hero') {
      const shield = kit.place(body, kit.column, mail, -0.24, 0.43, 0.16, 0.148, 0.08, 0.19);
      shield.rotation.x = Math.PI / 2;
      kit.place(body, kit.octa, giant ? magic : leather, -0.24, 0.43, 0.21, 0.06, 0.09, 0.03);
    }
  }
  return { object, body, feet, tall: size * 1.06 };
}

export function torchModel(kit: ModelKit, height: number) {
  const object = new T.Group();
  const metal = kit.material('#8e6445', 'metal');
  kit.place(object, kit.column, kit.material(basalt), 0, 0.11, 0, 0.21, 0.21, 0.21);
  kit.place(object, kit.column, metal, 0, height / 2, 0, 0.055, height, 0.055);
  kit.place(object, kit.column, metal, 0, height, 0, 0.19, 0.13, 0.19);
  const flame = new T.Group();
  flame.position.y = height + 0.12;
  const outer = kit.place(flame, kit.octa, kit.material('#fb7339', 'metal', 1.32), 0, 0.094, 0, 0.126, 0.31, 0.126);
  outer.castShadow = false;
  kit.place(flame, kit.octa, kit.material('#ffdb8e', 'metal', 1.55), 0, 0, 0, 0.084, 0.20, 0.084).castShadow = false;
  object.add(flame);
  return { object, moving: flame };
}
