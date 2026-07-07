import type { MapSnapshot } from '../engine/events';

const CELL = 44; // grid pitch in px
const ROOM_W = 26;
const ROOM_H = 18;

export function createMinimap(parent: HTMLElement): { update(snapshot: MapSnapshot): void } {
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.innerHTML = `<h2>Map</h2><div class="minimap-zone"></div>`;
  const canvas = document.createElement('canvas');
  canvas.className = 'minimap';
  panel.appendChild(canvas);
  parent.appendChild(panel);
  const zoneEl = panel.querySelector('.minimap-zone') as HTMLElement;

  let last: MapSnapshot | null = null;

  function draw(snapshot: MapSnapshot): void {
    zoneEl.textContent = snapshot.zoneName;
    const width = canvas.clientWidth || 300;
    const height = 220;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.height = `${height}px`;
    const g = canvas.getContext('2d')!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, width, height);
    if (!snapshot.rooms.length) return;

    // Center the view on the current room.
    const current = snapshot.rooms.find((r) => r.current) ?? snapshot.rooms[0];
    const ox = width / 2 - current.x * CELL;
    const oy = height / 2 - current.y * CELL;
    const px = (x: number) => ox + x * CELL;
    const py = (y: number) => oy + y * CELL;
    const byId = new Map(snapshot.rooms.map((r) => [r.id, r]));

    // Connections first, rooms on top.
    g.strokeStyle = '#3d444d';
    g.lineWidth = 2;
    for (const room of snapshot.rooms) {
      for (const dir of room.exits) {
        if (dir === 'up' || dir === 'down') continue;
        const dx = dir === 'e' ? 1 : dir === 'w' ? -1 : 0;
        const dy = dir === 's' ? 1 : dir === 'n' ? -1 : 0;
        const neighbor = [...byId.values()].find((r) => r.x === room.x + dx && r.y === room.y + dy);
        if (!neighbor) continue;
        g.beginPath();
        g.moveTo(px(room.x), py(room.y));
        g.lineTo(px(neighbor.x), py(neighbor.y));
        g.stroke();
        if (room.doors.includes(dir)) {
          g.fillStyle = '#d4a017';
          g.fillRect(px(room.x) + (dx * CELL) / 2 - 3, py(room.y) + (dy * CELL) / 2 - 3, 6, 6);
        }
      }
    }

    for (const room of snapshot.rooms) {
      const x = px(room.x) - ROOM_W / 2;
      const y = py(room.y) - ROOM_H / 2;
      g.fillStyle = room.current ? '#d4a017' : '#21262d';
      g.strokeStyle = room.current ? '#f0c650' : '#4d545d';
      g.lineWidth = room.current ? 2 : 1;
      g.beginPath();
      g.roundRect(x, y, ROOM_W, ROOM_H, 3);
      g.fill();
      g.stroke();
      // up/down markers
      g.fillStyle = room.current ? '#0d1117' : '#8b949e';
      g.font = '9px monospace';
      if (room.exits.includes('up')) g.fillText('▲', x + ROOM_W - 9, y + 9);
      if (room.exits.includes('down')) g.fillText('▼', x + 1, y + ROOM_H - 2);
    }
  }

  window.addEventListener('resize', () => {
    if (last) draw(last);
  });

  return {
    update(snapshot: MapSnapshot) {
      last = snapshot;
      draw(snapshot);
    },
  };
}
