export function createHud(game, syncTouchControls) {
  const hud = document.getElementById("hud");
  return function updateHud() {
    syncTouchControls();
    const touch = document.body.classList.contains("touch");
    const status = game.state === "over" ? (touch ? "GAME OVER - tap LAUNCH" : "GAME OVER - press Space")
      : game.state === "ready" ? (touch ? "Hold LAUNCH" : "Hold Space to launch") : "";
    const multiball = game.multiballNotice > 0 ? "MULTIBALL!" : "";
    const combo = game.combo > 0 ? `Combo ${game.combo} (${game.multiplier}x)` : "";
    const sep = touch ? "  " : "   ";
    const extras = [combo, multiball, status].filter(Boolean).join(sep);
    if (touch) {
      const active = game.activeBalls.length > 1 ? `  x${game.activeBalls.length}` : "";
      hud.textContent = `Score ${game.score}  Lives ${game.balls}${active}\nL${game.field + 1}${extras ? `${sep}${extras}` : ""}`;
    } else {
      hud.textContent = `Score ${game.score}   Lives ${game.balls}   Active ${game.activeBalls.length}\nLevel ${game.field + 1}${extras ? `${sep}${extras}` : ""}`;
    }
  };
}
