// A map of one trip: the route as a gentle curve between two spots, zoomed to fit, with a vehicle (✈️ or 🚂) that
// moves along it. Used by flights and train jobs. Spots are [x, y] on the map in usmap.js.
import { $, esc } from '/shared.js';
import { VIEW, NATION, BORDERS } from '/usmap.js';

const bez = (t, a, c, b) => (1 - t) ** 2 * a + 2 * (1 - t) * t * c + t ** 2 * b;

export class RouteMap {
  // `turn`: how far the vehicle's picture is turned from pointing right (✈️ points up and right: 45). With
  // `side: true` the picture is not turned, just flipped to face the way it goes (🚂 faces left).
  constructor(el, { vehicle, turn = 0, side = false }) { Object.assign(this, { el, vehicle, turn, side, at: 0, anim: 0, curve: null }); }

  // Draw the trip from A to B (spots), naming the ends. With a spot missing there is no map.
  draw({ A, B, fromName, toName, dots = [], label }) {
    this.stop();
    this.el.hidden = !A || !B;
    if (!A || !B) { this.curve = null; return; }
    // Bend the line a little, toward the top of the map.
    const [dx, dy] = [B[0] - A[0], B[1] - A[1]], len = Math.hypot(dx, dy) || 1;
    let [nx, ny] = [-dy / len, dx / len]; if (ny > 0) [nx, ny] = [-nx, -ny];
    const C = [(A[0] + B[0]) / 2 + nx * len * 0.18, (A[1] + B[1]) / 2 + ny * len * 0.18];
    this.curve = { A, B, C };
    // Zoom in on the route: a short trip fills the map, a long one shows the whole country.
    const [W, H] = VIEW.split(' ').slice(2).map(Number), aspect = W / H, pad = 80;
    const xs = [A[0], B[0], C[0]], ys = [A[1], B[1], C[1]];
    const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
    let w = Math.max(x1 - x0, 380), h = Math.max(y1 - y0, 380 / aspect);
    if (w / h > aspect) h = w / aspect; else w = h * aspect;
    if (w > W) { w = W; h = H; }
    const cx = Math.min(Math.max((x0 + x1) / 2, w / 2), W - w / 2), cy = Math.min(Math.max((y0 + y1) / 2, h / 2), H - h / 2);
    const k = w / W;   // so the vehicle, dots and names stay the same size on screen at any zoom
    const name = (p, text, cls) => `<g class="spot ${cls}"><circle cx="${p[0]}" cy="${p[1]}" r="${9 * k}"/>
      <text x="${p[0]}" y="${p[1] + (p[1] > cy + h / 2 - 60 * k ? -26 : 44) * k}" font-size="${28 * k}">${esc(text)}</text></g>`;
    this.el.innerHTML = `<svg viewBox="${cx - w / 2} ${cy - h / 2} ${w} ${h}" role="img" aria-label="${esc(label)}">
      <path class="land" d="${NATION}"/><path class="borders" d="${BORDERS}"/>
      ${dots.map(p => `<circle class="dot" cx="${p[0]}" cy="${p[1]}" r="${4 * k}"/>`).join('')}
      <path class="route" d="M${A} Q${C} ${B}"/><path class="route flown" d=""/>
      <text class="plane" font-size="${42 * k}">${this.vehicle}</text>
      ${name(A, fromName, 'from')}${name(B, toName, 'to')}
    </svg>`;
    this.place(this.at);
  }

  // Put the vehicle `t` of the way along (0 at the start, 1 at the end).
  place(t) {
    this.at = t;
    if (!this.curve) return;
    const { A, B, C } = this.curve, x = bez(t, A[0], C[0], B[0]), y = bez(t, A[1], C[1], B[1]);
    const hx = 2 * (1 - t) * (C[0] - A[0]) + 2 * t * (B[0] - C[0]), hy = 2 * (1 - t) * (C[1] - A[1]) + 2 * t * (B[1] - C[1]);
    const turn = this.side ? (B[0] > A[0] ? ' scale(-1 1)' : '') : ` rotate(${(Math.atan2(hy, hx) * 180 / Math.PI + this.turn).toFixed(1)})`;
    this.el.querySelector('.plane')?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})${turn}`);
    // The part already travelled: the same curve, cut at t.
    const c1 = [A[0] + t * (C[0] - A[0]), A[1] + t * (C[1] - A[1])];
    this.el.querySelector('.flown')?.setAttribute('d', t > 0 ? `M${A} Q${c1} ${x},${y}` : '');
  }

  // Glide to `to` over `secs` (steady when a step's timer is running, eased otherwise).
  move(to, secs, steady = false) {
    this.stop();
    const from = this.at, start = performance.now();
    if (Math.abs(to - from) < 0.001) return;
    const frame = now => {
      const k = Math.min(1, (now - start) / (secs * 1000)), e = steady ? k : 1 - (1 - k) ** 3;
      this.place(from + (to - from) * e);
      if (k < 1) this.anim = requestAnimationFrame(frame);
    };
    this.anim = requestAnimationFrame(frame);
  }
  stop() { cancelAnimationFrame(this.anim); }
}
