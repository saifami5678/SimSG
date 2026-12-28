/** Decorations on the lamp posts of the streets that are known for them, in the weeks around each festival. */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshBasicMaterial, OctahedronGeometry, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { mood } from '../materials';
import { beam } from '../structures';

type Line = [number, number][];
interface Feast { name: string; from: string; to: string; streets: Line[]; shape: () => BufferGeometry; colours: number[] }
const ORCHARD: Line = [[-2540, -2130], [-2274, -1992], [-2006, -1842], [-1708, -1684], [-1503, -1571], [-1182, -1455], [-908, -1370], [-617, -1275], [-430, -1228], [-266, -1076]];
const CHINATOWN: Line[] = [[[-381, -207], [-552, 0], [-756, 242], [-961, 481], [-1131, 689], [-1325, 919], [-1592, 1104]], [[-1600, 1092], [-1336, 897], [-1113, 631], [-910, 388], [-741, 189], [-549, -33], [-352, -273]], [[-759, 733], [-606, 485], [-453, 227], [-280, -64], [-243, -129]]];
const GEYLANG: Line[] = [[[4375, -3090], [4688, -3150], [4932, -3190], [5115, -3230], [5404, -3260], [5706, -3300], [5985, -3340], [6307, -3377]]];
const SERANGOON: Line = [[-8, -1990], [155, -2245], [315, -2487], [501, -2736], [692, -2969], [773, -3072]];

function parts(list: [number, BufferGeometry][]): BufferGeometry {
  const [pos, col]: number[][] = [[], []];
  const c = new Color();
  for (const [colour, g] of list) {
    const f = g.index ? g.toNonIndexed() : g;
    pos.push(...f.getAttribute('position').array);
    c.setHex(colour);
    for (let i = f.getAttribute('position').count; i--; ) col.push(c.r, c.g, c.b);
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  out.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  return out;
}
const star = (): BufferGeometry => parts([
  ...[0, 1, 2, 3].map((k): [number, BufferGeometry] => [0xffffff, beam([Math.cos(k * 0.785) * -0.95, Math.sin(k * 0.785) * -0.95, 0], [Math.cos(k * 0.785) * 0.95, Math.sin(k * 0.785) * 0.95, 0], 0.07)]),
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((k): [number, BufferGeometry] => [0xfff3c4, new OctahedronGeometry(0.13).translate(Math.cos(k * 0.785), Math.sin(k * 0.785), 0)]),
  ...[-0.5, 0, 0.5].map((x): [number, BufferGeometry] => [0xffe7a0, beam([x, -0.9, 0], [x, -2.1 + Math.abs(x), 0], 0.05)]),
]);
const lantern = (): BufferGeometry => parts([[0xffffff, new SphereGeometry(0.62, 14, 10).scale(1, 0.8, 1)], [0xffd36b, new CylinderGeometry(0.26, 0.26, 0.12, 12).translate(0, 0.5, 0)], [0xffd36b, new CylinderGeometry(0.26, 0.26, 0.12, 12).translate(0, -0.5, 0)], [0xffd36b, new CylinderGeometry(0.05, 0.16, 0.7, 8).translate(0, -0.95, 0)]]);
const crescent = (): BufferGeometry => parts([[0xffffff, new TorusGeometry(0.75, 0.09, 6, 22, 4.4).rotateZ(0.95)], [0xfff0b0, new OctahedronGeometry(0.24).translate(0.35, 0.25, 0)], [0xffe08a, new ConeGeometry(0.16, 0.5, 8).translate(0, -1.2, 0)]]);
const lamp = (): BufferGeometry => parts([[0xffffff, new SphereGeometry(0.62, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.62, 1)], [0xffe08a, new TorusGeometry(0.6, 0.06, 6, 18).rotateX(Math.PI / 2)], [0xfff2b8, new ConeGeometry(0.17, 0.62, 8).translate(0, 0.32, 0)]]);

const FEASTS: Feast[] = [
  { name: 'Year-end lights', from: '11-14', to: '1-2', streets: [ORCHARD], shape: star, colours: [0xfff1cf, 0xcfe4ff, 0xffe2a8] },
  { name: 'Chinese New Year', from: '1-9', to: '3-6', streets: CHINATOWN, shape: lantern, colours: [0xd8301f, 0xe04a24, 0xc92a2a] },
  { name: 'Hari Raya', from: '2-8', to: '4-10', streets: GEYLANG, shape: crescent, colours: [0x6fd08c, 0xf4d469, 0x63c6c9] },
  { name: 'Deepavali', from: '9-25', to: '11-13', streets: [SERANGOON], shape: lamp, colours: [0xf08a2c, 0xd9417e, 0xf2b632] },
];
const day = (text: string): number => Number(text.split('-')[0]) * 100 + Number(text.split('-')[1]);

/** Is this day in the season? A season can run over New Year. */
export const inSeason = (f: { from: string; to: string }, month: number, date: number): boolean => {
  const [a, b, d] = [day(f.from), day(f.to), month * 100 + date];
  return a <= b ? d >= a && d <= b : d >= a || d <= b;
};

const off = (x: number, z: number, line: Line): number => {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [[ax, az], [bx, bz]] = [line[i], line[i + 1]];
    const [dx, dz] = [bx - ax, bz - az];
    const s = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(ax + dx * s - x, az + dz * s - z));
  }
  return best;
};

