import { game, nextMultiballTarget, resetBall, teleportBall } from "../game/physics.js";
import { CIRCUIT_FLOOR, getOrbitCamera, resetRenderTracking } from "../render/renderer.js";

const devTools = (() => {
  const DROP_POINTS = [[9.2, 29], [9.2, 60.8], [9.2, 72]];
  const state = {
    open: false,
    speed: 1.0,
    paused: false,
    stepPending: false,
    bloom: true,
    trail: true,
    shadows: true,
    palette: -1,
    mirror: 0.25,
    floor: CIRCUIT_FLOOR,
  };


  const btn = document.createElement("button");
  btn.id = "optionsBtn";
  btn.type = "button";
  btn.setAttribute("aria-expanded", "false");
  btn.textContent = "⚙ Options (O)";

  const panel = document.createElement("div");
  panel.id = "optionsPanel";
  panel.innerHTML = `
    <div class="opt-header">
      <span class="opt-title">Options</span>
      <button id="optionsClose" type="button" title="Close (O / Esc)" aria-label="Close options">✕</button>
    </div>

    <div class="opt-body">
      <section class="opt-section" id="optAudioSection" aria-label="Audio">
        <div class="opt-heading">Audio</div>
      </section>

      <section class="opt-section" id="optVisualSection" aria-label="Visual">
        <div class="opt-heading">Visual</div>
        <div class="opt-row">
          <span class="opt-label">Floor <kbd>F</kbd></span>
          <div class="dev-swatches" id="devFloors">
            <button class="active" title="Circuit (F)" style="background-image: url(textures/thumbs/circuit.png)">
              <span>Circuit</span>
            </button>
            <button title="Conformal (F)" style="background-image: url(textures/thumbs/conformal.png)">
              <span>Conformal</span>
            </button>
          </div>
        </div>
        <label class="dev-row">
          <span class="opt-label">Mirror</span>
          <input id="devMirror" type="range" min="0" max="1" step="0.05" value="0.25">
          <output id="devMirrorValue">0.25</output>
        </label>
        <div class="opt-sublabel">Palette <kbd>K</kbd></div>
        <div class="dev-btns" id="devPalettes" title="Cycle palette (K)">
          <button data-palette="-1" class="active">Auto</button>
          <button data-palette="0"><i class="swatch-dot blue"></i>Blue</button>
          <button data-palette="1"><i class="swatch-dot pink"></i>Pink</button>
          <button data-palette="2"><i class="swatch-dot amber"></i>Amber</button>
        </div>
        <div class="dev-checks">
          <label><input id="devBloom" type="checkbox" checked><span>Bloom <kbd>B</kbd></span></label>
          <label><input id="devTrail" type="checkbox" checked><span>Trail <kbd>T</kbd></span></label>
          <label><input id="devShadows" type="checkbox" checked><span>Shadows <kbd>G</kbd></span></label>
        </div>
      </section>

      <section class="opt-section" id="optGameplaySection" aria-label="Gameplay">
        <div class="opt-heading">Gameplay</div>
        <div id="difficultySlot"></div>
        <div class="opt-hint" id="difficultyHint">Gate aim assist: 70%</div>
        <div class="dev-row speed-row">
          <span class="opt-label">Speed</span>
          <input id="devSpeed" type="range" min="0.05" max="2" step="0.05" value="1">
          <output id="devSpeedValue">1.00x</output>
          <button id="devSpeedReset" type="button" class="mini-btn" title="Reset speed to 1x">1x</button>
        </div>
        <div class="dev-btns">
          <button id="devPause" type="button">Pause <span class="key-hint">(P)</span></button>
        </div>
      </section>

      <section class="opt-section" id="optDebugSection" aria-label="Debug">
        <div class="opt-heading">Debug</div>
        <div class="opt-sublabel">Drop Ball</div>
        <div class="dev-btns drop-btns">
          <button data-drop="0" type="button" title="Drop on Level 1 (1)">L1 <span class="key-hint">(1)</span></button>
          <button data-drop="1" type="button" title="Drop on Level 2 (2)">L2 <span class="key-hint">(2)</span></button>
          <button data-drop="2" type="button" title="Drop on Level 3 (3)">L3 <span class="key-hint">(3)</span></button>
          <button data-drop="plunger" type="button" title="Reset to plunger (0)">Plunger <span class="key-hint">(0)</span></button>
        </div>
        <div class="dev-btns">
          <button id="devStep" type="button">+1 Frame <span class="key-hint">(.)</span></button>
        </div>
        <div id="devStats"></div>
      </section>
    </div>
  `;

  const audioSection = panel.querySelector("#optAudioSection");
  const visualSection = panel.querySelector("#optVisualSection");
  const difficultySlot = panel.querySelector("#difficultySlot");
  for (const id of ["musicSetting", "sfxSetting"]) {
    const el = document.getElementById(id);
    if (el) audioSection.appendChild(el);
  }
  const difficultyEl = document.getElementById("difficulty");
  if (difficultyEl) difficultySlot.replaceWith(difficultyEl);
  const escherEl = document.getElementById("escherControls");
  if (escherEl) visualSection.appendChild(escherEl);
  document.getElementById("optionsExtras")?.remove();

  const cameraRow = document.getElementById("cameraRow");
  if (cameraRow) {
    cameraRow.appendChild(btn);
    cameraRow.after(panel);
  } else {
    document.body.append(btn, panel);
  }

  const speedInput = panel.querySelector("#devSpeed");
  const speedOutput = panel.querySelector("#devSpeedValue");
  const pauseBtn = panel.querySelector("#devPause");
  const statsEl = panel.querySelector("#devStats");
  const paletteBtns = [...panel.querySelectorAll("#devPalettes button")];
  const floorBtns = [...panel.querySelectorAll("#devFloors button")];
  const mirrorInput = panel.querySelector("#devMirror");
  const mirrorOutput = panel.querySelector("#devMirrorValue");
  const checkInputs = {
    bloom: panel.querySelector("#devBloom"),
    trail: panel.querySelector("#devTrail"),
    shadows: panel.querySelector("#devShadows"),
  };

  function setFloor(i) {
    state.floor = i;
    floorBtns.forEach((b, k) => b.classList.toggle("active", k === i));
  }

  function setPalette(value) {
    state.palette = Number(value);
    for (const b of paletteBtns) b.classList.toggle("active", Number(b.dataset.palette) === state.palette);
  }

  function cyclePalette() {
    const idx = paletteBtns.findIndex(b => Number(b.dataset.palette) === state.palette);
    const next = paletteBtns[(idx + 1) % paletteBtns.length];
    setPalette(next.dataset.palette);
  }

  function toggleEffect(key) {
    state[key] = !state[key];
    if (checkInputs[key]) checkInputs[key].checked = state[key];
  }

  function setMirror(v) {
    state.mirror = Number(v);
    mirrorOutput.textContent = state.mirror.toFixed(2);
  }

  function toggle(force) {
    state.open = typeof force === "boolean" ? force : !state.open;
    panel.classList.toggle("open", state.open);
    btn.classList.toggle("active", state.open);
    btn.setAttribute("aria-expanded", String(state.open));
    btn.blur();
  }

  function setSpeed(v) {
    state.speed = Math.min(2, Math.max(0.05, Number(v) || 1));
    speedInput.value = String(state.speed);
    speedOutput.textContent = `${state.speed.toFixed(2)}x`;
  }

  function setPaused(p) {
    state.paused = Boolean(p);
    pauseBtn.innerHTML = state.paused
      ? `Resume <span class="key-hint">(P)</span>`
      : `Pause <span class="key-hint">(P)</span>`;
    pauseBtn.classList.toggle("active", state.paused);
  }

  function stepFrame() {
    if (!state.paused) setPaused(true);
    state.stepPending = true;
  }

  function teleport(target) {
    if (game.balls <= 0) game.balls = 3;
    if (target === "plunger") {
      resetBall();
    } else {
      const i = Number(target);
      teleportBall(DROP_POINTS[i], i);
    }
    resetRenderTracking();
  }

  btn.addEventListener("click", () => toggle());
  panel.querySelector("#optionsClose").addEventListener("click", () => toggle(false));
  floorBtns.forEach((b, i) => b.addEventListener("click", () => { setFloor(i); b.blur(); }));
  mirrorInput.addEventListener("input", () => setMirror(mirrorInput.value));
  mirrorInput.addEventListener("change", () => mirrorInput.blur());
  speedInput.addEventListener("input", () => setSpeed(speedInput.value));
  speedInput.addEventListener("change", () => speedInput.blur());
  panel.querySelector("#devSpeedReset").addEventListener("click", e => { setSpeed(1); e.target.blur(); });
  pauseBtn.addEventListener("click", e => { setPaused(!state.paused); e.target.blur(); });
  panel.querySelector("#devStep").addEventListener("click", e => { stepFrame(); e.target.blur(); });

  for (const dropBtn of panel.querySelectorAll("[data-drop]")) {
    dropBtn.addEventListener("click", () => {
      teleport(dropBtn.dataset.drop);
      dropBtn.blur();
    });
  }

  for (const pBtn of paletteBtns) {
    pBtn.addEventListener("click", () => {
      setPalette(pBtn.dataset.palette);
      pBtn.blur();
    });
  }

  for (const [key, el] of Object.entries(checkInputs)) {
    el.addEventListener("change", () => { state[key] = el.checked; el.blur(); });
  }

  let fps = 60;
  let externalActions = {};

  return {
    state,
    toggle,
    setSpeed,
    setPaused,
    teleport,
    bindActions(actions) {
      externalActions = { ...externalActions, ...actions };
    },
    handleKey(code, down) {
      if (code === "KeyO" || code === "Backquote") {
        if (down) toggle();
        return true;
      }
      if (code === "Escape" && state.open) {
        if (down) toggle(false);
        return true;
      }
      if (code === "KeyM") {
        if (down) externalActions.toggleMusic?.();
        return true;
      }
      if (code === "KeyX") {
        if (down) externalActions.toggleSfx?.();
        return true;
      }
      if (code === "KeyF") {
        if (down) setFloor((state.floor + 1) % floorBtns.length);
        return true;
      }
      if (code === "KeyK") {
        if (down) cyclePalette();
        return true;
      }
      if (code === "KeyB") {
        if (down) toggleEffect("bloom");
        return true;
      }
      if (code === "KeyT") {
        if (down) toggleEffect("trail");
        return true;
      }
      if (code === "KeyG") {
        if (down) toggleEffect("shadows");
        return true;
      }
      if (code === "KeyE") {
        if (down) externalActions.toggleEscher?.();
        return true;
      }
      if (code === "KeyP") {
        if (down) setPaused(!state.paused);
        return true;
      }
      if (code === "Period" && (state.open || state.paused)) {
        if (down) stepFrame();
        return true;
      }
      if (state.open) {
        const dropMap = { Digit1: "0", Digit2: "1", Digit3: "2", Digit0: "plunger" };
        if (code in dropMap) {
          if (down) teleport(dropMap[code]);
          return true;
        }
      }
      return false;
    },
    stepDt(dt) {
      if (!state.paused) return dt * state.speed;
      if (state.stepPending) {
        state.stepPending = false;
        return 1 / 60;
      }
      return 0;
    },
    renderOptions(simDt) {
      return {
        bloom: state.bloom,
        trail: state.trail,
        shadows: state.shadows,
        palette: state.palette,
        mirror: state.mirror,
        floor: state.floor,
        simDt,
      };
    },
    updateStats(dt, zoom) {
      if (!state.open) return;
      if (dt > 0) fps = fps * 0.9 + (1 / dt) * 0.1;
      const [x, y] = game.ball.p, [vx, vy] = game.ball.v;
      const { yaw, pitch } = getOrbitCamera();
      const mbTarget = nextMultiballTarget();
      const mbInfo = mbTarget === null ? "MB MAX" : `MB @${mbTarget}`;
      statsEl.textContent =
        `FPS ${fps.toFixed(0).padStart(3)}   Field ${game.field + 1}   ${state.paused ? "PAUSED" : `${state.speed.toFixed(2)}x`}   ${mbInfo}\n` +
        `Ball (${x.toFixed(2)}, ${y.toFixed(2)})  |v| ${Math.hypot(vx, vy).toFixed(1)}\n` +
        `Cam  y:${yaw.toFixed(2)} p:${pitch.toFixed(2)} z:${zoom.toFixed(2)}`;
    },
  };
})();

export { devTools };
