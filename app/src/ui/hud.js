// HUD and menus: plain DOM over the canvas. Bars are driven with transform: scaleX (see style.css).
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export class Hud {
  constructor(root) {
    this.root = root;
    root.innerHTML = `
      <div class="hud">
        <div class="hud-boss">
          <div class="boss-name">守寺人 · 铁面</div>
          <div class="bar hp"><i class="lag"></i><i class="fill"></i><b class="tick" style="left:50%"></b></div>
          <div class="bar posture"><i class="fill"></i></div>
        </div>
        <div class="hud-player">
          <div class="seal">孤锋</div>
          <div class="bar hp"><i class="lag"></i><i class="fill"></i></div>
          <div class="bar sha"><i class="fill"></i><b class="min"></b></div>
          <div class="bar ult"><i class="fill"></i></div>
          <div class="kit">
            <div class="gourds"></div>
            <div class="ult-glyph"><b>O</b>绝技</div>
            <div class="weapons"><span data-w="jian">长剑</span><span data-w="twin">双刀</span><span data-w="great">重刃</span></div>
          </div>
        </div>
        <div class="reticle"></div>
        <div class="danger"><span>危</span></div>
        <div class="prompt"></div>
        <div class="hint">
          移动<kbd>WASD</kbd><br>轻击<kbd>J</kbd>重击<kbd>K</kbd>按住蓄力<br>格挡 / 完美格挡<kbd>L</kbd>完美闪避<kbd>空格</kbd><br>
          连段末重击<kbd>K</kbd>腾空 · 空中<kbd>J</kbd>斩<kbd>K</kbd>下劈<br>绝技<kbd>O</kbd>影子武装<kbd>V</kbd>喝药<kbd>R</kbd><br>
          换武器<kbd>1</kbd><kbd>2</kbd><kbd>3</kbd>/<kbd>C</kbd>/滚轮<br>锁定<kbd>Q</kbd>处决<kbd>F</kbd>
        </div>
      </div>
      <div class="flash hurt"></div><div class="flash parry"></div><div class="flash perfect"></div><div class="flash heal"></div><div class="flash shadow"></div>
      <div class="toast"></div>
      <div class="callout"></div>
      <div class="letterbox"></div>
      <div class="subtitle"><b class="who"></b><span class="line"></span></div>
      <div class="screen title">
        <h1>夜雨荒寺</h1>
        <div class="sub">雨夜 · 荒寺 · 一人一刀</div>
        <div class="start">按任意键入寺</div>
        <div class="keys">
          <kbd>WASD</kbd>移动 <kbd>鼠标</kbd>视角 <kbd>J</kbd>/<kbd>左键</kbd>轻击 <kbd>K</kbd>重击（按住蓄力）<br>
          <kbd>L</kbd>/<kbd>右键</kbd>格挡 · 完美格挡 <kbd>空格</kbd>完美闪避 <kbd>Q</kbd>锁定 <kbd>F</kbd>处决 <kbd>Esc</kbd>暂停<br>
          <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd>/<kbd>C</kbd>/滚轮 换武器 <kbd>V</kbd>影子武装 <kbd>R</kbd>喝药 <kbd>O</kbd>绝技<br>
          连段末按 <kbd>K</kbd> 腾空，空中 <kbd>J</kbd> 连斩 <kbd>K</kbd> 下劈 <kbd>空格</kbd> 空中闪避
        </div>
      </div>
      <div class="screen death"><h1>身死</h1><p>刀下无生 · 雨仍未歇</p><div class="again">按任意键再战</div></div>
      <div class="screen victory">
        <h1>伏魔</h1><p>铁面已碎 · 夜雨未歇</p>
        <div class="result"></div>
        <div class="again">按任意键重入</div>
      </div>
      <div class="fade"></div>`;
    const q = (s) => root.querySelector(s);
    this.el = {
      hud: q('.hud'), boss: q('.hud-boss'), bossName: q('.boss-name'),
      pFill: q('.hud-player .fill'), pLag: q('.hud-player .lag'),
      bFill: q('.hud-boss .hp .fill'), bLag: q('.hud-boss .hp .lag'), bPosture: q('.hud-boss .posture'), bPostureFill: q('.hud-boss .posture .fill'),
      reticle: q('.reticle'), danger: q('.danger'), prompt: q('.prompt'), hint: q('.hint'), toast: q('.toast'), letterbox: q('.letterbox'), fade: q('.fade'),
      callout: q('.callout'), subtitle: q('.subtitle'), subWho: q('.subtitle .who'), subLine: q('.subtitle .line'),
      sha: q('.bar.sha'), shaFill: q('.bar.sha .fill'), gourds: q('.gourds'), weapons: Array.from(root.querySelectorAll('.weapons span')),
      ult: q('.bar.ult'), ultFill: q('.bar.ult .fill'), ultGlyph: q('.ult-glyph'),
      result: q('.screen.victory .result'),
      screens: { title: q('.screen.title'), death: q('.screen.death'), victory: q('.screen.victory') },
      flash: { hurt: q('.flash.hurt'), parry: q('.flash.parry'), perfect: q('.flash.perfect'), heal: q('.flash.heal'), shadow: q('.flash.shadow') },
    };
    this.p = { hp: 1, lag: 1, lagT: 0 };
    this.b = { hp: 1, lag: 1, lagT: 0, posture: 0 };
    this.flashV = { hurt: 0, parry: 0, perfect: 0, heal: 0, shadow: 0 };
    this.promptKey = '';
    this.toastT = 0;
    this.shaV = -1; this.ultV = -1; this.healN = -1; this.healMax = -1; this.weaponId = '';
  }

  /** Show or hide the in-game HUD. */
  setHud(on) { this.el.hud.classList.toggle('on', !!on); }
  setBossVisible(on) { this.el.boss.classList.toggle('on', !!on); }
  setHint(on) { this.el.hint.classList.toggle('on', !!on); }
  setLetterbox(on) { this.el.letterbox.classList.toggle('on', !!on); }
  setFade(on) { this.el.fade.classList.toggle('on', !!on); }

  /** Show one of the full-screen screens ('title' | 'death' | 'victory') or none. */
  show(name) { for (const k in this.el.screens) this.el.screens[k].classList.toggle('on', k === name); }

  setPlayer(hp, max) { this.p.hp = clamp01(hp / max); }
  /** 杀气 gauge (0..1) and whether the shadow armament is burning. */
  setSha(v, active) {
    const k = Math.round(clamp01(v) * 1000);
    if (k !== this.shaV) { this.shaV = k; this.el.shaFill.style.transform = `scaleX(${(k / 1000).toFixed(3)})`; }
    this.el.sha.classList.toggle('on', !!active);
  }
  /** 绝技 gauge (0..1); when it is full the bar and its glyph light up. */
  setUlt(v, ready) {
    const k = Math.round(clamp01(v) * 1000);
    if (k !== this.ultV) { this.ultV = k; this.el.ultFill.style.transform = `scaleX(${(k / 1000).toFixed(3)})`; }
    this.el.ult.classList.toggle('on', !!ready);
    this.el.ultGlyph.classList.toggle('on', !!ready);
  }
  setHeal(n, max) {
    if (n === this.healN && max === this.healMax) return;
    this.healN = n; this.healMax = max;
    let s = '';
    for (let i = 0; i < max; i++) s += `<i class="${i < n ? '' : 'used'}"></i>`;
    this.el.gourds.innerHTML = s;
  }
  setWeapon(id) {
    if (id === this.weaponId) return;
    this.weaponId = id;
    for (const w of this.el.weapons) w.classList.toggle('on', w.dataset.w === id);
  }
  /** Short line of feedback near the lower centre ('杀气不足', '完美闪避', ...). */
  callout(text, good = false) {
    const c = this.el.callout;
    c.textContent = text;
    c.classList.toggle('good', !!good);
    c.classList.remove('show');
    void c.offsetWidth;
    c.classList.add('show');
  }
  setBoss(hp, max, posture, postureMax) {
    this.b.hp = clamp01(hp / max);
    this.b.posture = clamp01(posture / postureMax);
    this.el.bPosture.classList.toggle('hot', this.b.posture > 0.75);
  }

  /** Lock-on marker in CSS pixels. `broken` turns it into the red execution marker. */
  setReticle(x, y, visible, broken) {
    const r = this.el.reticle;
    if (visible) r.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(45deg)`;
    r.classList.toggle('on', !!visible);
    r.classList.toggle('broken', !!broken);
  }

  /** The unblockable-attack warning glyph ("危"), in CSS pixels. */
  setDanger(x, y, visible) {
    const d = this.el.danger;
    if (visible) d.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    d.classList.toggle('on', !!visible);
  }

  setPrompt(key, text) {
    const k = key ? key + '|' + text : '';
    if (k === this.promptKey) return;
    this.promptKey = k;
    if (key) this.el.prompt.innerHTML = `<b>${key}</b>${text}`;
    this.el.prompt.classList.toggle('on', !!key);
  }

  /** 对白字幕: one line of the pre-fight exchange (who says it, and what). An empty text hides it. */
  setSubtitle(who, text) {
    const s = this.el.subtitle;
    if (!text) { s.classList.remove('on'); this.el.subWho.textContent = ''; this.el.subLine.textContent = ''; return; }
    this.el.subWho.textContent = who || '';
    this.el.subWho.style.display = who ? '' : 'none';
    this.el.subLine.textContent = text;
    s.classList.add('on');
  }

  /** A big brush title in the middle of the screen; where === 'top' puts it in the upper letterbox band instead. */
  toast(text, where) {
    const t = this.el.toast;
    t.textContent = text;
    t.classList.toggle('top', where === 'top');
    t.classList.remove('show');
    void t.offsetWidth;                 // restart the CSS animation
    t.classList.add('show');
  }

  flash(kind, strength = 1) { this.flashV[kind] = Math.max(this.flashV[kind], strength); }

  /** Fill the result panel of the victory screen from the duel's stats. */
  setResult(s) {
    const t = Math.max(0, Math.round(s.dur || 0)), mm = Math.floor(t / 60), ss = String(t % 60).padStart(2, '0');
    const rows = [
      ['用时', `${mm}:${ss}`],
      ['完美格挡', s.parry],
      ['完美闪避', s.perfect],
      ['处决', s.execute],
      ['命中', s.hits],
      ['负伤', s.hurt],
    ];
    this.el.result.innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  }

  update(dt) {
    const e = this.el;
    // the pale "lag" bar trails the real value for a moment, then catches up
    for (const [s, fill, lag] of [[this.p, e.pFill, e.pLag], [this.b, e.bFill, e.bLag]]) {
      if (s.lag < s.hp) { s.lag = s.hp; s.lagT = 0; } else if (s.lag > s.hp) {
        s.lagT += dt;
        if (s.lagT > 0.45) s.lag = Math.max(s.hp, s.lag - dt * 0.6);
      }
      fill.style.transform = `scaleX(${s.hp.toFixed(4)})`;
      lag.style.transform = `scaleX(${s.lag.toFixed(4)})`;
    }
    e.bPostureFill.style.transform = `scaleX(${this.b.posture.toFixed(4)})`;
    for (const k in this.flashV) {
      const v = this.flashV[k];
      if (v <= 0.001) { if (e.flash[k].style.opacity !== '0') e.flash[k].style.opacity = '0'; continue; }
      e.flash[k].style.opacity = Math.min(1, v).toFixed(3);
      this.flashV[k] = Math.max(0, v - dt * (k === 'hurt' ? 1.4 : 3.2));
    }
  }
}
