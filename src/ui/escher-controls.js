const DEFAULTS = {
  angle: 0.10,
  arms: 4.0,
  strength: 0.55,
  repeat: 5.0,
  frameScale: 0.52,
  pivotX: 0.5,
  pivotY: 0.5,
};

export function installEscherControls() {
  const params = { ...DEFAULTS, enabled: true };
  const panel = document.getElementById("escherControls");
  const enabledInput = document.getElementById("escherEnabled");
  const badge = document.getElementById("escherBadge");
  const inputs = panel.querySelectorAll('input[type="range"]');

  function setEnabled(enabled) {
    params.enabled = Boolean(enabled);
    enabledInput.checked = params.enabled;
    if (badge) {
      badge.textContent = params.enabled ? "ON" : "OFF";
      badge.classList.toggle("off", !params.enabled);
    }
  }
  setEnabled(true);

  inputs.forEach(input => {
    input.addEventListener("input", () => {
      params[input.id] = Number(input.value);
      input.nextElementSibling.textContent = Number(input.value).toFixed(2);
    });
  });
  enabledInput.addEventListener("change", event => {
    setEnabled(event.target.checked);
    enabledInput.blur();
  });
  document.getElementById("escherReset").addEventListener("click", event => {
    Object.assign(params, DEFAULTS);
    setEnabled(true);
    inputs.forEach(input => {
      input.value = DEFAULTS[input.id];
      input.nextElementSibling.textContent = Number(input.value).toFixed(2);
    });
    event.target.blur();
  });
  return {
    params,
    toggle: () => setEnabled(!params.enabled),
  };
}
