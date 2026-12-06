/**
 * FeedingFrenzyGame
 * Built-in pixel-art arcade minigame running on the shared koi pond canvas.
 * States: 'title' -> 'playing' -> 'gameover'
 */

import { SPECIES, Fish } from '../engine/fish.js';
import {
  drawPixelText,
  measurePixelText,
  drawPixelHeart,
  drawPixelCrosshair,
} from '../engine/pixel-font.js';

const KOI_SPECIES = [
  'kohaku',
  'sanke',
  'blackGold',
  'yamabuki',
  'benigoi',
  'asagi',
  'shiro',
];

const LEVEL_TABLE = [
  { size: 0.78, xpNeeded: 100 }, // LV 1
  { size: 1.00, xpNeeded: 165 }, // LV 2
  { size: 1.24, xpNeeded: 245 }, // LV 3
  { size: 1.48, xpNeeded: 340 }, // LV 4
  { size: 1.72, xpNeeded: 455 }, // LV 5
  { size: 1.96, xpNeeded: 590 }, // LV 6
];

const MAX_LIVES = 5;
const STARTING_LIVES = 3;
const EDIBLE_SIZE_RATIO = 0.95;

function getLevelSpec(level) {
  if (level <= LEVEL_TABLE.length) {
    return LEVEL_TABLE[level - 1];
  }
  const extra = level - LEVEL_TABLE.length;
  return {
    size: Math.min(2.3, 1.96 + extra * 0.12),
    xpNeeded: 590 + extra * 150,
  };
}

function fitScale(text, maxWidth, preferredScale) {
  for (let s = Math.max(1, Math.round(preferredScale)); s >= 1; s--) {
    if (measurePixelText(text, s).width <= maxWidth) {
      return s;
    }
  }
  return 1;
}

