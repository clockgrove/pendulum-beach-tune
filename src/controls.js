import { groundHeight } from "./shore.js";
import { studies } from "./studies.js";

export const defaultWind = 6;
export const defaultDirection = 250;

export function viewOptions(search) {
  const query = new URLSearchParams(search);
  function number(name, fallback) {
    const value = Number(query.get(name)?.trim() || fallback);
    return Number.isFinite(value) ? value : fallback;
  }
  const seconds = Number(query.get("t"));
  const tier = query.get("tier");
  const view = query.get("view");
  const clouds = query.get("clouds");
  const direction = number("direction", defaultDirection) % 360;
  let hash = 2166136261;
  for (const character of query.get("seed") ?? "8") {
    hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  }
  return {
    time: query.has("t") && Number.isFinite(Math.fround(seconds)) ? seconds : null,
    seed: (hash >>> 8) / 2 ** 24,
    tier: ["low", "medium", "high"].includes(tier) ? tier : undefined,
    view,
    hud: query.get("hud") !== "0",
    sea: view === "sea",
    sun: Math.max(-3, Math.min(5, number("sun", 5))),
    clouds: ["scattered", "overcast"].includes(clouds) ? clouds : "clear",
    wind: Math.max(0, Math.min(25, number("wind", defaultWind))),
    direction: direction < 0 ? direction + 360 : direction,
  };
}

const degree = Math.PI / 180;
const standing = 1.65;
const washLine = -2.2;

export class Camera {
  #stance = standing;
  height = standing;
  distance = 0;

  constructor(view) {
    if (Object.hasOwn(studies, view)) {
      const { yaw, pitch, fov, offshore, distance, height } = studies[view].camera;
      this.yaw = yaw * degree;
      this.pitch = pitch * degree;
      this.fov = fov * degree;
      this.offshore = offshore;
      this.distance = distance;
      this.height = height;
      this.#stance = height === standing ? standing : null;
      return;
    }

    const sea = view === "sea" || view === true;
    this.yaw = (sea ? 20 : 7) * degree;
    this.pitch = (sea ? -4 : -6) * degree;
    this.offshore = sea ? 6 : 0;
    this.fov = sea ? 22 * degree : 0;
    if (view === "rock") {
      this.yaw = 22 * degree;
      this.distance = 0.85;
      this.toggleHeight();
    } else if (view === "swash") {
      this.offshore = washLine;
      this.yaw = 18 * degree;
      this.pitch = -9 * degree;
      this.toggleHeight();
    } else if (view === "wet") {
      this.offshore = washLine;
      this.distance = -2.6;
      this.yaw = 8 * degree;
      this.pitch = -20.25 * degree;
      this.toggleHeight();
    } else if (view === "wash") {
      this.offshore = 0.8;
      this.yaw = 90 * degree;
      this.pitch = -52 * degree;
      this.toggleHeight();
    } else if (view === "shore") {
      this.yaw = -8 * degree;
      this.pitch = -14 * degree;
    }
  }

  get isStanding() {
    return this.#stance === standing;
  }

  #placeEye() {
    const ground = this.offshore < washLine ? groundHeight(this.offshore, this.distance) : 0;
    this.height = ground + this.#stance;
  }

  toggleHeight() {
    this.#stance = this.isStanding ? 0.2 : standing;
    this.#placeEye();
    return this.isStanding;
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
    if (forward !== backward && this.#stance !== null) this.#placeEye();
  }
}

function bindWeather(options, invalidate) {
  for (const [name, unit] of [["sun", "°"], ["wind", " m/s"]]) {
    const slider = document.querySelector(`#${name}`);
    const output = document.querySelector(`output[for="${name}"]`);
    function showValue() {
      output.value = options[name] + unit;
      slider.setAttribute("aria-valuetext", output.value);
    }
    slider.value = options[name];
    showValue();
    slider.addEventListener("input", () => {
      options[name] = slider.valueAsNumber;
      showValue();
      invalidate();
    });
  }
  const clouds = document.querySelector("#clouds");
  clouds.value = options.clouds;
  clouds.addEventListener("input", () => {
    options.clouds = clouds.value;
    invalidate();
  });
}

export function bindControls(canvas, camera, invalidate, options) {
  bindWeather(options, invalidate);
  const held = new Set();
  let drag = null;
  const crouch = document.querySelector("#crouch");
  function updateHeightLabel() {
    crouch.querySelector("span").textContent = camera.isStanding ? "Crouch" : "Stand";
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
    if (event.target.matches?.("input, select")) return;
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
