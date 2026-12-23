// Multi-lane highway configuration & unpredictable traffic AI

const RUSH_ROUTES = [
  {
    id: 0,
    name: 'Midtown Artery',
    lanes: 4,
    laneWidth: 68,
    distanceMeters: 1800,
    timeLimit: 72,
    minPaceKmh: 72,
    maxSpeedKmh: 175,
    trafficDensity: 15,
    swerveChance: 0.28,
    theme: {
      bg: '#0f172a',
      road: '#1e293b',
      shoulder: '#f59e0b',
      divider: 'rgba(248, 250, 252, 0.55)',
      night: false
    }
  },
  {
    id: 1,
    name: 'Harbor Tunnel',
    lanes: 4,
    laneWidth: 64,
    distanceMeters: 2300,
    timeLimit: 80,
    minPaceKmh: 82,
    maxSpeedKmh: 190,
    trafficDensity: 20,
    swerveChance: 0.42,
    theme: {
      bg: '#09111e',
      road: '#172030',
      shoulder: '#38bdf8',
      divider: 'rgba(226, 232, 240, 0.5)',
      night: true
    }
  },
  {
    id: 2,
    name: 'Midnight Ringway',
    lanes: 5,
    laneWidth: 62,
    distanceMeters: 2800,
    timeLimit: 88,
    minPaceKmh: 92,
    maxSpeedKmh: 205,
    trafficDensity: 26,
    swerveChance: 0.55,
    theme: {
      bg: '#060913',
      road: '#141926',
      shoulder: '#ef4444',
      divider: 'rgba(253, 224, 71, 0.55)',
      night: true
    }
  }
];

const VEHICLE_TYPES = [
  { kind: 'sedan', w: 34, h: 66, minKmh: 68, maxKmh: 98, colors: ['#64748b', '#3b82f6', '#10b981', '#e2e8f0', '#8b5cf6'], weight: 45 },
  { kind: 'taxi', w: 34, h: 66, minKmh: 76, maxKmh: 112, colors: ['#facc15'], weight: 20 },
  { kind: 'truck', w: 42, h: 108, minKmh: 54, maxKmh: 74, colors: ['#cbd5e1', '#94a3b8', '#f97316'], weight: 20 },
  { kind: 'sports', w: 32, h: 62, minKmh: 110, maxKmh: 145, colors: ['#ef4444', '#06b6d4', '#ec4899'], weight: 15 }
];

function pickVehicleSpec() {
  const total = VEHICLE_TYPES.reduce((s, v) => s + v.weight, 0);
  let r = Math.random() * total;
  for (const spec of VEHICLE_TYPES) {
    r -= spec.weight;
    if (r <= 0) return spec;
  }
  return VEHICLE_TYPES[0];
}

class TrafficManager {
  constructor(routeIndex, kmhToPx) {
    this.route = RUSH_ROUTES[routeIndex] || RUSH_ROUTES[0];
    this.kmhToPx = kmhToPx;
    this.roadWidth = this.route.lanes * this.route.laneWidth;
    this.vehicles = [];
    this.nextId = 1;
  }

  getLaneCenterX(laneIdx) {
    return -this.roadWidth * 0.5 + this.route.laneWidth * (laneIdx + 0.5);
  }

  spawnInitial(playerY) {
    this.vehicles = [];
    for (let i = 0; i < this.route.trafficDensity; i++) {
      const y = playerY - 260 - i * 115 - Math.random() * 60;
      this.spawnAtY(y);
    }
  }

