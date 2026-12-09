// Round-6 mechanic checks, shared by tools/round6.mjs and tools/smoke.mjs.
// The function below runs INSIDE the page (it is serialised by puppeteer), so it may only use what the page has:
// window.__dbg (game, input, sim) and the game's own objects.

/**
 * Aerial moves, the three ultimates, the boss's aerial dive, the two-handed grab, the travelling blade of force,
 * the phase-2 ring, cooldown-driven attack choice, the phase transition, spatial distortion / slow motion and the
 * audio events that go with them.  Returns [{ name, ok, detail }].
 */
export function round6Scripted() {
  const D = window.__dbg, g = D.game, p = g.player, b = g.boss, inp = D.input;
  const out = [];
  const check = (name, ok, detail) => out.push({ name, ok: !!ok, detail: String(detail) });
  g.audio.log = [];
  const drive = (sec, fn) => { const n = Math.max(1, Math.round(sec * 60)); for (let i = 0; i < n; i++) { if (fn) fn(i); D.sim(1 / 60); } };
  const reset = (gap = 3.0) => {
    p.reset(); b.reset(); b.state = 'pose'; b.active = true;
    p.pos.set(0, 0, 1.2); b.pos.set(0, 0, 1.2 - gap);
    p.pos.y = g.level.heightAt(p.pos.x, p.pos.z); b.pos.y = g.level.heightAt(b.pos.x, b.pos.z);
    p.yaw = Math.PI; b.yaw = 0; p.locked = true;
    g.state = 'fight'; g.paused = false; g.slowT = 0; g.slowCur = 1; g.hitstop = 0; g.time = 0;
    g.dist.length = 0; g.radial = 0; g.cine = null; g.cam.clearShot(0.01); g.hud.setLetterbox(false);
    g.envBlaze(0);
    inp.down.clear(); inp.pressed.clear();
    D.sim(0.1);
  };
  const hit = (o = {}) => { const r = p.takeHit(Object.assign({ dmg: 20, dx: 0, dz: 1 }, o)); g.onBossHit(r, o); return r; };
  const hgt = (q) => q.pos.y - g.level.heightAt(q.pos.x, q.pos.z);

  // ---------------------------------------------------------------- 空中武侠动作
  const until = (fn, max = 3) => { let t = 0; while (!fn() && t < max) { D.sim(1 / 60); t += 1 / 60; } return t; };
  reset(2.2);
  p.startLight(0); drive(0.7); p.startLight(1); drive(0.7); p.startLight(2);
  until(() => p.hero.anim.t >= p.atk.cancel + 0.01);
  p.buf = 'heavy'; p.bufT = 0.3; drive(1 / 60);
  check('腾空: 连段末重击 = 腾空斩 (real vy)', p.state === 'air' && p.airKind === 'rise' && p.airborne && p.vy > 4, `${p.state}/${p.airKind} vy=${p.vy.toFixed(2)}`);
  until(() => p.height > 1.3, 1);
  const hRise = p.height;
  check('腾空: 真实高度与重力', hRise > 1.3 && hRise < 2.2, `height=${hRise.toFixed(2)} m`);
  check('空中: 地面斩击从脚下掠过', hit({ dmg: 20 }) === 'miss' && p.hp === 100, `hp=${p.hp} height=${p.height.toFixed(2)}`);
  until(() => p.state !== 'air' || p.hero.anim.t >= 0.26, 1);
  p.buf = 'light'; p.bufT = 0.3; drive(1 / 60);
  check('空中: J = 空中连斩 (滞空)', p.state === 'air' && p.airKind === 'slash' && p.vy > 0, `${p.airKind} vy=${p.vy.toFixed(2)}`);
  until(() => p.state !== 'air' || p.hero.anim.t >= 0.3, 1);
  inp.pressed.add('Space'); drive(1 / 60);
  check('空中: 空格 = 空中闪避 (无敌帧)', p.state === 'air' && p.airKind === 'dash' && p.iframes > 0, `${p.airKind} iframes=${p.iframes.toFixed(2)}`);
  until(() => p.state !== 'air' || p.airKind === 'fall', 1);
  p.buf = 'heavy'; p.bufT = 0.3; drive(1 / 60);
  const plunge = p.airKind;
  let hp0 = b.hp, maxH = 0;
  drive(1.6, () => { maxH = Math.max(maxH, hgt(p)); });
  check('空中: K = 下劈 + 落地冲击 (径向判定)', plunge === 'plunge' && hp0 - b.hp >= 25 && maxH > 0.4 && !p.airborne, `kind=${plunge} boss -${(hp0 - b.hp).toFixed(1)} apex=${maxH.toFixed(2)} state=${p.state}`);

  // the aerial chain stays available while the shadow armament burns, and 影袭 has a cooldown of its own
  reset(2.2); p.sha = 100; p.setShadow(true);
  p.startLight(0); drive(0.7); p.startLight(1); drive(0.7); p.startLight(2);
  until(() => p.hero.anim.t >= p.atk.cancel + 0.01);
  p.buf = 'heavy'; p.bufT = 0.3; drive(1 / 60);
  check('腾空: 影子武装燃烧时连段末重击仍然是腾空', p.state === 'air' && p.airKind === 'rise' && p.shadow, `${p.state}/${p.airKind} shadow=${p.shadow}`);
  reset(3.0); p.sha = 100; p.setShadow(true); b.pos.set(0, 0, p.pos.z - 6); b.pos.y = g.level.heightAt(b.pos.x, b.pos.z);
  inp.pressed.add('KeyK'); drive(1.0);
  const cd1 = p.dashCd;
  inp.pressed.add('KeyK'); drive(0.3);
  check('影袭: 冷却中再按重击 = 普通重斩', cd1 > 2 && p.state === 'attack' && p.atkHeavy && !p.through, `cd=${cd1.toFixed(2)} state=${p.state} heavy=${p.atkHeavy}`);

  // ---------------------------------------------------------------- 绝技
  reset(4.0); p.ult = 50; inp.pressed.add('KeyO'); drive(0.1);
  check('绝技: 槽未满不可发动', p.state === 'move' && p.ult === 50, `${p.state} ult=${p.ult}`);
  reset(4.0); p.ult = 100; hp0 = b.hp; inp.pressed.add('KeyO');
  let through = false, slowed = false, dist = 0;
  drive(2.4, () => { if (p.through) through = true; if (g.slowT > 0) slowed = true; dist = Math.max(dist, g.dist.length); });
  check('绝技 长剑 · 一线天: 贯穿突进 + 慢动作 + 空间扭曲', hp0 - b.hp >= 90 && through && slowed && dist >= 2 && p.state === 'move', `boss -${(hp0 - b.hp).toFixed(1)} through=${through} slow=${slowed} emitters=${dist}`);
  reset(2.6); p.setWeapon('twin', true); p.ult = 100; hp0 = b.hp; inp.pressed.add('KeyO');
  let spins = 0, lastSpin = 0;
  drive(2.6, () => { if (Math.abs(p.spinYaw - lastSpin) > 1e-4) spins += Math.abs(p.spinYaw - lastSpin); lastSpin = p.spinYaw; });
  check('绝技 双刀 · 乱刃: 三周回旋 + 五段判定', hp0 - b.hp >= 120 && spins > 15, `boss -${(hp0 - b.hp).toFixed(1)} spun=${(spins / 6.283).toFixed(2)} turns`);
  reset(4.4); p.setWeapon('great', true); p.ult = 100; hp0 = b.hp; inp.pressed.add('KeyO');
  maxH = 0;
  drive(2.8, () => { maxH = Math.max(maxH, hgt(p)); });
  check('绝技 重刃 · 崩山: 腾空蓄力 + 落地重击', hp0 - b.hp >= 130 && maxH > 2.0, `boss -${(hp0 - b.hp).toFixed(1)} apex=${maxH.toFixed(2)} m`);
  reset(2.4); p.startLight(0); drive(0.4);
  check('绝技槽: 命中积累', p.ult > 0, `ult=${p.ult.toFixed(1)}`);

  // ---------------------------------------------------------------- 完美格挡 / 完美闪避 的空间扭曲
  reset(2.4); g.dist.length = 0; inp.down.add('KeyL'); D.sim(1 / 60);
  const r = hit({ dmg: 18 }); D.sim(1 / 60);
  const w = g.renderer.u.uDist.value[0].w, rad = g.renderer.u.uRadial.value.z;
  check('完美格挡: 接触点空气波纹 + 径向模糊', r === 'parry' && g.dist.length >= 2 && w !== 0 && rad > 0, `${r} emitters=${g.dist.length} uDist.w=${w.toFixed(3)} uRadial.z=${rad.toFixed(3)}`);

  // ---------------------------------------------------------------- Boss 空中俯冲
  reset(5.7); hp0 = p.hp; b.startAttack('dive');
  let wasAir = false, diveH = 0;
  drive(3.2, () => { if (b.airborne) wasAir = true; diveH = Math.max(diveH, hgt(b)); });
  check('Boss 空中俯冲: 真实腾空 → 悬停 → 直线俯冲 → 落地冲击', wasAir && diveH > 2.4 && !b.airborne && p.hp < hp0, `air=${wasAir} apex=${diveH.toFixed(2)} m hp ${hp0} -> ${p.hp}`);
  const cd = b.cds.dive;
  let again = false;
  for (let i = 0; i < 60; i++) if (b.pickAttack(6) === 'dive') again = true;
  check('Boss 攻击冷却: 俯冲不会立刻重复', cd > 0 && !again, `cd=${cd.toFixed(1)} s, picked again=${again}`);

  // ---------------------------------------------------------------- Boss 双手擒拿
  reset(2.1); hp0 = p.hp; b.startAttack('grab');
  let held = false, cine = false;
  drive(1.3, () => { if (b.state === 'hold' && p.state === 'held') held = true; if (g.cine && g.cine.tag === 'grab') cine = true; });
  check('擒拿: 抓取判定命中 → 双手控制 → 双人特写镜头', held && cine, `held=${held} cine=${cine} boss=${b.state} player=${p.state}`);
  drive(2.6);
  const gap = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
  check('擒拿: 甩投 + 伤害 + 落地硬直', p.hp === hp0 - 28 && p.state !== 'held' && gap > 2.5 && !g.cine, `hp ${hp0} -> ${p.hp} state=${p.state} gap=${gap.toFixed(2)} m`);
  check('擒拿: 被甩开后锁定目标不丢失', p.locked === true, `locked=${p.locked}`);
  reset(2.1); hp0 = p.hp; b.startAttack('grab');
  drive(0.82); inp.pressed.add('Space'); drive(1.6);
  check('擒拿: 闪避无敌帧可以躲开', p.state !== 'held' && p.hp === hp0, `state=${p.state} hp=${p.hp}`);
  reset(2.1); hp0 = p.hp; b.startAttack('grab');
  drive(0.55); p.startAir('rise'); drive(0.3); const air = hgt(p); drive(1.6);
  check('擒拿: 腾空可以躲开', air > 0.9 && p.state !== 'held' && p.hp === hp0, `height=${air.toFixed(2)} state=${p.state} hp=${p.hp}`);

  // ---------------------------------------------------------------- 气刃
  reset(7.7); hp0 = p.hp; b.startAttack('wave');
  let waves = 0;
  drive(0.95, () => { waves = Math.max(waves, b.waves.length); });
  check('气刃: 脱手飞行', waves === 1, `waves=${waves}`);
  drive(1.2);
  check('气刃: 飞行判定命中', p.hp === hp0 - 18, `hp ${hp0} -> ${p.hp}`);

  // ---------------------------------------------------------------- 裂空 (二阶段大招)
  reset(4.2); b.phase2 = true; hp0 = p.hp; b.startAttack('rift');
  const n0 = g.audio.log.length;
  let riftH = 0, riftDist = 0;
  drive(3.6, () => { riftH = Math.max(riftH, hgt(b)); riftDist = Math.max(riftDist, g.dist.length); });
  check('裂空: 腾空 + 落地冲击 + 扩散环 + 空间扭曲', riftH > 3.0 && p.hp <= hp0 - 34 && riftDist >= 1, `apex=${riftH.toFixed(2)} m hp ${hp0} -> ${p.hp} emitters=${riftDist}`);
  // the score ducks under the wind-up and a drum lands with the stone
  const scored = g.audio.log.slice(n0).filter((e) => e.m === 'duck' || e.m === 'accent').map((e) => e.m);
  check('裂空: 配乐压低 + 落地重音', scored.includes('duck') && scored.includes('accent'), scored.join(',') || 'none');

  // ---------------------------------------------------------------- 阶段转换
  reset(4.0); b.state = 'chase'; b.hp = 399; b.cool = 6;
  let p2cine = false, surge = false;
  drive(1.2, () => { if (g.cine && g.cine.tag === 'phase2') p2cine = true; if (g.fires && g.fires.surgeTarget > 0.5) surge = true; });
  check('阶段转换: 觉醒演出 + 电影化镜头 + 环境火焰响应', b.phase2 && p2cine && surge && b.state === 'roar', `phase2=${b.phase2} cine=${p2cine} surge=${surge} state=${b.state}`);
  drive(1.6);
  check('阶段转换: 演出结束后镜头回到战斗视角', !g.cine && !g.cam.shot, `cine=${!!g.cine} shot=${!!g.cam.shot}`);

  // ---------------------------------------------------------------- 火海 (二阶段场景)
  // the fire spreads out from the hall roof to the courtyard walls, and dies away again when it is put out
  drive(1.5);
  const F = g.fires, litN = F.wild.filter((w) => w.lit > 0.5).length;
  check('火海: 觉醒后大殿与院墙依次起火', F.blaze > 0.6 && litN >= 11 && F.wildMesh.visible && F.wildGlow.visible,
    `blaze=${F.blaze.toFixed(2)} lit=${litN}/${F.wild.length}`);
  g.envBlaze(0); drive(4.0);
  check('火海: 熄灭后不再绘制', F.blaze < 0.02 && !F.wildMesh.visible && !F.wildGlow.visible && !F.wildSmoke.visible, `blaze=${F.blaze.toFixed(3)}`);

  // ---------------------------------------------------------------- 火柱雨 (二阶段区域封锁)
  // (the hero stands still; the boss is free to follow up with something else afterwards, so the burns are counted
  //  at their source rather than read off the health bar)
  let burns = 0;
  const land = g.onPillarLand.bind(g);
  g.onPillarLand = (k, res) => { if (res === 'hit' || res === 'kill') burns++; return land(k, res); };
  reset(5.0); b.phase2 = true; hp0 = p.hp; b.startAttack('pillars');
  let mostPillars = 0, mostLanded = 0, warned = 0;
  drive(5.8, () => {
    mostPillars = Math.max(mostPillars, b.pillars.length);
    mostLanded = Math.max(mostLanded, b.pillars.filter((k) => k.landed).length);
    warned = Math.max(warned, b.pillars.filter((k) => !k.landed).length);
  });
  check('火柱雨: 火柱依次预警并落下 (站桩会被烧到)', mostPillars >= 3 && mostLanded >= 2 && warned >= 1 && burns >= 1 && b.pillars.length === 0,
    `in flight=${mostPillars} landed=${mostLanded} burns=${burns} hp ${hp0} -> ${p.hp} left=${b.pillars.length}`);
  check('火柱雨: 一轮最多烧到三次 (站桩不会直接被烧死)', burns <= 3 && p.hp > 0, `burns=${burns} hp ${hp0} -> ${p.hp}`);
  // leaving the marked ground is the answer: a pillar that lands 3.5 m away does nothing
  reset(5.0); b.phase2 = true; hp0 = p.hp; b.startAttack('pillars');
  until(() => b.pillars.length > 0, 3);
  const PP = b.atk.pillars; b.pillarQueue = null; b.pillars.length = 0;
  b.spawnPillar(PP, 0, { x: p.pos.x + 3.5, z: p.pos.z });
  let drew = 0; drive(2.3, () => { drew = Math.max(drew, g.fx.pillars.mesh.geometry.instanceCount); });
  check('火柱雨: 离开落点则无伤', p.hp === hp0 && b.pillars.length === 0 && drew === 1, `hp ${hp0} -> ${p.hp} drawn=${drew}`);
  // it cannot be blocked: standing in the ring behind a raised guard still burns
  reset(5.0); b.phase2 = true; hp0 = p.hp; inp.down.add('KeyL'); b.startAttack('pillars');
  until(() => b.pillars.length > 0, 3);
  const PQ = b.atk.pillars; b.pillarQueue = null; b.pillars.length = 0;
  b.spawnPillar(PQ, 0, { x: p.pos.x, z: p.pos.z });
  drive(1.4);
  check('火柱雨: 格挡无效 (必须离开落点)', p.hp === hp0 - 16, `hp ${hp0} -> ${p.hp}`);
  // and it is only his: the phase-1 boss never offers it
  reset(5.0); b.phase2 = false; let offered = false;
  for (let i = 0; i < 200; i++) if (b.pickAttack(5) === 'pillars') offered = true;
  check('火柱雨: 一阶段不会出现', !offered, `offered in phase 1=${offered}`);

  // ---------------------------------------------------------------- 开场对峙 (字幕与镜头)
  reset(7.0); g.beginIntro();
  const said = [], line = () => g.hud.el.subWho.textContent + ':' + g.hud.el.subLine.textContent;
  let last = null;                                     // the first reading is the empty subtitle the standoff starts from
  drive(10.8, () => { const s = line(); if (s !== last) { last = s; said.push(s); } });
  check('开场对峙: 四个镜头 + 三句字幕 + 名牌', said.length === 4 && said[0] === ':' && g.introStep === 4 && g.introName && g.hud.el.subtitle.classList.contains('on'),
    said.join(' / ') + ` shots=${g.introStep}`);
  drive(1.0);
  check('开场对峙: 结束后进入战斗并清空字幕', g.state === 'fight' && !g.hud.el.subtitle.classList.contains('on'), `state=${g.state}`);
  reset(7.0); g.beginIntro(); drive(1.3); inp.anyPressed = true; drive(1 / 60);
  check('开场对峙: 任意键可跳过', g.state === 'fight', `state=${g.state}`);

  // ---------------------------------------------------------------- 音频事件
  const seen = new Set(g.audio.log.map((e) => e.m));
  const want = ['ultCharge', 'ultBurst', 'airLeap', 'airDive', 'land', 'grabStart', 'grabHit', 'grabThrow', 'wave', 'phase2', 'groundCrack', 'debris', 'distort', 'slowIn', 'slowOut', 'parry', 'perfect', 'pillarWarn', 'pillarLand'];
  const missing = want.filter((m) => !seen.has(m));
  check('音效: 新增事件全部有对应触发', missing.length === 0, missing.length ? 'missing: ' + missing.join(',') : want.length + ' events logged, ' + g.audio.log.length + ' calls in total');
  return out;
}
