// Turns the Rocketbox people into small files: shape in two levels of detail, a simple skeleton, and shared movements.
import { chromium } from '/home/claude/vbuild/game/node_modules/@playwright/test/index.mjs'; import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const names = fs.readFileSync('avatars.txt', 'utf8').trim().split(/\s+/).map(a => a.split('/')[1]);
const b = await chromium.launch({ executablePath: fs.globSync('/opt/pw-browsers/chromium-*/chrome-linux*/chrome')[0] });
const p = await b.newPage(); p.on('pageerror', e => console.log('ERR', e.message)); await p.goto('http://127.0.0.1:8765/page.html'); await p.waitForFunction(() => window.ready);
const KEEP = ['Bip01','Bip01_Pelvis','Bip01_Spine','Bip01_Spine1','Bip01_Spine2','Bip01_Neck','Bip01_Head',...['L','R'].flatMap(s=>['Clavicle','UpperArm','Forearm','Hand','Thigh','Calf','Foot','Toe0'].map(k=>`Bip01_${s}_${k}`))];
fs.mkdirSync('out', { recursive: true });
const clips = [['walk','walk_neutral_01',0,0,32],['walk2','walk_neutral_02',0,0,32],['walk3','walk_neutral_03',0,0,32],['slow','walk_slow_01',0,0,36],['stroll','walk_stroll_01',0,0,36],['cool','walk_cool_01',0,0,32],['run','run_neutral',0,0,24],['fast','walk_fast_01',0,0,28],
  ['idle','idle_neutral_01',2,6,30],['look','idle_look_around_01',0.1,4.3,36],['wait','idle_waiting_01',2,9,56],['sit','sit_chair_idle_neutral_01',3,6,24],['phone','cell_phone_textmessage',2,5,24],['talk','gestic_talk_neutral_02',1,8,56],['call',{m:'cell_phone_talk_01',f:'cell_phone_talk_01'},3,5,24],['brolly','umbrella_idle_01',1,3,12],['bag',{m:'hold_bag_idle',f:'hold_bag_idle_01'},1,2,8]];
