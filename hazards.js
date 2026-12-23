// Construction Zone Escape - Sectors, Roadblocks, Moving Cranes, Uneven Roads & Falling Objects

const ZONES = [
  {
    id: 0,
    name: 'Viaduct Excavation',
    roadWidth: 300,
    distanceMeters: 1600,
    timeLimit: 74,
    minPaceKmh: 60,
    maxSpeedKmh: 160,
    roadblockCount: 22,
    craneCount: 7,
    unevenCount: 18,
    fallInterval: 1.75,
    craneSpeed: 1.35,
    theme: {
      bg: '#1c1917',
      dirt: '#292524',
      road: '#334155',
      shoulder: '#f97316',
      line: 'rgba(253, 224, 71, 0.65)'
    }
  },
  {
    id: 1,
    name: 'Steel Girder Deck',
    roadWidth: 280,
    distanceMeters: 2100,
    timeLimit: 82,
    minPaceKmh: 68,
    maxSpeedKmh: 175,
    roadblockCount: 30,
    craneCount: 11,
    unevenCount: 24,
    fallInterval: 1.35,
    craneSpeed: 1.7,
    theme: {
      bg: '#141820',
      dirt: '#1e2430',
      road: '#2b3445',
      shoulder: '#f59e0b',
      line: 'rgba(248, 250, 252, 0.55)'
    }
  },
  {
    id: 2,
    name: 'Demolition Corridor',
    roadWidth: 266,
    distanceMeters: 2600,
    timeLimit: 90,
    minPaceKmh: 76,
    maxSpeedKmh: 190,
    roadblockCount: 38,
    craneCount: 15,
    unevenCount: 30,
    fallInterval: 1.05,
    craneSpeed: 2.05,
    theme: {
      bg: '#180f12',
      dirt: '#27171c',
      road: '#27272a',
      shoulder: '#ef4444',
      line: 'rgba(251, 191, 36, 0.7)'
    }
  }
];

class ConstructionZone {
  constructor(zoneIndex, pxPerMeter) {
    this.zone = ZONES[zoneIndex] || ZONES[0];
    this.pxPerMeter = pxPerMeter;
    this.totalPx = this.zone.distanceMeters * pxPerMeter;
    this.roadblocks = [];
    this.cranes = [];
    this.unevenPatches = [];
    this.fallingObjects = [];
    this.fallTimer = 1.2;
    this._generateStaticHazards();
  }

  _generateStaticHazards() {
    const rw = this.zone.roadWidth;
    const minY = -420;
    const maxY = -(this.totalPx - 350);

    // 1. Roadblocks (Jersey barriers & cone barricades)
    const rbSpan = (minY - maxY) / this.zone.roadblockCount;
    for (let i = 0; i < this.zone.roadblockCount; i++) {
      const y = minY - i * rbSpan - Math.random() * (rbSpan * 0.45);
      const w = i % 3 === 0 ? 96 : 74;
      const h = 24;
      const slots = [-rw * 0.3, 0, rw * 0.3];
      const x = slots[(i + Math.floor(Math.random() * 2)) % slots.length];
      this.roadblocks.push({
        x: Math.max(-rw * 0.5 + w * 0.5 + 8, Math.min(rw * 0.5 - w * 0.5 - 8, x)),
        y,
        w,
        h,
        kind: i % 2 === 0 ? 'jersey' : 'sawhorse'
      });
    }

    // 2. Moving Cranes along left/right shoulders
    const crSpan = (minY - maxY) / this.zone.craneCount;
    for (let i = 0; i < this.zone.craneCount; i++) {
      const y = minY - 180 - i * crSpan;
      const side = i % 2 === 0 ? -1 : 1;
      const baseX = side * (rw * 0.5 + 48);
      const armLength = rw * 0.78;
      this.cranes.push({
        id: i,
        side,
        baseX,
        y,
        armLength,
        speed: this.zone.craneSpeed * (0.85 + (i % 3) * 0.18),
        phase: i * 1.4,
        loadRadius: 24
      });
    }

    // 3. Uneven Roads (potholes, gravel trenches, steel plates)
    const unSpan = (minY - maxY) / this.zone.unevenCount;
    for (let i = 0; i < this.zone.unevenCount; i++) {
      const y = minY - 120 - i * unSpan - Math.random() * 60;
      const w = 85 + Math.random() * 55;
      const h = 75 + Math.random() * 45;
      const x = (Math.random() - 0.5) * (rw - w - 20);
      const kinds = ['pothole', 'gravel', 'trench'];
      this.unevenPatches.push({
        x,
        y,
        w,
        h,
        kind: kinds[i % kinds.length]
      });
    }
  }

  getCraneTip(crane, time) {
    // Sweeps inward across the road
    const baseAngle = crane.side < 0 ? 0 : Math.PI;
    const sweep = Math.sin(time * crane.speed + crane.phase) * 0.88;
    const angle = baseAngle + sweep;
    return {
      tipX: crane.baseX + Math.cos(angle) * crane.armLength,
      tipY: crane.y + Math.sin(angle) * crane.armLength,
      angle
    };
  }

  update(dt, playerY, playerSpeedPx, onImpactSound) {
    // Spawn falling objects ahead of player
    this.fallTimer -= dt;
    if (this.fallTimer <= 0 && Math.abs(playerY) < this.totalPx - 350) {
      this.fallTimer = this.zone.fallInterval * (0.75 + Math.random() * 0.5);
      const leadDist = 260 + Math.min(340, playerSpeedPx * 0.95);
      const targetX = (Math.random() - 0.5) * (this.zone.roadWidth - 64);
      const targetY = playerY - leadDist - Math.random() * 90;
      const kinds = ['beam', 'crate', 'barrel'];
      this.fallingObjects.push({
        x: targetX,
        y: targetY,
        radius: 22,
        height: 1.0, // 1.0 -> 0.0
        fallDuration: 0.92,
        landedLife: 2.4,
        landed: false,
        justLanded: false,
        kind: kinds[Math.floor(Math.random() * kinds.length)]
      });
    }

    // Update falling objects
    for (let i = this.fallingObjects.length - 1; i >= 0; i--) {
      const obj = this.fallingObjects[i];
      obj.justLanded = false;
      if (!obj.landed) {
        obj.height -= dt / obj.fallDuration;
        if (obj.height <= 0) {
          obj.height = 0;
          obj.landed = true;
          obj.justLanded = true;
          if (onImpactSound) onImpactSound(obj);
        }
      } else {
        obj.landedLife -= dt;
        if (obj.landedLife <= 0 || obj.y > playerY + 300) {
          this.fallingObjects.splice(i, 1);
        }
      }
    }
  }
}

window.ZONES = ZONES;
window.ConstructionZone = ConstructionZone;
