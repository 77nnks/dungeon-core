import { BUILDINGS } from '../config';
import type { Simulation } from '../game/simulation';
import { CORE_CELL, GATE_CELL, SIZE, cellAt, isOpen, pointAt } from '../world/map';

const tileSize = 8;
const boardSize = SIZE * tileSize;
const center = (coordinate: number) => (coordinate + 0.5) * tileSize;

export class Minimap {
  private readonly ground = document.createElement('canvas');
  private readonly context: CanvasRenderingContext2D | null;
  private game: Simulation | undefined;
  private revision = -1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ground.width = this.ground.height = canvas.width = canvas.height = boardSize;
    this.context = canvas.getContext('2d');
  }

  cellUnder(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.floor((clientX - rect.left) * SIZE / rect.width);
    const z = Math.floor((clientY - rect.top) * SIZE / rect.height);
    return x >= 0 && x < SIZE && z >= 0 && z < SIZE ? cellAt(x, z) : null;
  }

  draw(game: Simulation, selected: number | null, camera: number | null, shortcuts: readonly number[]) {
    const ctx = this.context;
    if (!ctx) return;
    if (this.game !== game || this.revision !== game.mapRevision) {
      this.drawGround(game);
      this.game = game;
      this.revision = game.mapRevision;
    }
    ctx.drawImage(this.ground, 0, 0);

    for (const cell of shortcuts) this.frame(cell, '#9de3ef', 1.6);
    for (const building of game.state.buildings) {
      const at = pointAt(building.cell);
      ctx.fillStyle = BUILDINGS[building.kind].color;
      ctx.fillRect(center(at.x) - 1.7, center(at.z) - 1.7, 3.4, 3.4);
    }
    this.frame(game.state.guard, '#8ed6cc', 0.8, true);
    if (camera !== null) this.frame(camera, '#c3a6de', -2);
    if (selected !== null && selected !== CORE_CELL && selected !== GATE_CELL) this.frame(selected, '#e6c4ff', 0.45);

    ctx.fillStyle = '#85e6bf';
    for (const unit of game.state.monsters) {
      ctx.beginPath();
      ctx.arc(center(unit.x), center(unit.z), 1.95, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const enemy of game.enemies) {
      this.diamond(center(enemy.x), center(enemy.z), enemy.kind === 'hero' ? 4.4 : 2.65, enemy.kind === 'hero' ? '#ffe0a0' : '#ff9c90');
    }
    const core = pointAt(CORE_CELL);
    const gate = pointAt(GATE_CELL);
    this.diamond(center(core.x), center(core.z), 4.5, '#dbaaef');
    this.diamond(center(gate.x), center(gate.z), 4.3, '#f4be77');
  }

  private drawGround(game: Simulation) {
    const ctx = this.ground.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#16121e';
    ctx.fillRect(0, 0, boardSize, boardSize);
    for (const [index, tile] of game.state.map.entries()) {
      const open = isOpen(tile);
      const ore = (tile === 'gold' || tile === 'mana') && game.isExposed(index);
      ctx.fillStyle = open ? '#5b4d69' : ore ? tile === 'gold' ? '#936a45' : '#735393' : '#2d2639';
      const at = pointAt(index);
      ctx.fillRect(at.x * tileSize, at.z * tileSize, tileSize - 0.65, tileSize - 0.65);
    }
    ctx.beginPath();
    for (const [index, cell] of game.route.entries()) {
      const at = pointAt(cell);
      if (index === 0) ctx.moveTo(center(at.x), center(at.z));
      else ctx.lineTo(center(at.x), center(at.z));
    }
    ctx.strokeStyle = '#ecba8b';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([2, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private frame(cell: number, color: string, inset: number, dashed = false) {
    const ctx = this.context!;
    const at = pointAt(cell);
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.95;
    ctx.setLineDash(dashed ? [3, 2] : []);
    ctx.strokeRect(at.x * tileSize + inset, at.z * tileSize + inset, tileSize - inset * 2, tileSize - inset * 2);
    ctx.setLineDash([]);
  }

  private diamond(x: number, y: number, radius: number, color: string) {
    const ctx = this.context!;
    ctx.beginPath();
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y);
    ctx.lineTo(x, y + radius);
    ctx.lineTo(x - radius, y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
}
