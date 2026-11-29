import { HUB_COUNT, links, vertices } from "./scan-graph-art";

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

interface Point { x: number; y: number; radius: number; reveal: number }
interface Label { el: HTMLElement; hub: number; width: number; height: number }
interface Box { left: number; top: number; width: number; height: number }

function overlaps(a: Box, b: Box) {
  return a.left < b.left + b.width + 2 && a.left + a.width + 2 > b.left
    && a.top < b.top + b.height + 2 && a.top + a.height + 2 > b.top;
}

/** Place the active observation first. Keep the rest on screen when labels collide on a short phone. */
function placeLabels(labels: readonly Label[], points: Point[], width: number, height: number) {
  const placed: Box[] = [];
  for (const { el, hub, width: w, height: h } of labels) {
    const point = points[hub]!;
    const x = point.x - w / 2, y = point.y - h / 2, gap = point.radius + 4;
    const options: [number, number][] = [[x, point.y + gap], [x, point.y - gap - h], [point.x + gap, y], [point.x - gap - w, y]];
    const box = options.map(([left, top]) => ({
      left: clamp(left, 2, width - w - 2), top: clamp(top, 2, height - h - 2), width: w, height: h,
    })).find((candidate) => !placed.some((other) => overlaps(candidate, other)));
    el.style.visibility = box ? "visible" : "hidden";
    if (box) {
      el.style.transform = `translate(${box.left.toFixed(1)}px, ${box.top.toFixed(1)}px)`;
      placed.push(box);
    }
  }
}

/** An indeterminate illustration. Its timed entrance never advances the crawler's status. */
export function animateScanGraph(canvas: HTMLCanvasElement, labels: HTMLElement, started: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const elements = Array.from(labels.querySelectorAll<HTMLElement>("[data-hub]"))
    .sort((a, b) => Number(b.dataset.active === "true") - Number(a.dataset.active === "true"));
  const observed = new Set(elements.map((el) => Number(el.dataset.hub)));
  const active = Number(elements.find((el) => el.dataset.active === "true")?.dataset.hub);
  const css = getComputedStyle(canvas);
  const token = (name: string) => css.getPropertyValue(name).trim();
  const ink = token("--fi-ink"), teal = token("--fi-accent"), paper = token("--fi-paper");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let width = 0, height = 0, density = 1;
  let measuredLabels: Label[] = [];
  const points = vertices.map(() => ({ x: 0, y: 0, radius: 0, reveal: 0 }));

  function draw(now: number) {
    if (!ctx || !width || !height || document.hidden) return;
    // After the net settles, redraw only for a new observation, preference, or viewport.
    const t = reduced.matches ? 14 : Math.min(14, (now - started) / 1000);
    const phone = width < 570;
    const zoom = 1 + 0.14 * (1 - clamp(t / 8)) ** 2;
    const sx = width / (phone ? 350 : 1000), sy = height / (phone ? 500 : 525);
    const sr = clamp(Math.min(sx, sy), 0.72, 1.4) * (phone ? 0.82 : 1);
    ctx.setTransform(density, 0, 0, density, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const [i, [wx, wy, px, py, r, at, parent]] of vertices.entries()) {
      const x = phone ? px : wx, y = phone ? py : wy;
      const origin = vertices[parent] ?? vertices[i]!;
      const age = observed.has(i) ? Math.max(2, t - at) : Math.max(0, t - at);
      const spring = Math.exp(-age * 2.7) * Math.cos(age * 3.65) * (i < HUB_COUNT ? 0.23 : 0.84);
      const point = points[i]!;
      point.x = ((x + ((phone ? origin[2] : origin[0]) - x) * spring) * sx - width / 2) * zoom + width / 2;
      point.y = ((y + ((phone ? origin[3] : origin[1]) - y) * spring) * sy - height / 2) * zoom + height / 2;
      point.radius = r * sr * clamp(age / 0.24);
      point.reveal = clamp(age / 0.7);
    }
    // Batch each ink into one stroke, including the teal paths touching the live observation.
    for (const highlight of [false, true]) {
      ctx.beginPath();
      for (const [a, b, bend] of links) {
        if ((a === active || b === active) !== highlight) continue;
        const from = points[a]!, to = points[b]!;
        if (!from.radius || !to.radius) continue;
        const dx = to.x - from.x, dy = to.y - from.y;
        ctx.moveTo(from.x, from.y);
        // Reveal a segment of the curve as the connection grows.
        const progress = Math.min(from.reveal, to.reveal);
        const controlX = (dx / 2 - dy * bend) * progress;
        const controlY = (dy / 2 + dx * bend) * progress;
        ctx.quadraticCurveTo(from.x + controlX, from.y + controlY,
          from.x + 2 * (1 - progress) * controlX + progress ** 2 * dx,
          from.y + 2 * (1 - progress) * controlY + progress ** 2 * dy);
      }
      ctx.strokeStyle = highlight ? teal : paper;
      ctx.globalAlpha = highlight ? 0.73 : 0.24;
      ctx.lineWidth = highlight ? 1.5 : 0.85;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Paper details recede behind ink hubs. The teal centers mark observed steps.
    ctx.fillStyle = paper;
    ctx.globalAlpha = 0.73;
    ctx.beginPath();
    for (let i = HUB_COUNT; i < points.length; i++) {
      const { x, y, radius } = points[i]!;
      if (!radius) continue;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.globalAlpha = 1;
    for (let i = 0; i < HUB_COUNT; i++) {
      const { x, y, radius } = points[i]!;
      if (!radius) continue;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = i === active ? teal : ink;
      ctx.fill();
      ctx.strokeStyle = observed.has(i) ? teal : paper;
      ctx.lineWidth = observed.has(i) ? 2 : 1;
      ctx.stroke();
      const mark = radius * 0.52;
      ctx.fillStyle = i === active ? ink : observed.has(i) ? teal : paper;
      ctx.fillRect(x - mark / 2, y - mark / 2, mark, mark);
    }
    placeLabels(measuredLabels, points, width, height);
    if (t < 14) frame = requestAnimationFrame(draw);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    measuredLabels = elements.map((el) => ({ el, hub: Number(el.dataset.hub), width: el.offsetWidth, height: el.offsetHeight }));
    const box = canvas.getBoundingClientRect();
    width = box.width; height = box.height;
    density = Math.min(devicePixelRatio || 1, 2);
    const pixelsX = Math.round(width * density), pixelsY = Math.round(height * density);
    if (canvas.width !== pixelsX || canvas.height !== pixelsY) {
      canvas.width = pixelsX; canvas.height = pixelsY;
    }
    draw(performance.now());
  }
  const resize = new ResizeObserver(refresh);
  resize.observe(canvas);
  for (const el of elements) resize.observe(el);
  reduced.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  refresh();
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    reduced.removeEventListener("change", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}
