import * as T from 'three';
import type { GameEvent } from '../game/simulation';
import { CORE_POINT, GATE_POINT, pointAt, seeded } from '../world/map';
import type { Point } from '../world/map';
import type { ModelKit } from './models';

interface Particle {
  age: number;
  life: number;
  size: number;
  gravity: number;
  at: T.Vector3;
  motion: T.Vector3;
  color: T.Color;
}

function softPoint() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const light = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
  light.addColorStop(0, '#fff');
  light.addColorStop(0.26, 'rgba(255,255,255,0.85)');
  light.addColorStop(0.68, 'rgba(255,255,255,0.2)');
  light.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(canvas);
}

export class Effects {
  readonly object = new T.Group();
  private readonly pointsTexture = softPoint();
  private readonly ambientGeometry = new T.BufferGeometry();
  private readonly ambientMaterial = new T.PointsMaterial({
    color: '#fff', vertexColors: true, map: this.pointsTexture, size: 0.12, transparent: true, opacity: 0.74,
    blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  });
  private readonly dust = new T.Points(this.ambientGeometry, this.ambientMaterial);
  private readonly origins: { x: number; z: number; offset: number; speed: number; sway: number; floor: number }[] = [];
  private readonly dustXYZ: Float32Array;
  private readonly material = new T.MeshBasicMaterial({ color: '#fff' });
  private readonly sparks: T.InstancedMesh;
  private readonly particles: Particle[] = [];
  private readonly ringsGeometry = new T.RingGeometry(0.91, 1, 48);
  private readonly rings: { mesh: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>; age: number; radius: number }[] = [];
  private readonly bolts: { mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>; age: number; from: T.Vector3; to: T.Vector3; duration: number }[] = [];
  private readonly numbers: { node: HTMLSpanElement; age: number; x: number; y: number; z: number }[] = [];
  private readonly scratch = new T.Object3D();
  private readonly vector = new T.Vector3();
  private readonly tinted = new T.Color();
  private cursor = 0;
  private detail = 1;