  spawnAtY(y) {
    const lane = Math.floor(Math.random() * this.route.lanes);
    // Avoid spawning directly on top of another vehicle in the same lane
    for (const v of this.vehicles) {
      if (Math.abs(v.targetLane - lane) === 0 && Math.abs(v.y - y) < 130) {
        return false;
      }
    }
    const spec = pickVehicleSpec();
    const baseKmh = spec.minKmh + Math.random() * (spec.maxKmh - spec.minKmh);
    const speed = baseKmh * this.kmhToPx;
    const color = spec.colors[Math.floor(Math.random() * spec.colors.length)];

    this.vehicles.push({
      id: this.nextId++,
      kind: spec.kind,
      w: spec.w,
      h: spec.h,
      color,
      lane,
      targetLane: lane,
      x: this.getLaneCenterX(lane),
      y,
      speed,
      baseSpeed: speed,
      braking: false,
      signalDir: 0,
      signalTimer: 0,
      decisionTimer: 0.8 + Math.random() * 2.4,
      nearMissed: false,
      honked: false
    });
    return true;
  }

  isLaneSafe(lane, y, selfId) {
    if (lane < 0 || lane >= this.route.lanes) return false;
    for (const v of this.vehicles) {
      if (v.id === selfId) continue;
      if (v.targetLane === lane || v.lane === lane) {
        if (Math.abs(v.y - y) < 115) return false;
      }
    }
    return true;
  }

  update(dt, playerY) {
    // Keep traffic populated ahead & behind player
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.y > playerY + 420 || v.y < playerY - 2200) {
        this.vehicles.splice(i, 1);
      }
    }

    while (this.vehicles.length < this.route.trafficDensity) {
      const spawnY = playerY - 950 - Math.random() * 950;
      if (!this.spawnAtY(spawnY)) break;
    }

    // Update each AI vehicle
    for (const v of this.vehicles) {
      // Check car directly ahead in same lane
      let aheadDist = Infinity;
      let aheadSpeed = v.baseSpeed;
      for (const other of this.vehicles) {
        if (other.id === v.id) continue;
        if (Math.abs(other.x - v.x) < this.route.laneWidth * 0.65 && other.y < v.y) {
          const d = (v.y - v.h * 0.5) - (other.y + other.h * 0.5);
          if (d < aheadDist) {
            aheadDist = d;
            aheadSpeed = other.speed;
          }
        }
      }

      if (aheadDist < 95) {
        v.braking = true;
        v.speed += (Math.max(40, aheadSpeed * 0.92) - v.speed) * Math.min(1, dt * 5);
      } else {
        v.braking = false;
        v.speed += (v.baseSpeed - v.speed) * Math.min(1, dt * 2.2);
      }

      // Unpredictable lane-change logic with turn-signal telegraph
      if (v.signalDir !== 0) {
        v.signalTimer -= dt;
        if (v.signalTimer <= 0) {
          const nextLane = v.lane + v.signalDir;
          if (this.isLaneSafe(nextLane, v.y, v.id)) {
            v.targetLane = nextLane;
          }
          v.signalDir = 0;
        }
      } else if (v.lane === v.targetLane) {
        v.decisionTimer -= dt;
        if (v.decisionTimer <= 0) {
          v.decisionTimer = 1.1 + Math.random() * 2.4;
          const swerveMult = v.kind === 'taxi' || v.kind === 'sports' ? 1.45 : 1.0;
          const urgent = aheadDist < 120 ? 1.6 : 1.0;
          if (Math.random() < this.route.swerveChance * swerveMult * urgent) {
            const dir = Math.random() < 0.5 ? -1 : 1;
            if (this.isLaneSafe(v.lane + dir, v.y, v.id)) {
              v.signalDir = dir;
              v.signalTimer = 0.62; // 0.62s turn signal warning!
            }
          }
        }
      }

      // Smoothly merge toward targetLane X
      const targetX = this.getLaneCenterX(v.targetLane);
      const dx = targetX - v.x;
      if (Math.abs(dx) < 1.5) {
        v.x = targetX;
        v.lane = v.targetLane;
      } else {
        v.x += Math.sign(dx) * Math.min(Math.abs(dx), 115 * dt);
      }

      // Advance forward (negative Y is up the highway)
      v.y -= v.speed * dt;
    }
  }
}

window.RUSH_ROUTES = RUSH_ROUTES;
window.TrafficManager = TrafficManager;
