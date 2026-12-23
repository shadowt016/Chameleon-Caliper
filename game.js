// Traffic Rush Courier - Core Game Loop, Cargo Stability Physics & Renderer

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
  const streakBadge = document.getElementById('streak-badge');
  const warningBanner = document.getElementById('warning-banner');
  const warningText = document.getElementById('warning-text');

  const muteBtn = document.getElementById('mute-btn');
  const pauseBtn = document.getElementById('pause-btn');

  // Constants
  const PX_PER_METER = 10;
  const KMH_TO_PX = 3.2;

  // State
  let selectedRoute = 0;
  let state = 'menu'; // 'menu' | 'playing' | 'paused' | 'ended'
  let traffic = null;
  let gameTime = 0;
  let timeRemaining = 0;
  let lastFrame = 0;
  let shakeTime = 0;
  let shakeMag = 0;
  let hitCooldown = 0;
  let rattleCooldown = 0;

  let speedSamples = 0;
  let speedSum = 0;
  let nearMissCount = 0;
  let nearMissStreak = 0;

  const player = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    w: 34,
    h: 66,
    speed: 0,
    tiltAngle: 0,
    stabilityLoad: 0, // -1..1+, >0.78 damages fragile cargo
    integrity: 100,
    boost: 100,
    boosting: false,
    braking: false
  };

  const keys = {};
  const particles = [];
  const floatingTexts = [];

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
      const best = localStorage.getItem(`trc_best_${i}`);
      if (el) el.textContent = best ? `BEST: ${best}` : 'BEST: --';
    }
  }
  refreshBestScores();

  document.querySelectorAll('.route-card').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.route-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      selectedRoute = parseInt(card.dataset.route, 10) || 0;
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
      startGame(selectedRoute);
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

  document.getElementById('start-btn').addEventListener('click', () => startGame(selectedRoute));
  document.getElementById('resume-btn').addEventListener('click', resumeGame);
  document.getElementById('restart-pause-btn').addEventListener('click', () => startGame(selectedRoute));
  document.getElementById('menu-pause-btn').addEventListener('click', showMenu);
  document.getElementById('retry-btn').addEventListener('click', () => startGame(selectedRoute));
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

  function startGame(routeIdx) {
    window.soundEngine.init();
    window.soundEngine.resume();

    traffic = new window.TrafficManager(routeIdx, KMH_TO_PX);
    const route = traffic.route;

    player.x = traffic.getLaneCenterX(Math.floor(route.lanes / 2));
    player.y = 0;
    player.vx = 0;
    player.vy = -route.minPaceKmh * KMH_TO_PX * 0.7;
    player.speed = Math.abs(player.vy);
    player.tiltAngle = 0;
    player.stabilityLoad = 0;
    player.integrity = 100;
    player.boost = 100;
    player.boosting = false;
    player.braking = false;

    traffic.spawnInitial(player.y);

    gameTime = 0;
    timeRemaining = route.timeLimit;
    hitCooldown = 0;
    rattleCooldown = 0;
    shakeTime = 0;
    speedSamples = 0;
    speedSum = 0;
    nearMissCount = 0;
    nearMissStreak = 0;
    particles.length = 0;
    floatingTexts.length = 0;

    routeNameEl.textContent = route.name;
    minSpeedText.textContent = route.minPaceKmh;
    const minPct = (route.minPaceKmh / route.maxSpeedKmh) * 100;
    minSpeedMarker.style.left = `${Math.min(95, minPct)}%`;
    streakBadge.classList.add('hidden');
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
      badge.textContent = 'DELIVERY COMPLETE';
      badge.className = 'report-badge success';
      title.textContent = 'CARGO DELIVERED!';
      reasonEl.textContent = reason;
      score = Math.round(integ * 30 + remSec * 40 + nearMissCount * 120 + avgKmh * 10);

      if (integ >= 92 && remSec >= 10) grade = 'S';
      else if (integ >= 78 && remSec >= 4) grade = 'A';
      else if (integ >= 55) grade = 'B';
      else grade = 'C';

      const prevBest = parseInt(localStorage.getItem(`trc_best_${selectedRoute}`) || '0', 10);
      if (score > prevBest) {
        localStorage.setItem(`trc_best_${selectedRoute}`, String(score));
      }
      window.soundEngine.playSuccess();
    } else {
      badge.textContent = 'DELIVERY FAILED';
      badge.className = 'report-badge fail';
      title.textContent = integ <= 0 ? 'CARGO SHATTERED!' : 'TIME EXPIRED!';
      reasonEl.textContent = reason;
      grade = 'F';
      const distMeters = Math.min(traffic.route.distanceMeters, Math.abs(player.y) / PX_PER_METER);
      score = Math.round((distMeters / traffic.route.distanceMeters) * 500 + nearMissCount * 50);
      window.soundEngine.playFail();
    }

    gradeEl.textContent = grade;
    gradeEl.style.color = grade === 'S' ? '#22d3ee' : grade === 'A' ? '#10b981' : grade === 'F' ? '#ef4444' : '#f59e0b';

    document.getElementById('stat-integrity').textContent = `${integ}%`;
    document.getElementById('stat-nearmiss').textContent = String(nearMissCount);
    document.getElementById('stat-speed').textContent = `${avgKmh} km/h`;
    document.getElementById('stat-score').textContent = score.toLocaleString();
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function spawnSparks(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 70 + Math.random() * 200;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.25 + Math.random() * 0.25,
        maxLife: 0.5,
        color,
        size: 2 + Math.random() * 3
      });
    }
  }

  function addFloatingText(x, y, text, color) {
    floatingTexts.push({ x, y, text, color, life: 0.9, maxLife: 0.9 });
  }

  function triggerShake(mag, dur = 0.22) {
    shakeMag = Math.max(shakeMag, mag);
    shakeTime = Math.max(shakeTime, dur);
  }

  function applyDamage(amount, hitX, hitY, failReason) {
    if (hitCooldown > 0) return;
    player.integrity = Math.max(0, player.integrity - amount);
    hitCooldown = 0.3;
    nearMissStreak = 0;
    triggerShake(Math.min(15, 5 + amount * 0.45), 0.24);
    spawnSparks(hitX, hitY, '#fbbf24', 14);
    window.soundEngine.playImpact(amount / 18);
    if (player.integrity <= 0) {
      endGame(false, failReason || 'Collisions shattered your fragile packages.');
    }
  }

  function updatePhysics(dt) {
    gameTime += dt;
    if (hitCooldown > 0) hitCooldown -= dt;
    if (rattleCooldown > 0) rattleCooldown -= dt;
    if (shakeTime > 0) shakeTime -= dt;

    const route = traffic.route;
    const accelInput = (keys['KeyW'] || keys['ArrowUp']) ? 1 : 0;
    const brakeInput = (keys['KeyS'] || keys['ArrowDown']) ? 1 : 0;
    const steerInput = ((keys['KeyD'] || keys['ArrowRight']) ? 1 : 0) - ((keys['KeyA'] || keys['ArrowLeft']) ? 1 : 0);
    const wantBoost = !!keys['Space'];

    player.braking = brakeInput > 0;
    player.boosting = wantBoost && player.boost > 4 && accelInput > 0;

    if (player.boosting) {
      player.boost = Math.max(0, player.boost - 34 * dt);
    } else {
      player.boost = Math.min(100, player.boost + 11 * dt);
    }

    const maxPxSpeed = route.maxSpeedKmh * KMH_TO_PX * (player.boosting ? 1.2 : 1.0);
    const minPxSpeed = 32 * KMH_TO_PX;

    let forwardSpeed = -player.vy;
    if (accelInput) {
      forwardSpeed += (player.boosting ? 520 : 320) * dt;
    } else if (brakeInput) {
      forwardSpeed -= 540 * dt;
    } else {
      forwardSpeed *= Math.pow(0.76, dt);
    }
    forwardSpeed = Math.max(minPxSpeed, Math.min(maxPxSpeed, forwardSpeed));
    player.vy = -forwardSpeed;
    player.speed = forwardSpeed;

    // Lateral steering with jerk tracking (sudden lane changes destabilize cargo!)
    const prevVx = player.vx;
    const targetVx = steerInput * 265;
    const steerResponse = steerInput === 0 ? 10.5 : 7.8;
    player.vx += (targetVx - player.vx) * Math.min(1, dt * steerResponse);

    const lateralAccel = (player.vx - prevVx) / Math.max(0.001, dt);
    const speedNorm = forwardSpeed / (route.maxSpeedKmh * KMH_TO_PX);
    // Sudden swerve load combines lateral acceleration & high-speed lateral velocity
    const rawLoad = (lateralAccel / 1500) * (0.65 + speedNorm * 0.7) + (player.vx / 380) * speedNorm;
    player.stabilityLoad = player.stabilityLoad * 0.82 + rawLoad * 0.18;
    player.tiltAngle = Math.max(-0.16, Math.min(0.16, player.vx / 1800));

    player.x += player.vx * dt;
    player.y += player.vy * dt;

    // Cargo instability damage from sudden lane changes
    const absLoad = Math.abs(player.stabilityLoad);
    if (absLoad > 0.76) {
      const dmg = (absLoad - 0.76) * 24 * dt;
      player.integrity = Math.max(0, player.integrity - dmg);
      if (rattleCooldown <= 0) {
        window.soundEngine.playRattle();
        rattleCooldown = 0.13;
      }
      if (player.integrity <= 0) {
        endGame(false, 'Sudden lane changes destabilized and shattered the cargo!');
        return;
      }
    }

    // Highway shoulder boundaries
    const halfRoad = traffic.roadWidth * 0.5 - player.w * 0.5 - 4;
    if (Math.abs(player.x) > halfRoad) {
      const sgn = Math.sign(player.x);
      player.x = sgn * halfRoad;
      if (Math.abs(player.vx) > 55) {
        applyDamage(8 + Math.abs(player.vx) * 0.03, player.x + sgn * 16, player.y, 'Guardrail impact destroyed the cargo.');
      }
      player.vx *= -0.35;
    }

    // Update AI Traffic
    traffic.update(dt, player.y);

    // Check collisions & near-misses with AI vehicles
    const kmh = forwardSpeed / KMH_TO_PX;
    for (const v of traffic.vehicles) {
      const dx = Math.abs(player.x - v.x);
      const dy = Math.abs(player.y - v.y);
      const minX = (player.w + v.w) * 0.5 - 3;
      const minY = (player.h + v.h) * 0.5 - 4;

      if (dx < minX && dy < minY) {
        // Collision!
        const penX = minX - dx;
        const penY = minY - dy;
        if (penX < penY) {
          const sgn = Math.sign(player.x - v.x) || 1;
          player.x += sgn * (penX + 3);
          player.vx = sgn * 120;
        } else {
          player.y = v.y + (player.h + v.h) * 0.5 + 3;
          player.vy = -Math.max(minPxSpeed, v.speed * 0.72);
        }
        applyDamage(Math.min(28, 12 + kmh * 0.1), (player.x + v.x) * 0.5, (player.y + v.y) * 0.5, 'Traffic collision shattered the fragile cargo!');
        if (state !== 'playing') return;
      } else if (!v.nearMissed && kmh >= 92) {
        // Near-miss check: passing close beside a vehicle
        if (dx < minX + 20 && dy < minY + 12) {
          v.nearMissed = true;
          nearMissCount++;
          nearMissStreak++;
          player.boost = Math.min(100, player.boost + 16);
          window.soundEngine.playNearMiss();
          if (Math.random() < 0.45 && !v.honked) {
            v.honked = true;
            window.soundEngine.playHorn();
          }
          addFloatingText(player.x, player.y - 45, `NEAR MISS! +BOOST`, '#22d3ee');
        }
      }
    }

    // Boost exhaust particles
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

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const f = floatingTexts[i];
      f.y -= 55 * dt;
      f.life -= dt;
      if (f.life <= 0) floatingTexts.splice(i, 1);
    }

    // Pace & Timer
    speedSum += kmh;
    speedSamples++;

    const belowPace = gameTime > 2.5 && kmh < route.minPaceKmh;
    const timerRate = belowPace ? 1.65 : 1.0;
    timeRemaining -= dt * timerRate;

    if (timeRemaining <= 0) {
      timeRemaining = 0;
      endGame(false, 'Rush-hour deadline missed. Maintain speed above minimum pace!');
      return;
    }

    // Finish line check
    const distMeters = Math.abs(player.y) / PX_PER_METER;
    if (distMeters >= route.distanceMeters) {
      endGame(true, 'Fragile packages delivered through rush-hour traffic!');
      return;
    }

    window.soundEngine.updateEngine(Math.min(1, kmh / route.maxSpeedKmh), player.boosting, true);
    updateHUD(distMeters, kmh, belowPace, absLoad);
  }

  function updateHUD(distMeters, kmh, belowPace, absLoad) {
    const route = traffic.route;
    const pct = Math.min(100, (distMeters / route.distanceMeters) * 100);
    progressFill.style.width = `${pct.toFixed(1)}%`;
    distanceText.textContent = `${Math.round(distMeters)} / ${route.distanceMeters} m`;

    timerValue.textContent = formatTime(timeRemaining);
    if (belowPace) {
      paceStatus.textContent = 'TOO SLOW! (1.6x)';
      paceStatus.className = 'pace-badge slow';
    } else if (kmh >= route.minPaceKmh + 25) {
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

    const gPct = 50 + Math.max(-46, Math.min(46, player.stabilityLoad * 42));
    gNeedle.style.left = `${gPct}%`;
    gNeedle.style.backgroundColor = absLoad > 0.76 ? '#ef4444' : absLoad > 0.48 ? '#f59e0b' : '#22d3ee';

    speedValue.textContent = Math.round(kmh);
    speedFill.style.width = `${Math.min(100, (kmh / route.maxSpeedKmh) * 100)}%`;
    boostStatus.textContent = player.boosting ? 'BOOSTING!' : player.boost > 20 ? 'BOOST READY' : 'RECHARGING';

    if (nearMissStreak > 0) {
      streakBadge.classList.remove('hidden');
      streakBadge.textContent = `NEAR MISS x${nearMissStreak}`;
    } else {
      streakBadge.classList.add('hidden');
    }

    if (absLoad > 0.76) {
      warningBanner.classList.remove('hidden');
      warningText.textContent = 'SUDDEN SWERVE — CARGO UNSTABLE!';
    } else {
      warningBanner.classList.add('hidden');
    }
  }

  function render() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const route = traffic ? traffic.route : window.RUSH_ROUTES[0];
    const theme = route.theme;

    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, w, h);

    if (!traffic) return;

    ctx.save();
    let sx = 0, sy = 0;
    if (shakeTime > 0) {
      sx = (Math.random() - 0.5) * shakeMag * 2;
      sy = (Math.random() - 0.5) * shakeMag * 2;
    }

    // Camera keeps player near bottom-center of screen
    const camX = w * 0.5 + sx;
    const camY = h * 0.74 - player.y + sy;
    ctx.translate(camX, camY);

    const roadW = traffic.roadWidth;
    const topVisY = player.y - h;
    const botVisY = player.y + h * 0.4;

    // Road Asphalt
    ctx.fillStyle = theme.road;
    ctx.fillRect(-roadW * 0.5, topVisY, roadW, botVisY - topVisY);

    // Highway Shoulders
    ctx.fillStyle = theme.shoulder;
    ctx.fillRect(-roadW * 0.5 - 6, topVisY, 6, botVisY - topVisY);
    ctx.fillRect(roadW * 0.5, topVisY, 6, botVisY - topVisY);

    // Dashed Lane Dividers
    ctx.strokeStyle = theme.divider;
    ctx.lineWidth = 3;
    ctx.setLineDash([28, 28]);
    const dashOffset = Math.floor(topVisY / 56) * 56;
    for (let l = 1; l < route.lanes; l++) {
      const lx = -roadW * 0.5 + l * route.laneWidth;
      ctx.beginPath();
      ctx.moveTo(lx, dashOffset);
      ctx.lineTo(lx, botVisY);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Finish Line Gantry
    const finishY = -route.distanceMeters * PX_PER_METER;
    if (finishY > topVisY - 80 && finishY < botVisY + 80) {
      const sq = 16;
      const cols = Math.ceil(roadW / sq);
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#111827';
          ctx.fillRect(-roadW * 0.5 + c * sq, finishY + r * sq, sq, sq);
        }
      }
    }

    // AI Traffic Vehicles
    for (const v of traffic.vehicles) {
      if (v.y < topVisY - 120 || v.y > botVisY + 120) continue;
      drawTrafficVehicle(v, theme.night);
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

    // Player Courier Van
    drawPlayerVan(theme.night);

    // Floating near-miss texts
    ctx.font = '800 13px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    for (const f of floatingTexts) {
      ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  function drawTrafficVehicle(v, isNight) {
    ctx.save();
    ctx.translate(v.x, v.y);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(-v.w * 0.5 + 4, -v.h * 0.5 + 5, v.w, v.h);

    if (isNight) {
      const grad = ctx.createLinearGradient(0, -v.h * 0.5, 0, -v.h * 0.5 - 75);
      grad.addColorStop(0, 'rgba(254, 249, 195, 0.25)');
      grad.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(-v.w * 0.45, -v.h * 0.5 - 75, v.w * 0.9, 75);
    }

    // Body
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.roundRect(-v.w * 0.5, -v.h * 0.5, v.w, v.h, 6);
    ctx.fill();

    // Windshield & Cabin
    ctx.fillStyle = '#0f172a';
    if (v.kind === 'truck') {
      ctx.fillRect(-v.w * 0.4, -v.h * 0.42, v.w * 0.8, 14);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(-v.w * 0.44, -v.h * 0.2, v.w * 0.88, v.h * 0.65);
    } else {
      ctx.fillRect(-v.w * 0.38, -v.h * 0.24, v.w * 0.76, 14);
      ctx.fillRect(-v.w * 0.34, v.h * 0.14, v.w * 0.68, 9);
    }

    // Brake lights
    ctx.fillStyle = v.braking ? '#ff2222' : '#7f1d1d';
    ctx.fillRect(-v.w * 0.42, v.h * 0.5 - 4, 8, 4);
    ctx.fillRect(v.w * 0.42 - 8, v.h * 0.5 - 4, 8, 4);

    // Blinking Turn Signal when about to swerve!
    if (v.signalDir !== 0 && Math.floor(gameTime * 10) % 2 === 0) {
      ctx.fillStyle = '#fbbf24';
      const sx = v.signalDir < 0 ? -v.w * 0.5 - 2 : v.w * 0.5 - 4;
      ctx.fillRect(sx, -v.h * 0.4, 6, 10);
      ctx.fillRect(sx, v.h * 0.3, 6, 10);
    }

    ctx.restore();
  }

  function drawPlayerVan(isNight) {
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.tiltAngle);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(-player.w * 0.5 + 4, -player.h * 0.5 + 6, player.w, player.h);

    // Headlight beams
    const grad = ctx.createLinearGradient(0, -player.h * 0.5, 0, -player.h * 0.5 - (isNight ? 160 : 110));
    grad.addColorStop(0, 'rgba(254, 240, 138, 0.38)');
    grad.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-player.w * 0.4, -player.h * 0.5);
    ctx.lineTo(-player.w * 1.1, -player.h * 0.5 - (isNight ? 160 : 110));
    ctx.lineTo(player.w * 1.1, -player.h * 0.5 - (isNight ? 160 : 110));
    ctx.lineTo(player.w * 0.4, -player.h * 0.5);
    ctx.closePath();
    ctx.fill();

    // Open-top cargo bed
    ctx.fillStyle = '#334155';
    ctx.fillRect(-player.w * 0.5, -player.h * 0.1, player.w, player.h * 0.6);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-player.w * 0.5, -player.h * 0.1, player.w, player.h * 0.6);

    // Fragile crates that visibly shift with sudden lane changes!
    const shiftX = Math.max(-5, Math.min(5, player.stabilityLoad * 4.5));
    ctx.fillStyle = player.integrity > 50 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(-11 + shiftX, -2, 10, 14);
    ctx.fillRect(1 + shiftX, -2, 10, 14);
    ctx.fillRect(-11 + shiftX, 14, 10, 14);
    ctx.fillRect(1 + shiftX, 14, 10, 14);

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