const all = { bones: KEEP, clips: [] };
for (const sex of ['m','f']) for (const [name, file, from, len, frames] of clips) {
  const r = await p.evaluate(async ({ f, KEEP, from, len, frames }) => {
    const g = await load(f); const a = g.animations[0]; const mix = new T.AnimationMixer(g); mix.clipAction(a).play(); const D = len || a.duration; const q = [], y = [];
    const find = n => g.getObjectByName(n); const bones = KEEP.map(find); const missing = KEEP.filter((k, i) => !bones[i]);
    const at = t => { mix.setTime(Math.min(a.duration - 1e-4, t)); return bones.map(b => b ? b.quaternion.clone() : new T.Quaternion()).concat([bones[0].position.clone(), bones[1] ? bones[1].position.clone() : 0]); };
    for (let k = 0; k < frames; k++) { const t = from + D * k / frames; let s = at(t);
      if (len) { const w = Math.max(0, (k / frames - 0.75) / 0.25); if (w > 0) { const s2 = at(Math.max(0, from - D * (1 - k / frames))); const e = w * w * (3 - 2 * w); for (let i = 0; i < KEEP.length; i++) s[i].slerp(s2[i], e); s[KEEP.length].lerp(s2[KEEP.length], e); } }
      for (let i = 0; i < KEEP.length; i++) q.push(s[i].x, s[i].y, s[i].z, s[i].w); y.push(s[KEEP.length].x, s[KEEP.length].y, s[KEEP.length].z); }
    return { q, y, D, missing, total: a.duration };
  }, { f: `${sex}_${file[sex] ?? file}.max.fbx`, KEEP, from, len, frames });
  console.log(sex, name, r.D.toFixed(2), r.total.toFixed(1), r.missing.join(), r.y.slice(0, 3).map(v => v.toFixed(1)), r.y.slice(-3).map(v => v.toFixed(1)));
  all.clips.push({ sex, name, seconds: r.D, frames, q: r.q.map(v => Math.round(v * 32767)), y: r.y.map(v => Math.round(v * 100) / 100) });
}
fs.writeFileSync('out/clips.json', JSON.stringify(all));
for (const n of names) { if (fs.existsSync(`out/${n}.json`)) continue;
  const r = await p.evaluate(async ({ n, KEEP }) => {
    const g = await load(n + '.fbx'); g.traverse(o => { o.name = o.name.replace(/^Bip0[2-9]/, 'Bip01'); }); g.updateMatrixWorld(true); let mesh; g.traverse(o => { if (o.isSkinnedMesh && (!mesh || o.geometry.attributes.position.count > mesh.geometry.attributes.position.count)) mesh = o; });
    const G = mesh.geometry; const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]; const bones = mesh.skeleton.bones;
    const up = b => { while (b && !KEEP.includes(b.name)) b = b.parent; return b ? KEEP.indexOf(b.name) : 0; }; const map = bones.map(up);
    const kept = KEEP.map(k => g.getObjectByName(k)); const parent = kept.map((b, i) => { let q = b?.parent; while (q && !KEEP.includes(q.name)) q = q.parent; return q ? KEEP.indexOf(q.name) : -1; });
    const pos = kept.map(b => b.position.toArray()), quat = kept.map(b => b.quaternion.toArray()); const top = kept[0].parent.matrixWorld.toArray();
    const P = G.attributes.position, N = G.attributes.normal, U = G.attributes.uv, SI = G.attributes.skinIndex, SW = G.attributes.skinWeight; const bind = mesh.bindMatrix; const v = new T.Vector3(), nm = new T.Matrix3().getNormalMatrix(bind);
    const key = new Map(); const out = { p: [], n: [], u: [], b: [], w: [], m: [] }, idx = []; const groups = G.groups.length ? G.groups : [{ start: 0, count: P.count, materialIndex: 0 }];
    for (const gr of groups) for (let i = gr.start; i < gr.start + gr.count; i++) {
      const w = {}; for (let k = 0; k < 4; k++) { const a = SW.getComponent(i, k); if (a > 0) { const q = map[SI.getComponent(i, k)]; w[q] = (w[q] || 0) + a; } }
      const s = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 3); const sum = s.reduce((a, x) => a + x[1], 0) || 1; while (s.length < 3) s.push([0, 0]);
      const uv = [U.getX(i), U.getY(i)]; const k = [P.getX(i).toFixed(2), P.getY(i).toFixed(2), P.getZ(i).toFixed(2), uv[0].toFixed(3), uv[1].toFixed(3), gr.materialIndex, N.getX(i).toFixed(1), N.getY(i).toFixed(1), N.getZ(i).toFixed(1)].join();
      let j = key.get(k); if (j === undefined) { j = out.p.length / 3; key.set(k, j); v.fromBufferAttribute(P, i).applyMatrix4(bind); out.p.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); out.n.push(v.x, v.y, v.z); out.u.push(...uv); out.b.push(...s.map(x => +x[0])); out.w.push(...s.map(x => x[1] / sum)); out.m.push(gr.materialIndex); }
      idx.push(j); }
    return { out, idx, mats: mats.map(m => m.name), parent, pos, quat, top };
  }, { n, KEEP });
  const P = new Float32Array(r.out.p), I = new Uint32Array(r.idx); const A = new Float32Array(r.out.u.length / 2 * 5);
  for (let i = 0; i < A.length / 5; i++) A.set([r.out.u[i * 2], r.out.u[i * 2 + 1], r.out.n[i * 3], r.out.n[i * 3 + 1], r.out.n[i * 3 + 2]], i * 5);
  const lod = (tris, err) => MeshoptSimplifier.simplifyWithAttributes(I, P, 3, A, 5, [1.5, 1.5, 0.3, 0.3, 0.3], null, tris * 3, err, ['Permissive'])[0];
  let near = lod(2600, 0.02), far = lod(420, 0.4); if (far.length > 520 * 3) far = MeshoptSimplifier.simplifySloppy(I, P, 3, null, 420 * 3, 0.3)[0];
  // keep only vertices that are used
  const used = new Map(), order = []; const re = a => Array.from(a, v => { let k = used.get(v); if (k === undefined) { k = order.length; used.set(v, k); order.push(v); } return k; });
  near = re(near); far = re(far); const take = (a, s) => order.flatMap(v => a.slice(v * s, v * s + s)); const u = take(r.out.u, 2);
  fs.writeFileSync(`out/${n}.json`, JSON.stringify({ name: n, mats: r.mats, parent: r.parent, pos: r.pos, quat: r.quat, top: r.top, p: take(r.out.p, 3), n: take(r.out.n, 3), u, b: take(r.out.b, 3), w: take(r.out.w, 3), m: take(r.out.m, 1), near, far }));
  let um = [9, -9]; for (const v of u) um = [Math.min(um[0], v), Math.max(um[1], v)];
  console.log(n, 'tris', I.length / 3, near.length / 3, far.length / 3, 'verts', order.length, r.mats.join(), 'uv', um.map(v => v.toFixed(2)).join('..'));
}
await b.close();
