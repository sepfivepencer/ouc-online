// 校园 3D 视图：Worker 生成世界 -> 区块网格（近景/远景）-> 体素材质、阴影、天空、昼夜、后处理。
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ChunkMeshes } from '../engine/chunkMeshes.js';
import { createAtlasTexture } from '../engine/atlas.js';
import { createVoxelMaterial } from '../engine/voxelMaterial.js';
import { createSmoothMaterial } from '../smooth/material.js';
import { createSmoothCampus } from '../smooth/smoothCampus.js';
import { smoothPropGeometry, smoothTufts, smoothFlower } from '../smooth/props.js';
import { createEnvironment } from '../engine/environment.js';
import { createPostFX } from '../engine/postfx.js';
import { generateWorld } from '../engine/worldClient.js';
import { scaleProgress } from '../data/progress.js';
import { makeConfig } from '../engine/config.js';
import { createProjection } from '../data/projection.js';
import { loadLandmarksFor } from '../landmarks/loader.js';
import { createDevMode } from './devMode.js';
import { createHeightMap } from '../engine/heightMap.js';
import { createPrecipitation } from '../engine/precipitation.js';
import { PropField } from '../engine/props.js';
import { sceneryModels } from '../engine/sceneryModels.js';
import { placeScenery } from '../engine/scenery.js';
import { createGrassTufts } from '../engine/grassTufts.js';
import { createLampLights } from '../engine/lampLights.js';
import { createOutskirts } from '../engine/outskirts.js';
import { loadSchoolFile } from '../data/schoolFiles.js';
import { expandDistrict, mergeDistrict } from '../data/district.js';
import { decodeTrees } from '../data/trees.js';
import { treeMix } from '../life/nature.js';
import { dayOfYear, localHours, guessUtcOffset } from '../weather/solar.js';
import { isMobile } from './device.js';
import { DESKTOP, MOBILE, LEVELS, createGovernor } from './quality.js';

/** 开发时才打印，线上不打印 */
const log = import.meta.env.DEV ? console.info : () => {};

/**
 * @param {{style?:'smooth'|'voxel', time?:number, lodDistance?:number, config?:object, quality?:(q:object)=>object, adaptive?:boolean}} [opts]
 *   style：smooth 细腻，voxel 方块；quality：在这台设备的画质上再改几项；adaptive：电脑上也按帧率自动调清晰度
 */