export class Festive {
  readonly group = new Group();
  private readonly mesh = new Map<Feast, InstancedMesh>();
  private at = { x: 1e9, z: 0, date: 0, version: -1 };
  private readonly material = new MeshBasicMaterial({ vertexColors: true });
  private readonly glow = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false });
  name = '';

  /** `lamps` gives the lamp posts of the loaded city: x, ground height, z and the direction of the arm. */
  update(eye: { x: number; z: number }, month: number, date: number, version: number, lamps: () => Iterable<[number, number, number, number, number]>): void {
    // in daylight they are paint, at night they shine
    this.material.color.setScalar(0.62 + 0.5 * mood.uNight.value);
    this.glow.opacity = 0.11 * mood.uNight.value;
    const key = month * 100 + date;
    if (this.at.date === key && this.at.version === version && Math.hypot(eye.x - this.at.x, eye.z - this.at.z) < 60) return;
    this.at = { x: eye.x, z: eye.z, date: key, version };
    this.name = '';
    for (const m of this.mesh.values()) m.visible = false;
    for (const f of FEASTS) {
      if (!inSeason(f, month, date) || !f.streets.some((s) => off(eye.x, eye.z, s) < 420)) continue;
      const found: [number, number, number, number, number][] = [];
      for (const l of lamps()) if (Math.hypot(l[0] - eye.x, l[2] - eye.z) < 480 && f.streets.some((s) => off(l[0], l[2], s) < (f.streets === GEYLANG ? 90 : 26))) found.push(l);
      if (!found.length) continue;
      this.name = f.name;
      let m = this.mesh.get(f);
      if (!m) {
        m = new InstancedMesh(f.shape(), this.material, 400);
        m.setColorAt(0, new Color());
        m.frustumCulled = false;
        const halo = new InstancedMesh(new SphereGeometry(1.15, 10, 8), this.glow, 400);
        halo.instanceMatrix = m.instanceMatrix;
        halo.instanceColor = m.instanceColor;
        halo.frustumCulled = false;
        halo.name = 'halo';
        halo.geometry.setAttribute('color', new BufferAttribute(new Float32Array(halo.geometry.getAttribute('position').count * 3).fill(0.5), 3));
        m.add(halo);
        this.mesh.set(f, m);
        this.group.add(m);
      }
      const [t, q, up, one, c] = [new Matrix4(), new Quaternion(), new Vector3(0, 1, 0), new Vector3(1, 1, 1), new Color()];
      m.count = Math.min(400, found.length);
      found.slice(0, 400).forEach(([x, y, z, a], i) => {
        m!.setMatrixAt(i, t.compose(new Vector3(x + Math.cos(a) * 0.95, y + 6.1, z + Math.sin(a) * 0.95), q.setFromAxisAngle(up, -a), one));
        m!.setColorAt(i, c.setHex(f.colours[i % f.colours.length]));
      });
      (m.children[0] as InstancedMesh).count = m.count;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
      m.visible = true;
    }
  }
}
