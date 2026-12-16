export interface MapPoint { x: number; z: number; kind: 'enemy' | 'boss' | 'objective' }
export interface MapState {
  x: number; z: number; yaw: number; facing: number;
  points: readonly MapPoint[];
}

const compass = ['N', 'E', 'S', 'W'];
const turn = Math.PI * 2;

export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private range = 14;
  private next = 0;
  constructor(canvas: HTMLCanvasElement) {
    canvas.width = canvas.height = 320;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.setTransform(2, 0, 0, 2, 160, 160);
  }

  zoom(direction: number) {
    this.range = Math.min(60, Math.max(5, this.range * (direction > 0 ? 0.8 : 1.25)));
  }

  draw(s: MapState, now: number) {
    if (now < this.next) return;
    this.next = now + 50;
    const c = this.ctx;
    const cos = Math.cos(s.yaw), sin = Math.sin(s.yaw);
    c.clearRect(-80, -80, 160, 160);
    c.strokeStyle = '#68482860';
    c.lineWidth = 0.8;
    for (let i = 1; i <= 3; i++) {
      c.beginPath(); c.arc(0, 0, i * 19, 0, turn); c.stroke();
    }
    c.font = 'bold 14px Georgia';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < 16; i++) {
      const angle = s.yaw + i * turn / 16;
      const dx = Math.sin(angle), dy = -Math.cos(angle);
      c.beginPath(); c.moveTo(dx * 14, dy * 14); c.lineTo(dx * 57, dy * 57); c.stroke();
      if (i % 4 === 0) {
        c.fillStyle = i ? '#332014' : '#8b1616';
        c.fillText(compass[i / 4], dx * 68, dy * 68);
      }
    }
    for (let i = 0; i < s.points.length; i++) {
      const point = s.points[i];
      const dx = point.x - s.x, dz = point.z - s.z;
      const distance = Math.hypot(dx, dz);
      const far = distance > this.range;
      if (far && point.kind !== 'objective') continue;
      const scale = 55 / Math.max(distance, this.range);
      const x = (cos * dx - sin * dz) * scale, y = (sin * dx + cos * dz) * scale;
      c.lineWidth = 1.5;
      c.strokeStyle = '#472214';
      if (point.kind === 'objective') {
        if (far) {
          c.beginPath();
          for (let j = 5; j <= 8; j++) {
            c.moveTo(x * j / 10, y * j / 10);
            c.lineTo(x * (j + 0.5) / 10, y * (j + 0.5) / 10);
          }
          c.stroke();
        }
        c.fillStyle = '#ffcc43';
        c.beginPath(); c.moveTo(x, y - 7); c.lineTo(x + 6, y);
        c.lineTo(x, y + 7); c.lineTo(x - 6, y); c.closePath(); c.fill(); c.stroke();
      } else {
        const boss = point.kind === 'boss';
        c.fillStyle = boss ? '#481711' : '#c4221b';
        c.beginPath(); c.arc(x, y, boss ? 7 : 3.5, 0, turn); c.fill(); c.stroke();
        if (boss) {
          c.fillRect(x - 4, y + 4, 8, 6);
          c.fillStyle = '#fff0cb';
          c.fillRect(x - 5, y - 1, 3, 3); c.fillRect(x + 2, y - 1, 3, 3);
        }
      }
    }
    c.save();
    c.rotate(s.yaw - s.facing + Math.PI);
    c.beginPath(); c.moveTo(0, -10); c.lineTo(7, 7); c.lineTo(0, 4); c.lineTo(-7, 7); c.closePath();
    c.fillStyle = '#292017'; c.strokeStyle = '#fff0be'; c.fill(); c.stroke(); c.restore();
  }
}
