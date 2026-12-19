export type LatLon = [number, number];

export function haversineKm(a: LatLon, b: LatLon): number {
  const R = 6371.0088;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** A polyline with cumulative distances, for moving a marker along it. */
export class Track {
  readonly cum: number[];
  constructor(readonly points: LatLon[]) {
    this.cum = [0];
    for (let i = 1; i < points.length; i++) this.cum.push(this.cum[i - 1] + haversineKm(points[i - 1], points[i]));
  }
  get length(): number {
    return this.cum[this.cum.length - 1] ?? 0;
  }
  at(km: number): LatLon {
    if (this.points.length === 0) return [0, 0];
    if (km <= 0) return this.points[0];
    if (km >= this.length) return this.points[this.points.length - 1];
    let lo = 0;
    let hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= km) lo = mid;
      else hi = mid;
    }
    const span = this.cum[hi] - this.cum[lo] || 1;
    const t = (km - this.cum[lo]) / span;
    const [a, b] = [this.points[lo], this.points[hi]];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
}