function formatScore(num) {
  return String(Math.max(0, Math.floor(num))).padStart(6, '0');
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class FeedingFrenzyGame {
  constructor({ width, height, audio, bestScore = 0, onHighScore = null, onQuit = null }) {
    this.width = width;
    this.height = height;
    this.audio = audio;
    this.bestScore = Math.max(0, Math.floor(bestScore || 0));
    this.onHighScore = onHighScore;
    this.onQuit = onQuit;

    this.state = 'title'; // 'title' | 'playing' | 'gameover'
    this.time = 0;

    this.mouseX = width * 0.5;
    this.mouseY = height * 0.5;
    this.hasMouseMoved = false;

    this.player = null;
    this.targetPlayerSize = LEVEL_TABLE[0].size;
    this.fish = [];
    this.particles = [];
    this.popups = [];

    this._nextFishId = 1;
    this._spawnTimer = 0;

    // Gameplay counters
    this.score = 0;
    this.isNewBest = false;
    this.level = 1;
    this.lives = STARTING_LIVES;
    this.maxLivesSeen = STARTING_LIVES;
    this.xp = 0;
    this.xpNeeded = LEVEL_TABLE[0].xpNeeded;
    this.displayXpRatio = 0;

    this.combo = 0;
    this.comboTimer = 0;

    // Timers & feedback
    this.goTimer = 0;
    this.youTagTimer = 0;
    this.invulnTimer = 0;
    this.levelBannerTimer = 0;
    this.levelBannerText = '';
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.redFlash = 0;
    this.haloPulse = 0;
    this.gameoverLockTimer = 0;

    this.enterTitle();
  }

  _availableKoiSpecies() {
    if (SPECIES && typeof SPECIES === 'object') {
      const keys = Object.keys(SPECIES).filter((k) => k !== 'pufferfish');
      if (keys.length > 0) return keys;
    }
    return KOI_SPECIES;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    if (!this.hasMouseMoved) {
      this.mouseX = width * 0.5;
      this.mouseY = height * 0.5;
    } else {
      this.mouseX = Math.max(0, Math.min(width, this.mouseX));
      this.mouseY = Math.max(0, Math.min(height, this.mouseY));
    }
    if (this.player) {
      this.player.x = Math.max(10, Math.min(width - 10, this.player.x));
      this.player.y = Math.max(14, Math.min(height - 10, this.player.y));
    }
  }

  setBestScore(score) {
    const val = Math.max(0, Math.floor(score || 0));
    if (val > this.bestScore) {
      this.bestScore = val;
    }
  }

  setPointer(x, y) {
    this.mouseX = Math.max(0, Math.min(this.width, x));
    this.mouseY = Math.max(0, Math.min(this.height, y));
    this.hasMouseMoved = true;
  }

  enterTitle() {
    this.state = 'title';
    this.player = null;
    this.particles = [];
    this.popups = [];
    this.shakeTimer = 0;
    this.redFlash = 0;
    this.goTimer = 0;
    this.levelBannerTimer = 0;
    this._populateBackgroundFish(24);
  }

  start() {
    if (this.audio) {
      this.audio.unlock();
      this.audio.playStart();
      this.audio.startMusic();
    }

    this.state = 'playing';
    this.score = 0;
    this.isNewBest = false;
    this.level = 1;
    this.lives = STARTING_LIVES;
    this.maxLivesSeen = STARTING_LIVES;
    this.xp = 0;
    const spec = getLevelSpec(1);
    this.xpNeeded = spec.xpNeeded;
    this.targetPlayerSize = spec.size;
    this.displayXpRatio = 0;

    this.combo = 0;
    this.comboTimer = 0;

    this.goTimer = 1.15;
    this.youTagTimer = 3.6;
    this.invulnTimer = 1.1; // Brief safe start grace
    this.levelBannerTimer = 0;
    this.levelBannerText = '';
    this.shakeTimer = 0;
    this.redFlash = 0;
    this.haloPulse = 0.5;
    this.gameoverLockTimer = 0;

    this.particles = [];
    this.popups = [];

    const startX = this.width * 0.5;
    const startY = this.height * 0.54;
    this.player = new Fish({
      id: 0,
      species: 'kohaku',
      x: startX,
      y: startY,
      angle: -Math.PI * 0.5,
      size: spec.size,
      isPlayer: true,
    });

    if (!this.hasMouseMoved) {
      this.mouseX = startX;
      this.mouseY = startY - 22;
    }

    this._populateGameplayFish(24, startX, startY);
    this._spawnTimer = 0.4;
  }

  handleClick(x, y) {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      this.setPointer(x, y);
    }
    if (this.audio) {
      this.audio.unlock();
    }
    if (this.state === 'title') {
      this.start();
      return true;
    }
    if (this.state === 'gameover' && this.gameoverLockTimer <= 0) {
      this.start();
      return true;
    }
    return false;
  }

  handleKeyDown(code) {
    if (code === 'Escape') {
      if (this.audio) this.audio.stopMusic();
      if (typeof this.onQuit === 'function') this.onQuit();
      return true;
    }
    if (code === 'Space' || code === 'Enter') {
      if (this.state === 'title' || (this.state === 'gameover' && this.gameoverLockTimer <= 0)) {
        this.start();
        return true;
      }
    }
    return false;
  }

  /**
   * Deterministic hook for automated verification / screenshots.
   */
  triggerLevelUp(water = null) {
    if (this.state !== 'playing' || !this.player) {
      this.start();
    }
    this.score += 120;
    this._recordScoreIfBest();
    this.xp = this.xpNeeded;
    this._checkLevelUp(water);
  }

  triggerGameOver() {
    if (this.state !== 'playing') {
      this.start();
    }
    this.lives = 0;
    this._enterGameOver();
  }

  getState() {
    return {
      state: this.state,
      score: this.score,
      bestScore: this.bestScore,
      level: this.level,
      lives: this.lives,
      xp: this.xp,
      xpNeeded: this.xpNeeded,
      fishCount: this.fish.length,
      playerSize: this.player ? Number(this.player.size.toFixed(2)) : 0,
      isNewBest: this.isNewBest,
    };
  }

  getShakeOffset() {
    if (this.shakeTimer <= 0) return { x: 0, y: 0 };
    const mag = this.shakeIntensity * (this.shakeTimer / 0.28);
    return {
      x: Math.round((Math.random() * 2 - 1) * mag),
      y: Math.round((Math.random() * 2 - 1) * mag),
    };
  }

  // ==================== Spawning ====================

  _populateBackgroundFish(count) {
    this.fish = [];
    const koiList = this._availableKoiSpecies();
    for (let i = 0; i < count; i++) {
      const isPuffer = i === count - 1 || (count >= 18 && i === count - 2);
      const species = isPuffer ? 'pufferfish' : pickRandom(koiList);
      const size = isPuffer ? randRange(0.65, 0.85) : randRange(0.38, 0.96);
      const f = new Fish({
        id: this._nextFishId++,
        species,
        x: randRange(16, Math.max(24, this.width - 16)),
        y: randRange(16, Math.max(24, this.height - 16)),
        angle: randRange(0, Math.PI * 2),
        size,
        isPlayer: false,
      });
      this.fish.push(f);
    }
  }

  _populateGameplayFish(count, safeX, safeY) {
    this.fish = [];
    const pSize = this.targetPlayerSize;

    for (let i = 0; i < count; i++) {
      // Guarantee balanced mix: ~58% edible, ~22% medium, ~12% big predator, ~8% puffer
      let tier;
      if (i < Math.round(count * 0.58)) tier = 'small';
      else if (i < Math.round(count * 0.80)) tier = 'medium';
      else if (i < Math.round(count * 0.92)) tier = 'large';
      else tier = 'puffer';

      // Pick spawn point safely outside player clearance zone
      let x = 0;
      let y = 0;
      const minDist = tier === 'small' ? 32 : 58;
      for (let attempt = 0; attempt < 24; attempt++) {
        x = randRange(14, Math.max(20, this.width - 14));
        y = randRange(24, Math.max(30, this.height - 14));
        if (Math.hypot(x - safeX, y - safeY) >= minDist) break;
      }

      const f = this._createTierFish(tier, pSize, x, y, randRange(0, Math.PI * 2));
      this.fish.push(f);
    }
  }

  _createTierFish(tier, playerSize, x, y, angle) {
    const koiList = this._availableKoiSpecies();
    let species;
    let size;
    let cruiseSpeed;

    if (tier === 'puffer') {
      species = 'pufferfish';
      size = randRange(0.84, 1.04);
      cruiseSpeed = randRange(14, 22);
    } else if (tier === 'small') {
      species = pickRandom(koiList);
      size = randRange(Math.max(0.38, playerSize * 0.42), playerSize * 0.84);
      cruiseSpeed = randRange(22, 36);
    } else if (tier === 'medium') {
      species = pickRandom(koiList);
      size = randRange(playerSize * 1.08, playerSize * 1.42);
      cruiseSpeed = randRange(20, 32);
    } else {
      species = pickRandom(['benigoi', 'yamabuki', 'blackGold', 'kohaku', 'sanke']);
      size = randRange(playerSize * 1.46, Math.min(2.45, playerSize * 1.92));
      cruiseSpeed = randRange(18, 28);
    }

    const f = new Fish({
      id: this._nextFishId++,
      species,
      x,
      y,
      angle,
      size,
      isPlayer: false,
    });
    f._cruiseSpeed = cruiseSpeed;
    f._tier = tier;
    f._wanderPhase = randRange(0, Math.PI * 2);
    f._age = 0;
    return f;
  }

  _spawnEdgeFish() {
    const pSize = this.player ? this.player.size : this.targetPlayerSize;

    // Inspect current mix so the pond always stays fair & abundant
    let edibleCount = 0;
    let pufferCount = 0;
    let threatCount = 0;
    for (const f of this.fish) {
      if (f.isPuffer || f.species === 'pufferfish') {
        pufferCount++;
      } else if (f.size <= pSize * EDIBLE_SIZE_RATIO) {
        edibleCount++;
      } else {
        threatCount++;
      }
    }

    let tier;
    if (edibleCount < 12) {
      tier = 'small';
    } else if (pufferCount < 2 && Math.random() < 0.14) {
      tier = 'puffer';
    } else if (threatCount < 6) {
      tier = Math.random() < 0.65 ? 'medium' : 'large';
    } else {
      const r = Math.random();
      if (r < 0.56) tier = 'small';
      else if (r < 0.80) tier = 'medium';
      else if (r < 0.93) tier = 'large';
      else tier = pufferCount < 3 ? 'puffer' : 'medium';
    }

    const margin = 18;
    const edge = Math.floor(Math.random() * 4);
    let x;
    let y;
    let targetX = randRange(this.width * 0.2, this.width * 0.8);
    let targetY = randRange(this.height * 0.2, this.height * 0.8);

    if (edge === 0) {
      // Left
      x = -margin;
      y = randRange(22, this.height - 16);
    } else if (edge === 1) {
      // Right
      x = this.width + margin;
      y = randRange(22, this.height - 16);
    } else if (edge === 2) {
      // Top
      x = randRange(16, this.width - 16);
      y = -margin;
    } else {
      // Bottom
      x = randRange(16, this.width - 16);
      y = this.height + margin;
    }

    const angle = Math.atan2(targetY - y, targetX - x) + randRange(-0.25, 0.25);
    const f = this._createTierFish(tier, pSize, x, y, angle);
    this.fish.push(f);
  }

  // ==================== Update Loop ====================

  update(dt, water = null) {
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this.time += step;

    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - step);
    if (this.redFlash > 0) this.redFlash = Math.max(0, this.redFlash - step * 1.9);
    if (this.haloPulse > 0) this.haloPulse = Math.max(0, this.haloPulse - step * 2.8);
    if (this.gameoverLockTimer > 0) this.gameoverLockTimer = Math.max(0, this.gameoverLockTimer - step);

    this._updateParticles(step);
    this._updatePopups(step);

    if (this.state === 'title' || this.state === 'gameover') {
      for (const f of this.fish) {
        f.updateAmbient(step, this.width, this.height, this.fish, this.time);
      }
      return;
    }

    // Playing state timers
    if (this.goTimer > 0) this.goTimer = Math.max(0, this.goTimer - step);
    if (this.youTagTimer > 0) this.youTagTimer = Math.max(0, this.youTagTimer - step);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - step);
    if (this.levelBannerTimer > 0) this.levelBannerTimer = Math.max(0, this.levelBannerTimer - step);

    if (this.comboTimer > 0) {
      this.comboTimer -= step;
      if (this.comboTimer <= 0) {
        this.combo = 0;
      }
    }

    // Smooth XP bar visual interpolation
    const targetXpRatio = Math.min(1, this.xp / Math.max(1, this.xpNeeded));
    this.displayXpRatio += (targetXpRatio - this.displayXpRatio) * Math.min(1, step * 10);

    // Update player fish
    const p = this.player;
    if (p) {
      // Smooth size growth on level up
      if (Math.abs(this.targetPlayerSize - p.size) > 0.002) {
        p.size += (this.targetPlayerSize - p.size) * Math.min(1, step * 6.5);
      } else {
        p.size = this.targetPlayerSize;
      }

      const dx = this.mouseX - p.x;
      const dy = this.mouseY - p.y;
      const dist = Math.hypot(dx, dy);

      // Responsive, silky steering toward mouse crosshair
      const maxSpeed = 76 + Math.min(28, (this.level - 1) * 5);
      const desiredSpeed = dist < 4 ? dist * 6 : Math.min(maxSpeed, 22 + dist * 1.45);
      const turnRate = 9.5;
      p.steerToward(this.mouseX, this.mouseY, step, desiredSpeed, turnRate, dist > 18 ? 0.35 : 0.05);

      // Keep player cleanly inside pond
      const padX = Math.max(8, p.getHitRadius());
      const padY = Math.max(10, p.getHitRadius());
      p.x = Math.max(padX, Math.min(this.width - padX, p.x));
      p.y = Math.max(padY, Math.min(this.height - padY, p.y));
    }

    // Update NPC fish & handle collisions
    const pSize = p ? p.size : this.targetPlayerSize;
    const pHitR = p ? p.getHitRadius() : 6;

    for (let i = this.fish.length - 1; i >= 0; i--) {
      const f = this.fish[i];
      f._age = (f._age || 0) + step;

      this._updateNpcFish(f, p, pSize, step);

      // Despawn fish that swim far off-screen after entering
      const offMargin = 34;
      if (
        f._age > 2.2 &&
        (f.x < -offMargin || f.x > this.width + offMargin || f.y < -offMargin || f.y > this.height + offMargin)
      ) {
        this.fish.splice(i, 1);
        continue;
      }

      if (!p || this.state !== 'playing') continue;

      const dist = Math.hypot(f.x - p.x, f.y - p.y);
      const fHitR = f.getHitRadius();
      const isPuffer = Boolean(f.isPuffer || f.species === 'pufferfish');
      const isEdible = !isPuffer && f.size <= pSize * EDIBLE_SIZE_RATIO;

      if (isEdible) {
        // Slightly generous bite radius for snappy arcade feel
        if (dist < pHitR + fHitR * 0.92 + 1.5) {
          this._eatFish(f, i, water);
        }
      } else {
        // Slightly forgiving dodge hitbox for fair gameplay
        if (this.invulnTimer <= 0 && dist < pHitR * 0.8 + fHitR * 0.78) {
          this._hurtPlayer(f, water);
        }
      }
    }

    // Dynamic spawner keeps 24-28 active fish on screen
    const targetPopulation = Math.min(30, Math.max(22, Math.round((this.width * this.height) / 3100)));
    this._spawnTimer -= step;
    if (this.fish.length < targetPopulation && this._spawnTimer <= 0) {
      this._spawnEdgeFish();
      this._spawnTimer = this.fish.length < targetPopulation - 5 ? 0.14 : 0.36;
    }
  }

  _updateNpcFish(f, player, playerSize, dt) {
    const isPuffer = Boolean(f.isPuffer || f.species === 'pufferfish');
    const isEdible = !isPuffer && f.size <= playerSize * EDIBLE_SIZE_RATIO;
    const baseSpeed = f._cruiseSpeed || 26;

    let targetAngle = f.angle + Math.sin(this.time * 1.4 + (f._wanderPhase || 0)) * 0.55 * dt;
    let speed = baseSpeed;

    if (player) {
      const dx = player.x - f.x;
      const dy = player.y - f.y;
      const dist = Math.hypot(dx, dy);

      if (isEdible && dist < 34 && dist > 1) {
        // Small prey darts gently away when player approaches closely
        const fleeAngle = Math.atan2(-dy, -dx);
        const diff = Math.atan2(Math.sin(fleeAngle - f.angle), Math.cos(fleeAngle - f.angle));
        targetAngle = f.angle + Math.max(-2.6 * dt, Math.min(2.6 * dt, diff));
        speed = baseSpeed * 1.24;
      } else if (!isPuffer && !isEdible && dist < 56 && dist > 10 && this.invulnTimer <= 0) {
        // Larger predator subtly curves toward player if player is in front of it
        const toPlayer = Math.atan2(dy, dx);
        const angleDiff = Math.atan2(Math.sin(toPlayer - f.angle), Math.cos(toPlayer - f.angle));
        if (Math.abs(angleDiff) < 0.95) {
          targetAngle = f.angle + Math.max(-1.35 * dt, Math.min(1.35 * dt, angleDiff));
          speed = baseSpeed * 1.15;
        }
      }
    }

    // Steer smoothly along target direction
    const tx = f.x + Math.cos(targetAngle) * 40;
    const ty = f.y + Math.sin(targetAngle) * 40;
    f.steerToward(tx, ty, dt, speed, isPuffer ? 2.0 : 3.2, 0);
  }

  _eatFish(eaten, index, water) {
    this.fish.splice(index, 1);

    this.combo = Math.min(15, this.combo + 1);
    this.comboTimer = 2.2;

    // Authentic arcade point values (+30, +44, +54, +74, +86, +102...)
    const basePts = Math.round(24 + eaten.size * 38);
    const comboBonus = (this.combo - 1) * 12;
    const points = basePts + comboBonus;
    this.score += points;
    this._recordScoreIfBest();

    // XP toward next growth level
    const xpGain = Math.round(14 + eaten.size * 22);
    this.xp += xpGain;

    this.haloPulse = 1.0;

    if (this.audio) {
      this.audio.playChomp(this.combo - 1);
    }

    if (water) {
      water.addRipple(eaten.x, eaten.y, {
        maxRadius: Math.round(12 + eaten.size * 10),
        color: 'rgba(255, 255, 255, 0.78)',
        dotted: false,
        speed: 38,
      });
    }

    // Crisp white/cyan pixel splash & golden sparkles
    const splashCount = 9 + Math.min(6, this.combo);
    for (let k = 0; k < splashCount; k++) {
      const a = (k / splashCount) * Math.PI * 2 + randRange(-0.25, 0.25);
      const spd = randRange(18, 52);
      const colors = ['#FFFFFF', '#D6FFFF', '#8CF6FF', '#FFE858'];
      this.particles.push({
        x: eaten.x + randRange(-2, 2),
        y: eaten.y + randRange(-2, 2),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: randRange(0.28, 0.56),
        maxLife: 0.56,
        size: Math.random() < 0.35 ? 2 : 1,
        color: pickRandom(colors),
      });
    }

    // Floating score popup (+30, +54, +74...)
    this.popups.push({
      text: `+${points}`,
      x: eaten.x,
      y: eaten.y - 4,
      vy: -22,
      life: 0.88,
      maxLife: 0.88,
      color: this.combo >= 3 ? '#FFE040' : '#FFF7B8',
    });

    this._checkLevelUp(water);
  }

  _checkLevelUp(water) {
    while (this.xp >= this.xpNeeded) {
      this.xp -= this.xpNeeded;
      this.level += 1;
      const spec = getLevelSpec(this.level);
      this.targetPlayerSize = spec.size;
      this.xpNeeded = spec.xpNeeded;
      this.displayXpRatio = 0;

      // Grant +1 heart up to MAX_LIVES
      if (this.lives < MAX_LIVES) {
        this.lives += 1;
        if (this.lives > this.maxLivesSeen) {
          this.maxLivesSeen = this.lives;
        }
      }

      this.levelBannerText = `LEVEL ${this.level}  +1 LIFE`;
      this.levelBannerTimer = 1.9;
      this.invulnTimer = Math.max(this.invulnTimer, 1.0);
      this.haloPulse = 1.4;

      if (this.audio) {
        this.audio.playLevelUp();
      }

      if (this.player) {
        if (water) {
          water.addRipple(this.player.x, this.player.y, {
            maxRadius: 42,
            color: 'rgba(255, 232, 88, 0.85)',
            dotted: true,
            speed: 54,
          });
          water.addRipple(this.player.x, this.player.y, {
            maxRadius: 28,
            color: 'rgba(255, 255, 255, 0.9)',
            dotted: false,
            speed: 44,
          });
        }
        // Golden celebration sparkles
        for (let k = 0; k < 18; k++) {
          const a = (k / 18) * Math.PI * 2;
          const spd = randRange(26, 66);
          this.particles.push({
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            life: randRange(0.45, 0.85),
            maxLife: 0.85,
            size: k % 3 === 0 ? 2 : 1,
            color: k % 2 === 0 ? '#FFE040' : '#FFFFFF',
          });
        }
      }
    }
  }

  _hurtPlayer(threat, water) {
    this.lives = Math.max(0, this.lives - 1);
    this.combo = 0;
    this.comboTimer = 0;
    this.shakeTimer = 0.28;
    this.shakeIntensity = 3.2;
    this.redFlash = 0.42;

    if (this.player) {
      // Gentle knockback away from predator/pufferfish
      const dx = this.player.x - threat.x;
      const dy = this.player.y - threat.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      this.player.x = Math.max(10, Math.min(this.width - 10, this.player.x + (dx / dist) * 10));
      this.player.y = Math.max(14, Math.min(this.height - 10, this.player.y + (dy / dist) * 10));

      if (water) {
        water.addRipple(this.player.x, this.player.y, {
          maxRadius: 24,
          color: 'rgba(255, 96, 108, 0.85)',
          dotted: false,
          speed: 46,
        });
      }

      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + randRange(-0.2, 0.2);
        const spd = randRange(20, 52);
        this.particles.push({
          x: this.player.x,
          y: this.player.y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: randRange(0.3, 0.55),
          maxLife: 0.55,
          size: 2,
          color: k % 2 === 0 ? '#FF4D5E' : '#FFFFFF',
        });
      }
    }

    if (this.lives <= 0) {
      if (this.audio) this.audio.playHurt();
      this._enterGameOver();
    } else {
      this.invulnTimer = 1.8;
      if (this.audio) this.audio.playHurt();
    }
  }

  _enterGameOver() {
    this.state = 'gameover';
    this.gameoverLockTimer = 0.45;
    this._recordScoreIfBest();
    if (this.audio) {
      this.audio.stopMusic();
      this.audio.playGameOver();
    }
  }

  _recordScoreIfBest() {
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.isNewBest = true;
      if (typeof this.onHighScore === 'function') {
        this.onHighScore(this.bestScore);
      }
    }
  }

  _updateParticles(dt) {
    const drag = Math.exp(-dt * 4.5);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= drag;
      pt.vy *= drag;
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  _updatePopups(dt) {
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y += pop.vy * dt;
      pop.vy *= Math.exp(-dt * 2.2);
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
      }
    }
  }

  // ==================== Rendering ====================

  draw(ctx) {
    // 1. Sort fish small-to-large so larger predators always render cleanly over smaller prey
    this.fish.sort((a, b) => a.size - b.size);

    // Draw all fish shadows first
    for (const f of this.fish) {
      f.drawShadow(ctx);
    }
    if (this.player && this.state === 'playing') {
      this.player.drawShadow(ctx);
    }

    // Draw NPC fish sorted small-to-large
    for (const f of this.fish) {
      f.draw(ctx);
    }

    // Draw player koi with circular aura halo, invulnerability blink, and initial 'YOU' tag
    if (this.player && this.state === 'playing') {
      if (this.haloPulse > 0.08) {
        this._drawPlayerPulseRing(ctx, this.player);
      }
      const blinkAlpha =
        this.invulnTimer > 0
          ? Math.sin(this.time * 32) > 0
            ? 0.36
            : 1.0
          : 1.0;

      this.player.draw(ctx, {
        highlightHalo: true,
        label: this.youTagTimer > 0 ? 'YOU' : null,
        blinkAlpha,
      });
    }

    // 2. Pixel splash particles & sparkles
    this._drawParticles(ctx);

    // 3. Floating score popups (+30, +54, +74...)
    this._drawPopups(ctx);

    // 4. Red damage flash overlay
    if (this.redFlash > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 50, 68, ${(this.redFlash * 0.45).toFixed(3)})`;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }

    // 5. State-specific overlays & HUD
    if (this.state === 'title') {
      this._drawTitleScreen(ctx);
    } else if (this.state === 'playing') {
      this._drawHud(ctx);
      this._drawCenterBanners(ctx);
      drawPixelCrosshair(ctx, this.mouseX, this.mouseY, 1, '#FFFFFF');
    } else if (this.state === 'gameover') {
      this._drawHud(ctx);
      this._drawGameOverScreen(ctx);
    }
  }

  _drawPlayerPulseRing(ctx, player) {
    const baseR = Math.round(11.5 * player.size + 4 + (1.4 - this.haloPulse) * 4);
    const cx = Math.round(player.x);
    const cy = Math.round(player.y);
    const alpha = Math.min(0.65, this.haloPulse * 0.45);

    ctx.save();
    ctx.fillStyle = `rgba(255, 248, 192, ${alpha.toFixed(3)})`;
    // Crisp pixel-art expanding pulse ring on eat / level up
    let x = Math.max(4, baseR);
    let y = 0;
    let err = 1 - x;
    while (x >= y) {
      ctx.fillRect(cx + x, cy + y, 1, 1);
      ctx.fillRect(cx + y, cy + x, 1, 1);
      ctx.fillRect(cx - y, cy + x, 1, 1);
      ctx.fillRect(cx - x, cy + y, 1, 1);
      ctx.fillRect(cx - x, cy - y, 1, 1);
      ctx.fillRect(cx - y, cy - x, 1, 1);
      ctx.fillRect(cx + y, cy - x, 1, 1);
      ctx.fillRect(cx + x, cy - y, 1, 1);
      y++;
      if (err < 0) {
        err += 2 * y + 1;
      } else {
        x--;
        err += 2 * (y - x + 1);
      }
    }
    ctx.restore();
  }

  _drawParticles(ctx) {
    for (const pt of this.particles) {
      const alpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
      ctx.restore();
    }
  }

  _drawPopups(ctx) {
    for (const pop of this.popups) {
      const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.45);
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      drawPixelText(ctx, pop.text, pop.x, pop.y, {
        scale: 1,
        color: pop.color,
        shadowColor: '#0A2A35',
        align: 'center',
      });
      ctx.restore();
    }
  }

  _drawTitleScreen(ctx) {
    const cx = Math.round(this.width * 0.5);
    const cy = Math.round(this.height * 0.44);
    const maxW = this.width - 18;

    const titleText = 'FEEDING FRENZY';
    const sub1 = 'MOVE YOUR MOUSE TO SWIM';
    const sub2 = 'EAT SMALLER FISH. DODGE BIGGER ONES.';
    const ctaText = 'CLICK TO START';
    const footerText = 'ESC TO QUIT  ·  M MUSIC ON/OFF';

    const titleScale = fitScale(titleText, maxW, 3);
    const subScale = fitScale(sub2, maxW, 2);
    const ctaScale = fitScale(ctaText, maxW, 2);
    const footerScale = fitScale(footerText, maxW, 1);

    const titleH = measurePixelText(titleText, titleScale).height;
    const subH = measurePixelText(sub1, subScale).height;
    const ctaH = measurePixelText(ctaText, ctaScale).height;

    const titleY = cy - titleH - 6;
    const sub1Y = titleY + titleH + 8;
    const sub2Y = sub1Y + subH + 5;
    const ctaY = sub2Y + subH + 14;
    const footerY = ctaY + ctaH + 12;

    drawPixelText(ctx, titleText, cx, titleY, {
      scale: titleScale,
      color: '#FFFFFF',
      shadowColor: '#0A2A35',
      align: 'center',
    });

    drawPixelText(ctx, sub1, cx, sub1Y, {
      scale: subScale,
      color: '#FFE040',
      shadowColor: '#0A2A35',
      align: 'center',
    });

    drawPixelText(ctx, sub2, cx, sub2Y, {
      scale: subScale,
      color: '#FFFFFF',
      shadowColor: '#0A2A35',
      align: 'center',
    });

    // Gentle gold pulse on CLICK TO START
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.2);
    const ctaBob = Math.round(Math.sin(this.time * 4.2) * 1);
    const ctaColor = pulse > 0.55 ? '#FFF394' : '#FFE040';
    ctx.save();
    ctx.globalAlpha = 0.82 + 0.18 * pulse;
    drawPixelText(ctx, ctaText, cx, ctaY + ctaBob, {
      scale: ctaScale,
      color: ctaColor,
      shadowColor: '#0A2A35',
      align: 'center',
    });
    ctx.restore();

    drawPixelText(ctx, footerText, cx, footerY, {
      scale: footerScale,
      color: '#E8FAFF',
      shadowColor: '#0A2A35',
      align: 'center',
    });

    if (this.bestScore > 0) {
      drawPixelText(ctx, `BEST ${formatScore(this.bestScore)}`, cx, 8, {
        scale: 1,
        color: '#FFE040',
        shadowColor: '#0A2A35',
        align: 'center',
      });
    }
  }

  _drawHud(ctx) {
    const padX = 7;
    const topY = 6;
    const scoreScale = this.width >= 320 ? 2 : 1;
    const bestScale = this.width >= 440 ? 2 : 1;

    // Top-Left: SCORE 000000
    const scoreStr = `SCORE ${formatScore(this.score)}`;
    drawPixelText(ctx, scoreStr, padX, topY, {
      scale: scoreScale,
      color: '#FFFFFF',
      shadowColor: '#0A2A35',
      align: 'left',
    });

    // Second row under SCORE: pixel hearts + LV N + framed gold XP bar
    const row2Y = topY + measurePixelText(scoreStr, scoreScale).height + 4;
    let cursorX = padX;

    const heartSlots = Math.max(STARTING_LIVES, this.maxLivesSeen, this.lives);
    for (let i = 0; i < heartSlots; i++) {
      drawPixelHeart(ctx, cursorX, row2Y, 1, i < this.lives);
      cursorX += 10;
    }

    cursorX += 3;
    const lvStr = `LV ${this.level}`;
    drawPixelText(ctx, lvStr, cursorX, row2Y + 1, {
      scale: 1,
      color: '#FFFFFF',
      shadowColor: '#0A2A35',
      align: 'left',
    });
    cursorX += measurePixelText(lvStr, 1).width + 5;

    // Framed gold/yellow horizontal growth bar
    const barW = Math.min(58, Math.max(34, Math.round(this.width * 0.14)));
    const barH = 6;
    const barY = row2Y + 1;

    // Drop shadow & dark frame
    ctx.fillStyle = '#0A2A35';
    ctx.fillRect(cursorX + 1, barY + 1, barW, barH);
    ctx.fillStyle = '#0D3342';
    ctx.fillRect(cursorX, barY, barW, barH);

    // Inner track
    const innerW = barW - 2;
    const innerH = barH - 2;
    ctx.fillStyle = 'rgba(10, 42, 53, 0.85)';
    ctx.fillRect(cursorX + 1, barY + 1, innerW, innerH);

    // Filled gold progress bar
    const fillW = Math.round(innerW * Math.max(0, Math.min(1, this.displayXpRatio)));
    if (fillW > 0) {
      ctx.fillStyle = '#F5C428';
      ctx.fillRect(cursorX + 1, barY + 1, fillW, innerH);
      ctx.fillStyle = '#FFF08A';
      ctx.fillRect(cursorX + 1, barY + 1, fillW, 1);
    }

    // Crisp light border highlight along top-left edge
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(cursorX, barY, barW, 1);

    // Top-Right: BEST 000000 + ESC QUIT  M MUSIC
    const rightX = this.width - padX;
    const bestStr = `BEST ${formatScore(this.bestScore)}`;
    drawPixelText(ctx, bestStr, rightX, topY, {
      scale: bestScale,
      color: '#FFFFFF',
      shadowColor: '#0A2A35',
      align: 'right',
    });

    const hintY = topY + measurePixelText(bestStr, bestScale).height + 4;
    const muted = this.audio && this.audio.isMuted();
    drawPixelText(ctx, 'ESC QUIT  M MUSIC', rightX, hintY, {
      scale: 1,
      color: muted ? '#A8D4DE' : '#E8FAFF',
      shadowColor: '#0A2A35',
      align: 'right',
    });
  }

  _drawCenterBanners(ctx) {
    const cx = Math.round(this.width * 0.5);
    const maxW = this.width - 20;

    // Big yellow GO! popup right at start
    if (this.goTimer > 0) {
      const alpha = Math.min(1, this.goTimer / 0.3);
      const scale = fitScale('GO!', maxW, 3);
      ctx.save();
      ctx.globalAlpha = alpha;
      drawPixelText(ctx, 'GO!', cx, Math.round(this.height * 0.34), {
        scale,
        color: '#FFE040',
        shadowColor: '#0A2A35',
        align: 'center',
      });
      ctx.restore();
    }

    // Big yellow LEVEL N  +1 LIFE center banner
    if (this.levelBannerTimer > 0 && this.levelBannerText) {
      const alpha = Math.min(1, this.levelBannerTimer / 0.4);
      const scale = fitScale(this.levelBannerText, maxW, 3);
      const rise = Math.round((1.9 - this.levelBannerTimer) * 3);
      ctx.save();
      ctx.globalAlpha = alpha;
      drawPixelText(ctx, this.levelBannerText, cx, Math.round(this.height * 0.36) - rise, {
        scale,
        color: '#FFE040',
        shadowColor: '#0A2A35',
        align: 'center',
      });
      ctx.restore();
    }
  }

  _drawGameOverScreen(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(6, 26, 36, 0.38)';
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.restore();

    const cx = Math.round(this.width * 0.5);
    const cy = Math.round(this.height * 0.34);
    const maxW = this.width - 20;

    const titleText = 'GAME OVER';
    const scoreText = `SCORE ${formatScore(this.score)}`;
    const retryText = 'CLICK OR SPACE TO PLAY AGAIN';
    const quitText = 'ESC TO QUIT';

    const titleScale = fitScale(titleText, maxW, 3);
    const scoreScale = fitScale(scoreText, maxW, 2);
    const retryScale = fitScale(retryText, maxW, 1);

    let y = cy;
    drawPixelText(ctx, titleText, cx, y, {
      scale: titleScale,
      color: '#FFFFFF',
      shadowColor: '#0A2A35',
      align: 'center',
    });
    y += measurePixelText(titleText, titleScale).height + 10;

    drawPixelText(ctx, scoreText, cx, y, {
      scale: scoreScale,
      color: '#FFFFFF',
      shadowColor: '#0A2A35',
      align: 'center',
    });
    y += measurePixelText(scoreText, scoreScale).height + 8;

    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5.0);
    if (this.isNewBest) {
      const nbScale = fitScale('NEW BEST!', maxW, 2);
      drawPixelText(ctx, 'NEW BEST!', cx, y, {
        scale: nbScale,
        color: pulse > 0.5 ? '#FFF394' : '#FFE040',
        shadowColor: '#0A2A35',
        align: 'center',
      });
      y += measurePixelText('NEW BEST!', nbScale).height + 10;
    } else {
      const bestText = `BEST ${formatScore(this.bestScore)}`;
      drawPixelText(ctx, bestText, cx, y, {
        scale: 1,
        color: '#B8F4FF',
        shadowColor: '#0A2A35',
        align: 'center',
      });
      y += measurePixelText(bestText, 1).height + 10;
    }

    ctx.save();
    ctx.globalAlpha = 0.8 + 0.2 * pulse;
    drawPixelText(ctx, retryText, cx, y, {
      scale: retryScale,
      color: '#FFE040',
      shadowColor: '#0A2A35',
      align: 'center',
    });
    ctx.restore();
    y += measurePixelText(retryText, retryScale).height + 8;

    drawPixelText(ctx, quitText, cx, y, {
      scale: 1,
      color: '#E8FAFF',
      shadowColor: '#0A2A35',
      align: 'center',
    });
  }
}