export function createCampusView(container, opts = {}) {
  const smooth = opts.style !== 'voxel';
  const mobile = opts.mobile ?? isMobile();
  const preset = mobile ? MOBILE : DESKTOP,
    q = opts.quality?.(preset) ?? preset;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.maxPixelRatio));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.replaceChildren(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, container.clientWidth / container.clientHeight, 0.3, 5000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.48;

  let gone = false; // 已经离开这所学校
  const env = createEnvironment(scene, renderer, {
    time: opts.time ?? 10,
    shadowMapSize: q.shadowMapSize,
    shadowRange: q.shadowRange,
    nightDim: q.nightDim,
    smooth,
  });
  import('../../data/sky/stars.json')
    .then((m) => {
      if (!gone) env.setStars(m.default);
    })
    .catch((err) => console.warn('[星空] 星表加载失败：', err.message));
  const atlas = createAtlasTexture();
  const makeMaterial = (o) =>
    smooth
      ? createSmoothMaterial(env.shared, { ...o, simple: q.simpleLight })
      : createVoxelMaterial(atlas, env.shared, { ...o, simple: q.simpleLight });
  const materials = {
    opaque: makeMaterial({}),
    transparent: makeMaterial({ transparent: true, opacity: 0.72, roughness: 0.15 }),
    sway: makeMaterial({ sway: true }),
    indoor: makeMaterial({ indoor: true, roughness: 0.75 }),
    drape: makeMaterial({ roughness: 0.95 }), // 贴在地形上的马路：往镜头方向偏一点，不和地面闪
  };
  Object.assign(materials.drape, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -12 });
  const heightMap = createHeightMap();
  const precipitation = createPrecipitation(scene, heightMap, env.shared, q.particles, smooth);
  const shapes = smooth ? smoothPropGeometry() : {};
  const props = new PropField(
    scene,
    Object.fromEntries(
      Object.entries(sceneryModels()).map(([k, m]) => [
        k,
        { ...m, geometry: shapes[k] ?? m.geometry, material: m.sway ? materials.sway : materials.opaque },
      ]),
    ),
    q.propRange,
  );
  const tufts = createGrassTufts(
    scene,
    materials.sway,
    q.grassRadius,
    smooth ? { all: smoothTufts(), flower: smoothFlower } : undefined,
  );
  const lampLights = createLampLights(scene, q.lamps);
  let outskirts = null,
    model = null;
  const cfg = makeConfig(opts.config);
  const chunks = new ChunkMeshes(scene, materials, {
    chunkSize: cfg.chunkSize,
    lodDistance: opts.lodDistance ?? q.lodDistance,
  });
  const post = createPostFX(renderer, scene, camera, { grade: smooth });
  post.setEnabled(q.bloom);
  const dev = createDevMode({
    scene,
    camera,
    dom: renderer.domElement,
    pickTargets: () => model?.pickTargets() ?? chunks.pickTargets(),
  });

  // 转屏、手机地址栏收放都会改变大小；到下一帧开头再改，画布不会闪白
  let resized = false;
  const watcher = new ResizeObserver(() => {
    resized = true;
  });
  watcher.observe(container);
  const applySize = () => {
    resized = false;
    const w = container.clientWidth,
      h = container.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.setSize(w, h);
  };

  // 手机（和要求了 adaptive 的电脑）按实际帧率调清晰度，太慢时最后才关影子
  const usable = LEVELS.filter((l, i) => !i || l.pixelRatio <= window.devicePixelRatio);
  const governor =
    mobile || opts.adaptive
      ? createGovernor({
          level: Math.max(...usable.map((l, i) => (l.pixelRatio <= q.maxPixelRatio ? i : 0))),
          max: usable.length - 1,
          onChange: (i) => {
            renderer.setPixelRatio(usable[i].pixelRatio);
            post.setPixelRatio(usable[i].pixelRatio);
            env.sun.castShadow = usable[i].shadows;
            resized = true;
          },
        })
      : null;
  renderer.shadowMap.autoUpdate = q.shadowEvery === 1;
  let frameNo = 0;

  const clock = new THREE.Clock();
  const frameHooks = new Set();
  let job = null;
  let fps = 60;
  /** 推进并画一帧 */
  const frame = (dt) => {
    if (resized) applySize();
    if (frameNo++ % q.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
    fps = fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
    for (const f of frameHooks) f(dt);
    if (controls.enabled) controls.update();
    env.update(dt, controls.target);
    if (model) model.update(controls.target, camera.position);
    else chunks.updateLod(camera.position);
    const focus = controls.target;
    heightMap.update(camera.position.x, camera.position.z);
    precipitation.update(camera, env);
    props.setHidden('lotus', env.season !== 'summer');
    props.update(focus);
    tufts.update(focus.x, focus.z, {
      flowers: view.flowers ?? (env.season === 'winter' ? 0 : env.season === 'autumn' ? 0.35 : 1),
      cover: env.params.snowCover,
    });
    lampLights.update(dt, focus, env.night);
    outskirts?.update(env, view.sea);
    post.render(env.night);
  };
  renderer.setAnimationLoop(() => {
    const dt = clock.getDelta();
    if (view.world) governor?.sample(dt);
    frame(Math.min(dt, 0.1));
  });

  const view = {
    renderer,
    scene,
    camera,
    controls,
    dev,
    env,
    post,
    chunks,
    materials,
    heightMap,
    props,
    config: cfg,
    governor,
    style: smooth ? 'smooth' : 'voxel',
    quality: q,
    /** 细腻画风的模型；方块画风为 null */
    get model() {
      return model;
    },
    world: null,
    result: null,
    /** campus：并进了校外街区的校园；school：原始的校园数据，重新生成时用它 */
    campus: null,
    school: null,
    /** 当前海况（weather/marine.js 的 marineAt），liveWorld 每隔一会儿更新 */
    sea: null,
    /** 本地动植物记录（scripts/nature.py），只有内置学校有 */
    nature: null,
    /** 地形和海岸（scripts/surroundings.py） */
    surroundings: null,
    /** 野花的多少 0-1；null 时按季节 */
    flowers: null,
    setFlowers(colours, amount) {
      tufts.setFlowers(colours);
      view.flowers = amount;
      tufts.setWorld(view.world);
    },
    /** 沿海岸线取点，没有海时为 null */
    get shore() {
      return outskirts?.shore ?? null;
    },
    /** manifest 指定的出生点（经纬度和朝向），没有就是 null */
    spawn: null,
    get fps() {
      return fps;
    },
    frame,
    onFrame(fn) {
      frameHooks.add(fn);
      return () => frameHooks.delete(fn);
    },
    /**
     * 生成并显示一所学校（含地标）。onProgress(text, fraction)，fraction 是 0~1。
     * signal 取消时结束 Worker 并抛出 AbortError。
     * @param {object} campus
     * @param {{onProgress?:(text:string, fraction?:number)=>void, signal?:AbortSignal}} [opts]
     */
    async load(school, { onProgress, signal } = {}) {
      job?.cancel();
      chunks.clear();
      model?.dispose();
      model = null;
      const t0 = performance.now();
      onProgress?.('加载地标…', 0);
      const file = (kind) => loadSchoolFile(school, kind, { signal });
      const [{ landmarks, warnings, spawn }, surroundings, rawDistrict, rawTrees, nature] = await Promise.all([
        loadLandmarksFor(school, { signal }),
        file('surroundings'),
        file('district'),
        file('trees'),
        file('nature'),
      ]);
      signal?.throwIfAborted();
      const district = expandDistrict(rawDistrict),
        campus = mergeDistrict(school, district),
        trees = decodeTrees(rawTrees);
      if (trees) trees.mix = treeMix(nature?.plants);
      const current = (job = generateWorld({
        campus,
        landmarks,
        surroundings,
        district,
        trees,
        config: cfg,
        style: view.style,
        onProgress: scaleProgress(onProgress, 0.05, 1),
        onRegion: (m) => chunks.addRegion(m),
      }));
      const onAbort = () => current.cancel();
      signal?.addEventListener('abort', onAbort, { once: true });
      let result;
      try {
        result = await current.promise;
      } finally {
        signal?.removeEventListener('abort', onAbort);
        if (job === current) job = null;
      }
      if (smooth) {
        model = createSmoothCampus(scene, env.shared, materials, result.model, {
          simple: q.simpleLight,
          treeRadius: q.treeRadius,
        });
        delete result.model;
      }
      for (const w of [...warnings, ...result.warnings]) console.warn(w);
      for (const lm of result.landmarks) {
        log(
          `[地标] ${lm.name}：锚点 (${lm.anchor.x.toFixed(1)}, ${lm.anchor.z.toFixed(1)})，heading ${lm.heading}°，${lm.blockCount} 块`,
        );
      }
      if (result.cleared.length)
        log(
          `[地标] 清除了 ${result.cleared.length} 栋自动生成的建筑：${result.cleared.map((c) => c.name || c.id).join('、')}`,
        );
      const { bounds } = result;
      const w = bounds.x1 - bounds.x0,
        d = bounds.z1 - bounds.z0;
      const cx = (bounds.x0 + bounds.x1) / 2,
        cz = (bounds.z0 + bounds.z1) / 2;
      controls.target.set(cx, 0, cz);
      camera.position.set(cx - w * 0.15, Math.min(700, Math.max(w, d) * 0.5), cz + Math.min(800, d * 0.6));
      // 太阳和季节按学校所在地的真实日期、时间
      const utcOffset = guessUtcOffset(campus),
        now = new Date();
      env.setPlace({ lat: campus.origin.lat, lon: campus.origin.lon, utcOffset, day: dayOfYear(now, utcOffset) });
      env.setTime(localHours(now, utcOffset));
      outskirts?.dispose();
      outskirts = createOutskirts(scene, materials.opaque, env.shared, {
        surroundings,
        bounds,
        voxelSize: cfg.voxelSize,
        smooth,
        district,
        trees,
        districtMeshes: result.district,
        groundMaterial: materials.drape,
        roads: campus.roads.concat(district?.roads.filter((r) => !r.inside) ?? []),
      });
      delete result.district;
      result.stops = outskirts.stops;
      result.gates = district?.gates ?? [];
      model?.plant(outskirts.trees);
      const items = placeScenery({ campus, world: result.world, result, voxelSize: cfg.voxelSize, surroundings });
      props.setItems(items);
      lampLights.setItems(items);
      tufts.setWorld(result.world);
      heightMap.setWorld(result.world);
      chunks.setWorld(result.world);
      view.world = result.world;
      view.result = result;
      view.campus = campus;
      view.school = school;
      Object.assign(view, { nature, surroundings, spawn: spawn ?? null, flowers: null });
      dev.setContext({ campus, projection: createProjection(campus.origin), result });
      log(
        `[voxel] ${result.stats.chunks} 个区块，${smooth ? `模型 ${model.stats().triangles} 个三角形` : `远景 ${result.stats.faces} 个面`}（体素化 ${result.stats.voxelizeMs} ms，网格 ${result.stats.meshMs} ms，总计 ${Math.round(performance.now() - t0)} ms）`,
      );
      return result;
    },
    dispose() {
      gone = true;
      job?.cancel();
      renderer.setAnimationLoop(null);
      watcher.disconnect();
      dev.dispose();
      chunks.clear();
      model?.dispose();
      outskirts?.dispose();
      props.dispose();
      tufts.dispose();
      lampLights.dispose();
      precipitation.dispose();
      env.dispose();
      heightMap.dispose();
      for (const m of Object.values(materials)) m.dispose();
      post.dispose();
      atlas.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // dispose() 不会关掉 WebGL 上下文，而浏览器同时只允许十几个
      container.replaceChildren();
    },
  };
  return view;
}
