// Construction Zone Escape - Physics, Suspension Jolt, Hazard Collisions & Renderer

(() => {
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  // UI Elements
  const hud = document.getElementById('hud');
  const startScreen = document.getElementById('start-screen');
  const pauseScreen = document.getElementById('pause-screen');
  const endScreen = document.getElementById('end-screen');

  const progressFill = document.getElementById('progress-fill');
  const routeNameEl = document.getElementById('route-name');
  const distanceText = document.getElementById('distance-text');
  const timerValue = document.getElementById('timer-value');
  const paceStatus = document.getElementById('pace-status');
  const integrityFill = document.getElementById('integrity-fill');
  const integrityValue = document.getElementById('integrity-value');
  const gNeedle = document.getElementById('g-needle');
  const speedValue = document.getElementById('speed-value');
  const speedFill = document.getElementById('speed-fill');
  const minSpeedMarker = document.getElementById('min-speed-marker');
  const minSpeedText = document.getElementById('min-speed-text');
  const boostStatus = document.getElementById('boost-status');
  const warningBanner = document.getElementById('warning-banner');
  const warningText = document.getElementById('warning-text');

  const muteBtn = document.getElementById('mute-btn');
  const pauseBtn = document.getElementById('pause-btn');

  // Constants
  const PX_PER_METER = 10;
  const KMH_TO_PX = 3.2;

  // State
  let selectedZone = 0;
  let state = 'menu';
  let zone = null;
  let gameTime = 0;
  let timeRemaining = 0;
  let lastFrame = 0;
  let shakeTime = 0;
  let shakeMag = 0;
  let hitCooldown = 0;
  let rattleCooldown = 0;
  let speedSamples = 0;
  let speedSum = 0;

  const player = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    w: 36,
    h: 66,
    speed: 0,
    tiltAngle: 0,
    joltLoad: 0,
    onUneven: false,
    integrity: 100,
    boost: 100,
    boosting: false,
    braking: false
  };

  const keys = {};
  const particles = [];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function refreshBestScores() {
    for (let i = 0; i < 3; i++) {
      const el = document.getElementById(`best-${i}`);
      const best = localStorage.getItem(`cze_best_${i}`);
      if (el) el.textContent = best ? `BEST: ${best}` : 'BEST: --';
    }
  }
  refreshBestScores();

  document.querySelectorAll('.route-card').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.route-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      selectedZone = parseInt(card.dataset.route, 10) || 0;
    });
  });

  window.addEventListener('keydown', e => {
    keys[e.code] = true;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state === 'playing') pauseGame();
      else if (state === 'paused') resumeGame();
    }
    if (e.code === 'KeyM') toggleMute();
    if (e.code === 'KeyR' && (state === 'playing' || state === 'paused')) {
      startGame(selectedZone);
    }
  });

  window.addEventListener('keyup', e => {
    keys[e.code] = false;
  });

  function toggleMute() {
    window.soundEngine.init();
    window.soundEngine.muted = !window.soundEngine.muted;
    window.soundEngine.setMuted(window.soundEngine.muted);
    muteBtn.textContent = window.soundEngine.muted ? '🔇' : '🔊';
  }

  muteBtn.addEventListener('click', toggleMute);
  pauseBtn.addEventListener('click', () => {
    if (state === 'playing') pauseGame();
  });

  document.getElementById('start-btn').addEventListener('click', () => startGame(selectedZone));
  document.getElementById('resume-btn').addEventListener('click', resumeGame);
  document.getElementById('restart-pause-btn').addEventListener('click', () => startGame(selectedZone));
  document.getElementById('menu-pause-btn').addEventListener('click', showMenu);
  document.getElementById('retry-btn').addEventListener('click', () => startGame(selectedZone));
  document.getElementById('menu-end-btn').addEventListener('click', showMenu);

  function showMenu() {
    state = 'menu';
    window.soundEngine.updateEngine(0, false, false);
    hud.classList.add('hidden');
    pauseScreen.classList.add('hidden');
    endScreen.classList.add('hidden');
    startScreen.classList.remove('hidden');
    refreshBestScores();
  }

  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused';
    window.soundEngine.updateEngine(0, false, false);
    pauseScreen.classList.remove('hidden');
  }

  function resumeGame() {
    if (state !== 'paused') return;
    state = 'playing';
    pauseScreen.classList.add('hidden');
    lastFrame = performance.now();
  }

  function startGame(zoneIdx) {
    window.soundEngine.init();
    window.soundEngine.resume();

    zone = new window.ConstructionZone(zoneIdx, PX_PER_METER);
    const z = zone.zone;

    player.x = 0;
    player.y = 0;
    player.vx = 0;
    player.vy = -z.minPaceKmh * KMH_TO_PX * 0.65;
    player.speed = Math.abs(player.vy);
    player.tiltAngle = 0;
    player.joltLoad = 0;
    player.onUneven = false;
    player.integrity = 100;
    player.boost = 100;
    player.boosting = false;
    player.braking = false;

    gameTime = 0;
    timeRemaining = z.timeLimit;
    hitCooldown = 0;
    rattleCooldown = 0;
    shakeTime = 0;
    speedSamples = 0;
    speedSum = 0;
    particles.length = 0;

    routeNameEl.textContent = z.name;
    minSpeedText.textContent = z.minPaceKmh;
    const minPct = (z.minPaceKmh / z.maxSpeedKmh) * 100;
    minSpeedMarker.style.left = `${Math.min(95, minPct)}%`;
    warningBanner.classList.add('hidden');

    startScreen.classList.add('hidden');
    pauseScreen.classList.add('hidden');
    endScreen.classList.add('hidden');
    hud.classList.remove('hidden');

    state = 'playing';
    lastFrame = performance.now();
  }

  function endGame(won, reason) {
    state = 'ended';
    window.soundEngine.updateEngine(0, false, false);
    hud.classList.add('hidden');
    endScreen.classList.remove('hidden');

    const badge = document.getElementById('report-badge');
    const title = document.getElementById('report-title');
    const reasonEl = document.getElementById('report-reason');
    const gradeEl = document.getElementById('report-grade');

    const avgKmh = speedSamples > 0 ? Math.round(speedSum / speedSamples) : 0;
    const integ = Math.max(0, Math.round(player.integrity));
    const remSec = Math.max(0, Math.ceil(timeRemaining));

    let score = 0;
    let grade = 'F';

    if (won) {
      badge.textContent = 'ESCAPED SAFELY';
      badge.className = 'report-badge success';
      title.textContent = 'CARGO DELIVERED!';
      reasonEl.textContent = reason;
      score = Math.round(integ * 30 + remSec * 45 + avgKmh * 10);

      if (integ >= 90 && remSec >= 10) grade = 'S';
      else if (integ >= 75 && remSec >= 4) grade = 'A';
      else if (integ >= 50) grade = 'B';
      else grade = 'C';

      const prevBest = parseInt(localStorage.getItem(`cze_best_${selectedZone}`) || '0', 10);
      if (score > prevBest) {
        localStorage.setItem(`cze_best_${selectedZone}`, String(score));
      }
      window.soundEngine.playSuccess();
    } else {
      badge.textContent = 'ESCAPE FAILED';
      badge.className = 'report-badge fail';
      title.textContent = integ <= 0 ? 'CARGO DESTROYED!' : 'TIME EXPIRED!';
      reasonEl.textContent = reason;
      grade = 'F';
      const distMeters = Math.min(zone.zone.distanceMeters, Math.abs(player.y) / PX_PER_METER);
      score = Math.round((distMeters / zone.zone.distanceMeters) * 500);
      window.soundEngine.playFail();
    }

    gradeEl.textContent = grade;
    gradeEl.style.color = grade === 'S' ? '#22d3ee' : grade === 'A' ? '#10b981' : grade === 'F' ? '#ef4444' : '#f59e0b';

    document.getElementById('stat-integrity').textContent = `${integ}%`;
    document.getElementById('stat-time').textContent = formatTime(remSec);
    document.getElementById('stat-speed').textContent = `${avgKmh} km/h`;
    document.getElementById('stat-score').textContent = score.toLocaleString();
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function spawnParticles(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 190;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.25 + Math.random() * 0.28,
        maxLife: 0.53,
        color,
        size: 2 + Math.random() * 3.5
      });
    }
  }

  function triggerShake(mag, dur = 0.2) {
    shakeMag = Math.max(shakeMag, mag);
    shakeTime = Math.max(shakeTime, dur);
  }

  function applyDamage(amount, hitX, hitY, failReason) {
    if (hitCooldown > 0) return;
    player.integrity = Math.max(0, player.integrity - amount);
    hitCooldown = 0.32;
    triggerShake(Math.min(16, 5 + amount * 0.45), 0.24);
    spawnParticles(hitX, hitY, '#fbbf24', 14);
    window.soundEngine.playImpact(amount / 18);
    if (player.integrity <= 0) {
      endGame(false, failReason || 'Construction hazards destroyed your fragile cargo!');
    }
  }

  function updatePhysics(dt) {
    gameTime += dt;
    if (hitCooldown > 0) hitCooldown -= dt;
    if (rattleCooldown > 0) rattleCooldown -= dt;
    if (shakeTime > 0) shakeTime -= dt;

    const z = zone.zone;
    const accelInput = (keys['KeyW'] || keys['ArrowUp']) ? 1 : 0;
    const brakeInput = (keys['KeyS'] || keys['ArrowDown']) ? 1 : 0;
    const steerInput = ((keys['KeyD'] || keys['ArrowRight']) ? 1 : 0) - ((keys['KeyA'] || keys['ArrowLeft']) ? 1 : 0);
    const wantBoost = !!keys['Space'];

    player.braking = brakeInput > 0;
    player.boosting = wantBoost && player.boost > 4 && accelInput > 0;

    if (player.boosting) {
      player.boost = Math.max(0, player.boost - 34 * dt);
    } else {
      player.boost = Math.min(100, player.boost + 12 * dt);
    }

    const maxPxSpeed = z.maxSpeedKmh * KMH_TO_PX * (player.boosting ? 1.2 : 1.0);
    const minPxSpeed = 24 * KMH_TO_PX;

    let forwardSpeed = -player.vy;
    if (accelInput) {
      forwardSpeed += (player.boosting ? 500 : 310) * dt;
    } else if (brakeInput) {
      forwardSpeed -= 520 * dt;
    } else {
      forwardSpeed *= Math.pow(0.72, dt);
    }

    // Check uneven road patches (potholes, gravel, steel trench plates)
    player.onUneven = false;
    for (const p of zone.unevenPatches) {
      if (Math.abs(player.x - p.x) < (p.w + player.w) * 0.45 &&
          Math.abs(player.y - p.y) < (p.h + player.h) * 0.45) {
        player.onUneven = true;
        break;
      }
    }

    if (player.onUneven) {
      forwardSpeed *= Math.pow(0.65, dt);
    }

    forwardSpeed = Math.max(minPxSpeed, Math.min(maxPxSpeed, forwardSpeed));
    player.vy = -forwardSpeed;
    player.speed = forwardSpeed;

    // Lateral steering
    const targetVx = steerInput * 245;
    player.vx += (targetVx - player.vx) * Math.min(1, dt * 8.5);
    player.tiltAngle = Math.max(-0.15, Math.min(0.15, player.vx / 1700));

    player.x += player.vx * dt;
    player.y += player.vy * dt;

    // Suspension jolt & cargo rattle on uneven roads at high speed
    const kmh = forwardSpeed / KMH_TO_PX;
    let rawJolt = player.vx / 340;
    if (player.onUneven && kmh > 68) {
      const excess = (kmh - 68) / 80;
      rawJolt = Math.sin(gameTime * 38) * Math.min(1.15, 0.72 + excess * 0.5);
      triggerShake(3.5, 0.08);
      player.integrity = Math.max(0, player.integrity - excess * 16 * dt);
      if (rattleCooldown <= 0) {
        window.soundEngine.playRattle();
        rattleCooldown = 0.12;
      }
      if (player.integrity <= 0) {
        endGame(false, 'Speeding over uneven roads rattled your fragile cargo apart!');
        return;
      }
    }
    player.joltLoad = player.joltLoad * 0.75 + rawJolt * 0.25;

    // Shoulder / cone boundaries
    const halfRoad = z.roadWidth * 0.5 - player.w * 0.5 - 6;
    if (Math.abs(player.x) > halfRoad) {
      const sgn = Math.sign(player.x);
      player.x = sgn * halfRoad;
      if (Math.abs(player.vx) > 65) {
        applyDamage(8 + Math.abs(player.vx) * 0.03, player.x + sgn * 16, player.y, 'Roadside barrier impact destroyed the cargo.');
      }
      player.vx *= -0.35;
    }

    // Update falling objects
    zone.update(dt, player.y, forwardSpeed, obj => {
      spawnParticles(obj.x, obj.y, '#94a3b8', 12);
      if (Math.abs(obj.y - player.y) < 520) {
        window.soundEngine.playDebrisThud();
      }
    });

    // 1. Roadblock collisions
    for (const rb of zone.roadblocks) {
      if (Math.abs(rb.y - player.y) > 90) continue;
      const dx = Math.abs(player.x - rb.x);
      const dy = Math.abs(player.y - rb.y);
      const minX = (player.w + rb.w) * 0.5 - 4;
      const minY = (player.h + rb.h) * 0.5 - 4;
      if (dx < minX && dy < minY) {
        const penX = minX - dx;
        const penY = minY - dy;
        if (penX < penY) {
          player.x += (Math.sign(player.x - rb.x) || 1) * (penX + 3);
          player.vx *= -0.4;
        } else {
          player.y += (Math.sign(player.y - rb.y) || 1) * (penY + 3);
          player.vy = -minPxSpeed;
        }
        applyDamage(Math.min(26, 13 + kmh * 0.1), rb.x, rb.y, 'Roadblock collision shattered the fragile cargo!');
        if (state !== 'playing') return;
      }
    }

    // 2. Moving Crane suspended load collisions
    for (const cr of zone.cranes) {
      if (Math.abs(cr.y - player.y) > cr.armLength + 120) continue;
      const tip = zone.getCraneTip(cr, gameTime);
      const dist = Math.hypot(player.x - tip.tipX, player.y - tip.tipY);
      if (dist < cr.loadRadius + 18) {
        const ang = Math.atan2(player.y - tip.tipY, player.x - tip.tipX);
        player.x += Math.cos(ang) * 14;
        player.y += Math.sin(ang) * 14;
        player.vy = -minPxSpeed;
        applyDamage(Math.min(28, 16 + kmh * 0.09), tip.tipX, tip.tipY, 'Struck by a swinging crane load!');
        if (state !== 'playing') return;
      }
    }

    // 3. Falling Object collisions (when landed)
    for (const obj of zone.fallingObjects) {
      if (!obj.landed) continue;
      const dist = Math.hypot(player.x - obj.x, player.y - obj.y);
      if (dist < obj.radius + 17) {
        const ang = Math.atan2(player.y - obj.y, player.x - obj.x);
        player.x += Math.cos(ang) * 12;
        player.y += Math.sin(ang) * 12;
        player.vy = -minPxSpeed;
        applyDamage(Math.min(26, 14 + kmh * 0.1), obj.x, obj.y, 'Hit fallen construction debris!');
        if (state !== 'playing') return;
      }
    }

    // Boost particles
    if (player.boosting && Math.random() < 0.75) {
      particles.push({
        x: player.x + (Math.random() - 0.5) * 14,
        y: player.y + player.h * 0.5 + 4,
        vx: (Math.random() - 0.5) * 40,
        vy: 140 + Math.random() * 80,
        life: 0.22,
        maxLife: 0.22,
        color: '#22d3ee',
        size: 4
      });
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // Pace & Timer
    speedSum += kmh;
    speedSamples++;
    const belowPace = gameTime > 2.5 && kmh < z.minPaceKmh;
    const timerRate = belowPace ? 1.6 : 1.0;
    timeRemaining -= dt * timerRate;

    if (timeRemaining <= 0) {
      timeRemaining = 0;
      endGame(false, 'Escape deadline missed. Keep moving through the work zone!');
      return;
    }

    const distMeters = Math.abs(player.y) / PX_PER_METER;
    if (distMeters >= z.distanceMeters) {
      endGame(true, 'Fragile cargo escaped the construction zone intact!');
      return;
    }

    window.soundEngine.updateEngine(Math.min(1, kmh / z.maxSpeedKmh), player.boosting, true);
    updateHUD(distMeters, kmh, belowPace);
  }

  function updateHUD(distMeters, kmh, belowPace) {
    const z = zone.zone;
    const pct = Math.min(100, (distMeters / z.distanceMeters) * 100);
    progressFill.style.width = `${pct.toFixed(1)}%`;
    distanceText.textContent = `${Math.round(distMeters)} / ${z.distanceMeters} m`;

    timerValue.textContent = formatTime(timeRemaining);
    if (belowPace) {
      paceStatus.textContent = 'TOO SLOW! (1.6x)';
      paceStatus.className = 'pace-badge slow';
    } else if (kmh >= z.minPaceKmh + 22) {
      paceStatus.textContent = 'FAST PACE';
      paceStatus.className = 'pace-badge fast';
    } else {
      paceStatus.textContent = 'PACE OK';
      paceStatus.className = 'pace-badge ok';
    }

    const integ = Math.max(0, Math.round(player.integrity));
    integrityFill.style.width = `${integ}%`;
    integrityValue.textContent = `${integ}%`;
    integrityFill.style.backgroundColor = integ > 65 ? '#10b981' : integ > 30 ? '#f59e0b' : '#ef4444';

    const gPct = 50 + Math.max(-46, Math.min(46, player.joltLoad * 42));
    gNeedle.style.left = `${gPct}%`;
    gNeedle.style.backgroundColor = (player.onUneven && kmh > 68) ? '#ef4444' : '#22d3ee';

    speedValue.textContent = Math.round(kmh);
    speedFill.style.width = `${Math.min(100, (kmh / z.maxSpeedKmh) * 100)}%`;
    boostStatus.textContent = player.boosting ? 'BOOSTING!' : player.boost > 20 ? 'BOOST READY' : 'RECHARGING';

    const hasIncomingFall = zone.fallingObjects.some(o => !o.landed && o.y > player.y - 450 && o.y < player.y + 40);
    if (player.onUneven && kmh > 68) {
      warningBanner.classList.remove('hidden');
      warningText.textContent = 'UNEVEN ROAD — BRAKE TO PROTECT CARGO!';
    } else if (hasIncomingFall) {
      warningBanner.classList.remove('hidden');
      warningText.textContent = 'FALLING DEBRIS — DODGE TARGET ZONE!';
    } else {
      warningBanner.classList.add('hidden');
    }
  }

  function render() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const z = zone ? zone.zone : window.ZONES[0];
    const theme = z.theme;

    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, w, h);

    if (!zone) return;

    ctx.save();
    let sx = 0, sy = 0;
    if (shakeTime > 0) {
      sx = (Math.random() - 0.5) * shakeMag * 2;
      sy = (Math.random() - 0.5) * shakeMag * 2;
    }

    ctx.translate(w * 0.5 + sx, h * 0.74 - player.y + sy);

    const rw = z.roadWidth;
    const topVisY = player.y - h;
    const botVisY = player.y + h * 0.4;

    // Construction dirt shoulders
    ctx.fillStyle = theme.dirt;
    ctx.fillRect(-rw * 0.5 - 90, topVisY, rw + 180, botVisY - topVisY);

    // Road Asphalt
    ctx.fillStyle = theme.road;
    ctx.fillRect(-rw * 0.5, topVisY, rw, botVisY - topVisY);

    // Work-zone boundary stripes & cones
    ctx.fillStyle = theme.shoulder;
    ctx.fillRect(-rw * 0.5 - 6, topVisY, 6, botVisY - topVisY);
    ctx.fillRect(rw * 0.5, topVisY, 6, botVisY - topVisY);

    const coneStart = Math.floor(topVisY / 110) * 110;
    for (let cy = coneStart; cy < botVisY; cy += 110) {
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(-rw * 0.5 - 10, cy, 5, 0, Math.PI * 2);
      ctx.arc(rw * 0.5 + 10, cy, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center dashed line
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 3;
    ctx.setLineDash([24, 24]);
    ctx.beginPath();
    ctx.moveTo(0, Math.floor(topVisY / 48) * 48);
    ctx.lineTo(0, botVisY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 1. Uneven Road Patches
    for (const p of zone.unevenPatches) {
      if (p.y < topVisY - 140 || p.y > botVisY + 140) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      if (p.kind === 'trench') {
        ctx.fillStyle = '#475569';
        ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.strokeRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
      } else if (p.kind === 'gravel') {
        ctx.fillStyle = '#57534e';
        ctx.beginPath();
        ctx.roundRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h, 12);
        ctx.fill();
        ctx.fillStyle = '#78716c';
        for (let k = -2; k <= 2; k++) {
          ctx.fillRect(k * 14, (k % 2) * 12, 6, 5);
        }
      } else {
        ctx.fillStyle = '#1c1917';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.w * 0.48, p.h * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#44403c';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Finish Line
    const finishY = -z.distanceMeters * PX_PER_METER;
    if (finishY > topVisY - 80 && finishY < botVisY + 80) {
      const sq = 16;
      const cols = Math.ceil(rw / sq);
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#111827';
          ctx.fillRect(-rw * 0.5 + c * sq, finishY + r * sq, sq, sq);
        }
      }
    }

    // 2. Roadblocks
    for (const rb of zone.roadblocks) {
      if (rb.y < topVisY - 60 || rb.y > botVisY + 60) continue;
      ctx.save();
      ctx.translate(rb.x, rb.y);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(-rb.w * 0.5 + 4, -rb.h * 0.5 + 4, rb.w, rb.h);

      ctx.fillStyle = rb.kind === 'jersey' ? '#94a3b8' : '#f97316';
      ctx.fillRect(-rb.w * 0.5, -rb.h * 0.5, rb.w, rb.h);
      ctx.fillStyle = '#111827';
      for (let x = -rb.w * 0.5 + 6; x < rb.w * 0.5 - 6; x += 18) {
        ctx.fillRect(x, -rb.h * 0.5, 8, rb.h);
      }
      ctx.restore();
    }

    // 3. Player Courier Truck
    drawPlayerTruck();

    // 4. Falling Objects (drawn above truck!)
    for (const obj of zone.fallingObjects) {
      if (obj.y < topVisY - 120 || obj.y > botVisY + 120) continue;
      if (!obj.landed) {
        // Pulsing ground target warning
        const pulse = 0.6 + 0.4 * Math.sin(gameTime * 18);
        ctx.strokeStyle = `rgba(239, 68, 68, ${pulse})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(obj.x, obj.y, obj.radius + 6, 0, Math.PI * 2);
        ctx.stroke();

        // Shrinking ground shadow
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.arc(obj.x, obj.y, obj.radius * (1 - obj.height * 0.55), 0, Math.PI * 2);
        ctx.fill();

        // Descending object scaled up with height
        const scale = 1 + obj.height * 1.45;
        const drawY = obj.y - obj.height * 160;
        ctx.save();
        ctx.translate(obj.x, drawY);
        ctx.scale(scale, scale);
        ctx.fillStyle = obj.kind === 'beam' ? '#ef4444' : obj.kind === 'barrel' ? '#f97316' : '#d97706';
        ctx.fillRect(-14, -14, 28, 28);
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.strokeRect(-14, -14, 28, 28);
        ctx.restore();
      } else {
        // Landed rubble
        ctx.fillStyle = '#78716c';
        ctx.beginPath();
        ctx.arc(obj.x, obj.y, obj.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(obj.x - 10, obj.y - 6, 20, 12);
      }
    }

    // 5. Moving Cranes (drawn overhead!)
    for (const cr of zone.cranes) {
      if (cr.y < topVisY - cr.armLength - 60 || cr.y > botVisY + cr.armLength + 60) continue;
      const tip = zone.getCraneTip(cr, gameTime);

      // Crane tower base
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(cr.baseX - 18, cr.y - 18, 36, 36);
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 3;
      ctx.strokeRect(cr.baseX - 18, cr.y - 18, 36, 36);

      // Boom shadow
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(cr.baseX + 12, cr.y + 18);
      ctx.lineTo(tip.tipX + 12, tip.tipY + 18);
      ctx.stroke();

      // Crane boom arm
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(cr.baseX, cr.y);
      ctx.lineTo(tip.tipX, tip.tipY);
      ctx.stroke();

      // Suspended steel girder load
      ctx.save();
      ctx.translate(tip.tipX, tip.tipY);
      ctx.rotate(tip.angle);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-16, -24, 32, 48);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(-12, -18, 24, 8);
      ctx.fillRect(-12, 10, 24, 8);
      ctx.restore();
    }

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  function drawPlayerTruck() {
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.tiltAngle);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(-player.w * 0.5 + 4, -player.h * 0.5 + 6, player.w, player.h);

    // Headlight beams
    const grad = ctx.createLinearGradient(0, -player.h * 0.5, 0, -player.h * 0.5 - 125);
    grad.addColorStop(0, 'rgba(254, 240, 138, 0.36)');
    grad.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-player.w * 0.4, -player.h * 0.5);
    ctx.lineTo(-player.w * 1.1, -player.h * 0.5 - 125);
    ctx.lineTo(player.w * 1.1, -player.h * 0.5 - 125);
    ctx.lineTo(player.w * 0.4, -player.h * 0.5);
    ctx.closePath();
    ctx.fill();

    // Open-top cargo bed
    ctx.fillStyle = '#334155';
    ctx.fillRect(-player.w * 0.5, -player.h * 0.1, player.w, player.h * 0.6);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-player.w * 0.5, -player.h * 0.1, player.w, player.h * 0.6);

    // Fragile crates shaking with joltLoad
    const shiftX = Math.max(-5, Math.min(5, player.joltLoad * 4.5));
    ctx.fillStyle = player.integrity > 50 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(-12 + shiftX, -2, 10, 14);
    ctx.fillRect(2 + shiftX, -2, 10, 14);
    ctx.fillRect(-12 + shiftX, 14, 10, 14);
    ctx.fillRect(2 + shiftX, 14, 10, 14);

    // Cab
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-player.w * 0.5, -player.h * 0.5, player.w, player.h * 0.4);
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(-player.w * 0.4, -player.h * 0.44, player.w * 0.8, 11);

    // Brake lights
    if (player.braking) {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-player.w * 0.45, player.h * 0.5 - 3, 8, 4);
      ctx.fillRect(player.w * 0.45 - 8, player.h * 0.5 - 3, 8, 4);
    }

    ctx.restore();
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;

    if (state === 'playing') {
      updatePhysics(dt);
    }
    render();
    requestAnimationFrame(loop);
  }

  lastFrame = performance.now();
  requestAnimationFrame(loop);
})();
