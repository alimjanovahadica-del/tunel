(() => {
  // --- Web Audio Sintezator ---
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    init() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume();
      }
    }

    toggle() {
      this.enabled = !this.enabled;
      if (this.enabled) this.init();
      return this.enabled;
    }

    playTone(freq, endFreq, duration, type = "sine", gainVal = 0.12) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }

      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    pickup() {
      this.playTone(520, 1040, 0.14, "triangle", 0.14);
    }

    heal() {
      this.playTone(390, 780, 0.22, "sine", 0.15);
    }

    hit() {
      this.playTone(170, 48, 0.28, "sawtooth", 0.2);
    }

    gameOver() {
      this.playTone(260, 65, 0.55, "sawtooth", 0.18);
    }
  }

  const sound = new SoundEngine();

  // --- DOM Elementlar ---
  const container = document.getElementById("game-container");
  const scoreEl = document.getElementById("score-val");
  const bestEl = document.getElementById("best-val");
  const shieldBar = document.getElementById("shield-bar");
  const turboBanner = document.getElementById("turbo-indicator");
  const overlay = document.getElementById("overlay");
  const gameoverSummary = document.getElementById("gameover-summary");
  const finalScoreEl = document.getElementById("final-score");
  const finalBestEl = document.getElementById("final-best");
  const startBtn = document.getElementById("start-btn");
  const soundBtn = document.getElementById("sound-btn");

  const STORAGE_KEY = "kiber_tunnel_3d_best_v1";
  let bestScore = parseInt(localStorage.getItem(STORAGE_KEY) || "0", 10) || 0;
  bestEl.textContent = bestScore;

  // --- Three.js Sahna ---
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x050711, 0.022);

  const camera = new THREE.PerspectiveCamera(
    72,
    window.innerWidth / window.innerHeight,
    0.1,
    180
  );
  camera.position.set(0, 1.2, 6.5);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.appendChild(renderer.domElement);

  // Yorug'lik
  const ambientLight = new THREE.AmbientLight(0x6c8cff, 1.1);
  scene.add(ambientLight);

  const dirLight = new THREE.DirectionalLight(0x00f0ff, 1.6);
  dirLight.position.set(5, 10, 7);
  scene.add(dirLight);

  const magentaLight = new THREE.PointLight(0xff3b7f, 2.2, 35);
  scene.add(magentaLight);

  // Tunnel halqalari
  const tunnelRadius = 5.4;
  const ringCount = 26;
  const ringSpacing = 5.2;
  const tunnelRings = [];

  const ringGeo = new THREE.TorusGeometry(tunnelRadius, 0.08, 10, 48);
  for (let i = 0; i < ringCount; i++) {
    const isAccent = i % 3 === 0;
    const ringMat = new THREE.MeshBasicMaterial({
      color: isAccent ? 0x00f0ff : 0x3a2ca5
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.z = -i * ringSpacing;
    scene.add(ring);
    tunnelRings.push(ring);
  }

  // Kosmik kema
  const shipGroup = new THREE.Group();

  const hullGeo = new THREE.ConeGeometry(0.55, 1.9, 6);
  hullGeo.rotateX(-Math.PI / 2);
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x00a8cc,
    emissiveIntensity: 0.45,
    metalness: 0.6,
    roughness: 0.25
  });
  const hull = new THREE.Mesh(hullGeo, hullMat);
  shipGroup.add(hull);

  const wingGeo = new THREE.BoxGeometry(1.75, 0.08, 0.65);
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xff3b7f,
    emissive: 0xff3b7f,
    emissiveIntensity: 0.35
  });
  const wings = new THREE.Mesh(wingGeo, wingMat);
  wings.position.set(0, -0.05, 0.25);
  shipGroup.add(wings);

  const engineGlowGeo = new THREE.SphereGeometry(0.24, 12, 12);
  const engineGlowMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
  const engineGlow = new THREE.Mesh(engineGlowGeo, engineGlowMat);
  engineGlow.position.set(0, 0, 0.98);
  shipGroup.add(engineGlow);

  scene.add(shipGroup);

  // --- O'yin holati ---
  let state = "menu"; // "menu" | "playing" | "gameover"
  let score = 0;
  let shield = 100;
  let baseSpeed = 24;
  let turboTimer = 0;
  let spawnTimer = 0;
  let obstacles = [];
  let collectibles = [];
  let particles = [];

  // Boshqaruv holati
  const keys = {};
  let pointerActive = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let targetX = 0;
  let targetY = 0;

  function clearEntities() {
    for (const item of obstacles) scene.remove(item.mesh);
    for (const item of collectibles) scene.remove(item.mesh);
    for (const p of particles) scene.remove(p.mesh);
    obstacles = [];
    collectibles = [];
    particles = [];
  }

  function spawnBurst(pos, colorHex, count = 14) {
    const geo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9
      );
      scene.add(mesh);
      particles.push({ mesh, vel, life: 0.55 });
    }
  }

  function randomTunnelPos(maxR = tunnelRadius - 1.35) {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * maxR;
    return {
      x: Math.cos(angle) * r,
      y: Math.sin(angle) * r
    };
  }

  function spawnWave() {
    const zPos = -110;
    const isBar = Math.random() < 0.42;

    if (isBar) {
      const barGeo = new THREE.BoxGeometry(3.4, 0.34, 0.34);
      const barMat = new THREE.MeshStandardMaterial({
        color: 0xff2a6d,
        emissive: 0xff2a6d,
        emissiveIntensity: 0.85
      });
      const bar = new THREE.Mesh(barGeo, barMat);
      const pos = randomTunnelPos(tunnelRadius - 1.7);
      bar.position.set(pos.x, pos.y, zPos);
      bar.rotation.z = Math.random() * Math.PI;
      scene.add(bar);
      obstacles.push({
        mesh: bar,
        type: "laser",
        radius: 1.45,
        rotSpeed: (Math.random() > 0.5 ? 1 : -1) * (1.8 + Math.random() * 1.8)
      });
    } else {
      const astGeo = new THREE.DodecahedronGeometry(0.85, 0);
      const astMat = new THREE.MeshStandardMaterial({
        color: 0x8d6cab,
        emissive: 0x3d1e6d,
        emissiveIntensity: 0.5,
        roughness: 0.7
      });
      const ast = new THREE.Mesh(astGeo, astMat);
      const pos = randomTunnelPos(tunnelRadius - 1.4);
      ast.position.set(pos.x, pos.y, zPos);
      scene.add(ast);
      obstacles.push({
        mesh: ast,
        type: "asteroid",
        radius: 0.92,
        rotSpeed: 2.2
      });
    }

    // Energiya yoki qalqon moduli
    if (Math.random() < 0.68) {
      const isHeal = shield < 55 && Math.random() < 0.45;
      const itemGeo = new THREE.OctahedronGeometry(0.45, 0);
      const itemMat = new THREE.MeshStandardMaterial({
        color: isHeal ? 0x06d6a0 : 0xffd166,
        emissive: isHeal ? 0x06d6a0 : 0xffb703,
        emissiveIntensity: 0.8
      });
      const item = new THREE.Mesh(itemGeo, itemMat);
      const pos = randomTunnelPos(tunnelRadius - 1.4);
      item.position.set(pos.x, pos.y, zPos - 6);
      scene.add(item);
      collectibles.push({
        mesh: item,
        kind: isHeal ? "heal" : "energy",
        radius: 0.75
      });
    }
  }

  function updateShieldUI() {
    const clamped = Math.max(0, Math.min(100, shield));
    shieldBar.style.width = clamped + "%";
    if (clamped > 50) {
      shieldBar.style.background = "linear-gradient(90deg, #06d6a0, #00f0ff)";
    } else if (clamped > 25) {
      shieldBar.style.background = "linear-gradient(90deg, #ffd166, #f77f00)";
    } else {
      shieldBar.style.background = "linear-gradient(90deg, #ff3b7f, #d62828)";
    }
  }

  function startGame() {
    sound.init();
    clearEntities();
    score = 0;
    shield = 100;
    baseSpeed = 24;
    turboTimer = 0;
    spawnTimer = 0.2;
    targetX = 0;
    targetY = 0;
    shipGroup.position.set(0, 0, 0);
    shipGroup.rotation.set(0, 0, 0);

    scoreEl.textContent = "0";
    updateShieldUI();
    turboBanner.classList.add("hidden");
    gameoverSummary.classList.add("hidden");
    overlay.classList.add("hidden");
    state = "playing";
  }

  function endGame() {
    state = "gameover";
    sound.gameOver();
    turboBanner.classList.add("hidden");

    const finalScore = Math.floor(score);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      localStorage.setItem(STORAGE_KEY, String(bestScore));
    }

    bestEl.textContent = bestScore;
    finalScoreEl.textContent = finalScore;
    finalBestEl.textContent = bestScore;
    gameoverSummary.classList.remove("hidden");
    startBtn.textContent = "QAYTA O'YNASH";
    overlay.classList.remove("hidden");
  }

  // --- Hodisalar ---
  startBtn.addEventListener("click", startGame);

  soundBtn.addEventListener("click", () => {
    const active = sound.toggle();
    soundBtn.textContent = active ? "🔊" : "🔇";
  });

  window.addEventListener("keydown", (e) => {
    keys[e.code] = true;
    if (state !== "playing" && (e.code === "Enter" || e.code === "Space")) {
      e.preventDefault();
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  renderer.domElement.addEventListener("pointerdown", (e) => {
    if (state !== "playing") return;
    pointerActive = true;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
  });

  window.addEventListener("pointermove", (e) => {
    if (!pointerActive || state !== "playing") return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    targetX += dx * 0.022;
    targetY -= dy * 0.022;
  });

  window.addEventListener("pointerup", () => {
    pointerActive = false;
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // --- Asosiy Loop ---
  let lastTime = performance.now();

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (state === "playing") {
      baseSpeed = Math.min(54, baseSpeed + dt * 0.45);
      if (turboTimer > 0) {
        turboTimer -= dt;
        if (turboTimer <= 0) {
          turboBanner.classList.add("hidden");
        }
      }

      const speedMultiplier = turboTimer > 0 ? 1.55 : 1.0;
      const currentSpeed = baseSpeed * speedMultiplier;

      score += currentSpeed * dt * 2.2;
      scoreEl.textContent = Math.floor(score);

      // Klaviatura harakati
      const moveSpeed = 8.2 * dt;
      if (keys["KeyA"] || keys["ArrowLeft"]) targetX -= moveSpeed;
      if (keys["KeyD"] || keys["ArrowRight"]) targetX += moveSpeed;
      if (keys["KeyW"] || keys["ArrowUp"]) targetY += moveSpeed;
      if (keys["KeyS"] || keys["ArrowDown"]) targetY -= moveSpeed;

      // Tunnel ichida ushlab turish
      const maxOffset = tunnelRadius - 1.25;
      const dist = Math.hypot(targetX, targetY);
      if (dist > maxOffset) {
        targetX = (targetX / dist) * maxOffset;
        targetY = (targetY / dist) * maxOffset;
      }

      const prevX = shipGroup.position.x;
      const prevY = shipGroup.position.y;
      shipGroup.position.x += (targetX - shipGroup.position.x) * Math.min(1, dt * 14);
      shipGroup.position.y += (targetY - shipGroup.position.y) * Math.min(1, dt * 14);

      const vx = (shipGroup.position.x - prevX) / Math.max(dt, 0.001);
      const vy = (shipGroup.position.y - prevY) / Math.max(dt, 0.001);
      shipGroup.rotation.z = -vx * 0.065;
      shipGroup.rotation.x = vy * 0.045;
      shipGroup.rotation.y += dt * (turboTimer > 0 ? 14 : 4);

      engineGlow.scale.setScalar(turboTimer > 0 ? 1.65 : 1.0 + Math.sin(now * 0.03) * 0.15);

      // Tunnel halqalari
      const totalLength = ringCount * ringSpacing;
      for (const ring of tunnelRings) {
        ring.position.z += currentSpeed * dt;
        ring.rotation.z += dt * 0.35;
        if (ring.position.z > 10) {
          ring.position.z -= totalLength;
        }
      }

      // To'siq va sferalar yaratish
      spawnTimer -= dt * speedMultiplier;
      if (spawnTimer <= 0) {
        spawnWave();
        spawnTimer = Math.max(0.42, 1.05 - (baseSpeed - 24) * 0.015);
      }

      // To'siqlarni yangilash va to'qnashuvni tekshirish
      for (let i = obstacles.length - 1; i >= 0; i--) {
        const obs = obstacles[i];
        obs.mesh.position.z += currentSpeed * dt;
        if (obs.type === "laser") {
          obs.mesh.rotation.z += obs.rotSpeed * dt;
        } else {
          obs.mesh.rotation.x += obs.rotSpeed * dt;
          obs.mesh.rotation.y += obs.rotSpeed * 0.7 * dt;
        }

        const dx = obs.mesh.position.x - shipGroup.position.x;
        const dy = obs.mesh.position.y - shipGroup.position.y;
        const dz = obs.mesh.position.z - shipGroup.position.z;
        const hitDist = obs.radius + 0.65;

        if (Math.abs(dz) < 1.1 && Math.hypot(dx, dy) < hitDist) {
          spawnBurst(obs.mesh.position, 0xff3b7f, 16);
          scene.remove(obs.mesh);
          obstacles.splice(i, 1);

          if (turboTimer > 0) {
            score += 50;
            sound.pickup();
          } else {
            shield -= 26;
            updateShieldUI();
            sound.hit();
            if (shield <= 0) {
              endGame();
              break;
            }
          }
          continue;
        }

        if (obs.mesh.position.z > 10) {
          scene.remove(obs.mesh);
          obstacles.splice(i, 1);
        }
      }

      // Sferalarni yangilash
      for (let i = collectibles.length - 1; i >= 0; i--) {
        const col = collectibles[i];
        col.mesh.position.z += currentSpeed * dt;
        col.mesh.rotation.y += dt * 3.2;

        const dx = col.mesh.position.x - shipGroup.position.x;
        const dy = col.mesh.position.y - shipGroup.position.y;
        const dz = col.mesh.position.z - shipGroup.position.z;

        if (Math.abs(dz) < 1.2 && Math.hypot(dx, dy) < col.radius + 0.75) {
          if (col.kind === "heal") {
            shield = Math.min(100, shield + 30);
            updateShieldUI();
            score += 75;
            spawnBurst(col.mesh.position, 0x06d6a0, 14);
            sound.heal();
          } else {
            score += 150;
            turboTimer = 2.6;
            turboBanner.classList.remove("hidden");
            spawnBurst(col.mesh.position, 0xffd166, 16);
            sound.pickup();
          }
          scene.remove(col.mesh);
          collectibles.splice(i, 1);
          continue;
        }

        if (col.mesh.position.z > 10) {
          scene.remove(col.mesh);
          collectibles.splice(i, 1);
        }
      }

      // Zarralar
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(Math.max(0.01, p.life * 1.8));
        if (p.life <= 0) {
          scene.remove(p.mesh);
          particles.splice(i, 1);
        }
      }

      // Kamera harakati
      camera.position.x += (shipGroup.position.x * 0.45 - camera.position.x) * dt * 6;
      camera.position.y += (shipGroup.position.y * 0.45 + 1.1 - camera.position.y) * dt * 6;
      magentaLight.position.set(
        Math.sin(now * 0.002) * 3,
        Math.cos(now * 0.002) * 3,
        -12
      );
    } else {
      // Menyu yoki Game Over paytida fon animatsiyasi
      for (const ring of tunnelRings) {
        ring.position.z += 12 * dt;
        ring.rotation.z += dt * 0.25;
        if (ring.position.z > 10) {
          ring.position.z -= ringCount * ringSpacing;
        }
      }
      shipGroup.position.x = Math.sin(now * 0.002) * 0.9;
      shipGroup.position.y = Math.cos(now * 0.0025) * 0.55;
      shipGroup.rotation.z = -Math.cos(now * 0.002) * 0.2;
    }

    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
})();