  constructor(kit: ModelKit, private overlay: HTMLElement) {
    const random = seeded(0x38151612);
    const dustCount = 185;
    this.dustXYZ = new Float32Array(dustCount * 3);
    const colors = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i += 1) {
      const angle = random() * Math.PI * 2;
      const local = i < 76;
      const gate = i > 75 && i < 105;
      const span = local ? 0.14 + random() * 2.6 : gate ? random() * 1.75 : random() * 24;
      this.origins.push({
        x: (local ? CORE_POINT.x : gate ? GATE_POINT.x : 12) + Math.cos(angle) * span,
        z: (local ? CORE_POINT.z : gate ? GATE_POINT.z : 12) + Math.sin(angle) * span,
        offset: random() * 5, speed: 0.27 + random() * 0.58, sway: 0.06 + random() * 0.33, floor: local || gate ? 0.1 : -0.6,
      });
      this.tinted.set(local ? (i % 3 === 0 ? '#e1baff' : '#a767ff') : gate ? '#ffb65d' : i % 2 === 0 ? '#ad90f2' : '#efad70');
      this.tinted.toArray(colors, i * 3);
    }
    this.ambientGeometry.setAttribute('position', new T.BufferAttribute(this.dustXYZ, 3).setUsage(T.DynamicDrawUsage));
    this.ambientGeometry.setAttribute('color', new T.BufferAttribute(colors, 3));
    this.dust.frustumCulled = false;
    this.sparks = new T.InstancedMesh(kit.rock, this.material, 340);
    this.sparks.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.sparks.frustumCulled = false;
    this.sparks.count = 0;
    this.object.add(this.dust, this.sparks);
    for (let i = 0; i < 340; i += 1) {
      this.particles.push({ age: 1, life: 0, size: 1, gravity: 0, at: new T.Vector3(), motion: new T.Vector3(), color: new T.Color() });
    }
    for (let i = 0; i < 12; i += 1) {
      const mesh = new T.Mesh(this.ringsGeometry, new T.MeshBasicMaterial({
        transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 6;
      this.object.add(mesh);
      this.rings.push({ mesh, age: 1, radius: 0 });
    }
    for (let i = 0; i < 40; i += 1) {
      const mesh = new T.Mesh(kit.octa, new T.MeshBasicMaterial({
        transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending,
      }));
      mesh.visible = false;
      this.object.add(mesh);
      this.bolts.push({ mesh, age: 1, from: new T.Vector3(), to: new T.Vector3(), duration: 0.26 });
    }
    for (let i = 0; i < 36; i += 1) {
      const node = document.createElement('span');
      node.className = 'impact-number';
      node.hidden = true;
      this.overlay.append(node);
      this.numbers.push({ node, age: 1, x: 0, y: 0, z: 0 });
    }
  }

  setDetail(detail: number) {
    this.detail = detail;
    this.ambientGeometry.setDrawRange(0, Math.floor(this.origins.length * detail));
  }

  handle(event: GameEvent, y: number) {
    if (event.type === 'mine') {
      const point = pointAt(event.cell);
      const color = event.terrain === 'gold' ? '#ffd374' : event.terrain === 'mana' ? '#be87ff' : '#a396ad';
      this.scatter(point, y, color, 17, 2.8, 4);
      this.scatter(point, 0.32, '#71647d', 11, 1.6, 0.7, 0.09);
      this.ring(point, 0.72, color);
      if (event.amount) this.number(point, y + 0.42, '+' + event.amount, color);
    } else if (event.type === 'build' || event.type === 'upgrade') {
      const at = pointAt(event.cell);
      this.scatter(at, 0.48, '#edd6a7', 12, 1.7, 1.7);
      this.ring(at, 0.56, '#ffe1a6');
    } else if (event.type === 'summon' || event.type === 'guard') {
      this.ring(event.at, event.type === 'summon' ? 0.92 : 0.57, event.type === 'summon' ? '#c486ff' : '#91e5df');
      if (event.type === 'summon') this.scatter(event.at, 0.52, '#bf8fff', 18, 2.0, 0.5);
    } else if (event.type === 'hit') {
      const from = { x: event.from.x, z: event.from.z };
      if (event.style === 'arrow' || event.style === 'bolt') this.bolt(from, event.at, event.color, event.style === 'arrow');
      this.scatter(event.at, 0.58, event.color, event.style === 'melee' ? 6 : 9, 1.2, 2.3);
      this.number(event.at, 0.93, event.amount < 0 ? '+' + -event.amount : '−' + event.amount, event.amount < 0 ? '#8defb9' : '#ffe7c3');
    } else if (event.type === 'area') {
      this.ring(event.at, event.radius, event.color);
      this.scatter(event.at, 0.24, event.color, 48, event.radius * 2.35, event.style === 'regen' ? -0.35 : 2.0);
    } else if (event.type === 'fall') {
      this.scatter(event.at, 0.62, event.color, 19, 1.9, 1.2);
      if (event.gold) this.number(event.at, 1.42, '+' + event.gold, '#f5c451');
    } else if (event.type === 'wave-clear') {
      this.ring(CORE_POINT, 2.5, '#ffd77d');
      this.scatter(CORE_POINT, 1.0, '#f5c451', 48, 3, 0.85);
    }
  }

  update(time: number, dt: number, camera: T.Camera, width: number, height: number) {
    for (let i = 0; i < this.origins.length * this.detail; i += 1) {
      const { x, z, offset, speed, sway, floor } = this.origins[i];
      this.dustXYZ[i * 3] = x + Math.cos(time * 0.87 + offset) * sway;
      this.dustXYZ[i * 3 + 1] = floor + (time * speed + offset) % 4.3;
      this.dustXYZ[i * 3 + 2] = z + Math.sin(time * 0.67 + offset) * sway;
    }
    this.ambientGeometry.attributes.position.needsUpdate = true;

    let count = 0;
    for (const particle of this.particles) {
      if (particle.age >= particle.life) continue;
      particle.age += dt;
      particle.motion.y -= particle.gravity * dt;
      particle.at.addScaledVector(particle.motion, dt);
      const progress = particle.age / particle.life;
      const size = particle.size * Math.max(0, 1 - progress);
      this.scratch.position.copy(particle.at);
      this.scratch.scale.set(size, size * 1.22, size);
      this.scratch.rotation.set(progress * 4.1, progress * 3.1 + particle.at.x, progress * 2.9);
      this.scratch.updateMatrix();
      this.sparks.setMatrixAt(count, this.scratch.matrix);
      this.sparks.setColorAt(count++, this.tinted.copy(particle.color).multiplyScalar(1.12 - progress * 0.55));
    }
    this.sparks.count = count;
    if (count > 0) {
      this.sparks.instanceMatrix.needsUpdate = true;
      if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true;
    }
    for (const ring of this.rings) {
      if (!ring.mesh.visible) continue;
      ring.age += dt;
      const progress = ring.age / 0.72;
      ring.mesh.scale.setScalar(ring.radius * Math.min(1, 0.21 + progress * 1.12));
      ring.mesh.material.opacity = 0.86 * Math.max(0, 1 - progress);
      if (progress >= 1) ring.mesh.visible = false;
    }
    for (const bolt of this.bolts) {
      if (!bolt.mesh.visible) continue;
      bolt.age += dt;
      const progress = bolt.age / bolt.duration;
      bolt.mesh.position.lerpVectors(bolt.from, bolt.to, Math.min(1, progress));
      bolt.mesh.position.y += Math.sin(Math.min(1, progress) * Math.PI) * 0.19;
      bolt.mesh.material.opacity = Math.min(1, Math.max(0, 1.23 - progress));
      if (progress >= 1) bolt.mesh.visible = false;
    }
    for (const label of this.numbers) {
      if (label.node.hidden) continue;
      label.age += dt;
      if (label.age >= 0.94) {
        label.node.hidden = true;
        continue;
      }
      this.vector.set(label.x, label.y + label.age * 0.94, label.z).project(camera);
      const onscreen = this.vector.z > 0 && this.vector.z < 1 && Math.abs(this.vector.x) < 1.04 && Math.abs(this.vector.y) < 1.04;
      label.node.style.opacity = onscreen ? String(Math.min(1, 2.2 - label.age * 2.36)) : '0';
      if (onscreen) label.node.style.transform = `translate3d(${(this.vector.x + 1) * width * 0.5}px,${(1 - this.vector.y) * height * 0.5}px,0) translate(-50%,-50%)`;
    }
  }

  clear() {
    for (const particle of this.particles) particle.age = particle.life;
    for (const ring of this.rings) ring.mesh.visible = false;
    for (const bolt of this.bolts) bolt.mesh.visible = false;
    for (const number of this.numbers) number.node.hidden = true;
    this.sparks.count = 0;
  }

  dispose() {
    this.pointsTexture.dispose();
    this.ambientGeometry.dispose();
    this.ambientMaterial.dispose();
    this.sparks.dispose();
    this.material.dispose();
    this.ringsGeometry.dispose();
    for (const ring of this.rings) ring.mesh.material.dispose();
    for (const bolt of this.bolts) bolt.mesh.material.dispose();
    for (const { node } of this.numbers) node.remove();
  }

  private scatter(at: Point, y: number, color: string, count: number, speed: number, gravity: number, size = 0.064) {
    for (let i = 0; i < Math.ceil(count * this.detail); i += 1) {
      const particle = this.particles[this.cursor++ % this.particles.length];
      const a = Math.random() * Math.PI * 2;
      const impulse = (0.15 + Math.random() * 0.85) * speed;
      particle.age = 0;
      particle.life = 0.31 + Math.random() * 0.51;
      particle.size = size * (0.6 + Math.random());
      particle.gravity = gravity;
      particle.at.set(at.x + Math.cos(a) * 0.1, y, at.z + Math.sin(a) * 0.1);
      particle.motion.set(Math.cos(a) * impulse, (0.12 + Math.random() * 0.72) * speed, Math.sin(a) * impulse);
      particle.color.set(color);
    }
  }

  private ring(at: Point, radius: number, color: string) {
    const ring = this.rings.find(item => !item.mesh.visible);
    if (!ring) return;
    ring.age = 0;
    ring.radius = radius;
    ring.mesh.material.color.set(color);
    ring.mesh.material.opacity = 0.86;
    ring.mesh.position.set(at.x, 0.079, at.z);
    ring.mesh.scale.setScalar(radius * 0.21);
    ring.mesh.visible = true;
  }

  private bolt(from: Point, to: Point, color: string, arrow: boolean) {
    const bolt = this.bolts.find(item => !item.mesh.visible);
    if (!bolt) return;
    bolt.age = 0;
    bolt.from.set(from.x, 0.88, from.z);
    bolt.to.set(to.x, 0.60, to.z);
    bolt.duration = Math.min(0.28, Math.max(0.09, bolt.from.distanceTo(bolt.to) / 13));
    bolt.mesh.position.copy(bolt.from);
    bolt.mesh.material.color.set(color);
    bolt.mesh.material.opacity = 1;
    bolt.mesh.scale.set(arrow ? 0.035 : 0.068, arrow ? 0.31 : 0.39, 0.067);
    this.vector.subVectors(bolt.to, bolt.from).normalize();
    bolt.mesh.quaternion.setFromUnitVectors(T.Object3D.DEFAULT_UP, this.vector);
    bolt.mesh.visible = true;
  }

  private number(at: Point, y: number, message: string, color: string) {
    const label = this.numbers.find(item => item.node.hidden);
    if (!label) return;
    const nearby = this.numbers.filter(item => !item.node.hidden && item.age < 0.46
      && Math.abs(at.x - item.x) < 0.65 && Math.abs(at.z - item.z) < 0.65).length;
    label.age = 0;
    label.x = at.x + (Math.random() - 0.5) * 0.45;
    label.y = y + (nearby % 4) * 0.24;
    label.z = at.z;
    label.node.textContent = message;
    label.node.style.color = color;
    label.node.hidden = false;
  }
}
