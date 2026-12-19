export function viewOptions(search) {
  const query = new URLSearchParams(search);
  const seconds = Number(query.get("t"));
  const tier = query.get("tier");
  let hash = 2166136261;
  for (const character of query.get("seed") ?? "8") {
    hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  }
  return {
    time: query.has("t") && Number.isFinite(Math.fround(seconds)) ? seconds : null,
    seed: (hash >>> 8) / 2 ** 24,
    tier: ["low", "medium", "high"].includes(tier) ? tier : undefined,
    view: query.get("view"),
    hud: query.get("hud") !== "0",
  };
}

const degree = Math.PI / 180;
const standing = 1.65;

export class Camera {
  yaw = 7 * degree;
  pitch = -6 * degree;
  height = standing;
  distance = 0;

  constructor(view) {
    if (view === "rock") {
      this.yaw = 22 * degree;
      this.distance = 0.85;
      this.toggleHeight();
    } else if (view === "shore") {
      this.yaw = -8 * degree;
      this.pitch = -14 * degree;
    }
  }

  toggleHeight() {
    this.height = this.height === standing ? 0.2 : standing;
    return this.height === standing;
  }

  look(right, up) {
    this.yaw = (this.yaw + right) % (2 * Math.PI);
    this.pitch = Math.max(-89 * degree, Math.min(89 * degree, this.pitch + up));
  }

  step(held, elapsed) {
    const dt = Math.min(elapsed, 0.05);
    const turn = 80 * degree * dt;
    this.look(
      (held.has("ArrowRight") - held.has("ArrowLeft")) * turn,
      (held.has("ArrowUp") - held.has("ArrowDown")) * turn,
    );
    const forward = held.has("KeyW") || held.has("forward");
    const backward = held.has("KeyS") || held.has("backward");
    this.distance += (forward - backward) * 1.8 * dt;
  }
}

export function bindControls(canvas, camera, invalidate) {
  const held = new Set();
  let drag = null;
  const crouch = document.querySelector("#crouch");
  function updateHeightLabel() {
    crouch.querySelector("span").textContent = camera.height === standing ? "Crouch" : "Stand";
  }
  updateHeightLabel();
  crouch.addEventListener("click", () => {
    camera.toggleHeight();
    updateHeightLabel();
    invalidate();
  });

  function tap(action) {
    // A tap may begin and end between two rendered frames.
    camera.step(new Set([action]), 0.05);
    invalidate();
  }

  window.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === "KeyC") {
      if (!event.repeat) crouch.click();
    } else if (
      ["KeyW", "KeyS", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)
    ) {
      event.preventDefault();
      if (!event.repeat) {
        held.add(event.code);
        tap(event.code);
      }
    }
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => {
    held.clear();
    drag = null;
  });

  for (const button of document.querySelectorAll("[data-walk]")) {
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      button.setPointerCapture(event.pointerId);
      held.add(button.id);
      tap(button.id);
    });
    button.addEventListener("lostpointercapture", () => held.delete(button.id));
    button.addEventListener("click", (event) => {
      if (event.detail === 0) tap(button.id);
    });
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || drag) return;
    canvas.setPointerCapture(event.pointerId);
    drag = event;
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    const scale = 2 / Math.min(canvas.clientWidth, canvas.clientHeight);
    camera.look((event.clientX - drag.clientX) * scale, (drag.clientY - event.clientY) * scale);
    drag = event;
    invalidate();
  });
  canvas.addEventListener("lostpointercapture", (event) => {
    if (event.pointerId === drag?.pointerId) drag = null;
  });

  return (elapsed) => {
    if (held.size) {
      camera.step(held, elapsed);
      invalidate();
    }
  };
}
