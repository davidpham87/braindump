import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  loadVectorBlob,
  naiveSearchByVector,
  naiveSearchByDoc,
  naiveHybridSearch,
  Gemma2BrowserEmbedder,
} from './vector_search.js';
import { UMAP } from './umap.js';

const DEFAULT_DIM = 256;
const DEFAULT_DTYPE = 'int8';
const FALLBACK_BLOB = { dim: 768, dtype: 'float32' };
const DIMENSIONS = [128, 256, 512, 768];
const DTYPES = ['int8', 'float16', 'float32'];

const CATEGORY_COLORS = {
  cards: '#38bdf8',
  decks: '#f59e0b',
  blog: '#10b981',
  root: '#f472b6',
};

const EDGE_COLOR_GOLD = new THREE.Color('#f59e0b');
const EDGE_COLOR_CYAN = new THREE.Color('#38bdf8');
const EDGE_COLOR_VIOLET = new THREE.Color('#a78bfa');
const EDGE_COLOR_EMERALD = new THREE.Color('#10b981');
const EDGE_COLOR_DIM = new THREE.Color('#1e293b');

const els = {
  canvas: document.getElementById('graph-canvas'),
  statusBanner: document.getElementById('status-banner'),
  statusSpinner: document.getElementById('status-spinner'),
  statusTitle: document.getElementById('status-title'),
  statusDetail: document.getElementById('status-detail'),
  retryLoadBtn: document.getElementById('retry-load-btn'),

  pillConfig: document.getElementById('pill-config'),
  pillGzip: document.getElementById('pill-gzip'),
  pillRaw: document.getElementById('pill-raw'),
  pillDecode: document.getElementById('pill-decode'),
  pillScan: document.getElementById('pill-scan'),
  pillCounts: document.getElementById('pill-counts'),

  toggleControlsBtn: document.getElementById('toggle-controls-btn'),
  toggleInspectorBtn: document.getElementById('toggle-inspector-btn'),
  controlsPanel: document.getElementById('controls-panel'),

  searchForm: document.getElementById('search-form'),
  searchInput: document.getElementById('search-input'),
  searchClearBtn: document.getElementById('search-clear-btn'),
  modeHybridBtn: document.getElementById('mode-hybrid-btn'),
  modeNeuralBtn: document.getElementById('mode-neural-btn'),
  searchMeta: document.getElementById('search-meta'),
  searchResultsWrap: document.getElementById('search-results-wrap'),
  searchResultsList: document.getElementById('search-results-list'),

  loadEmbedderBtn: document.getElementById('load-embedder-btn'),
  embedderDeviceBadge: document.getElementById('embedder-device-badge'),
  embedderProgressWrap: document.getElementById('embedder-progress-wrap'),
  embedderProgressBar: document.getElementById('embedder-progress-bar'),
  embedderProgressText: document.getElementById('embedder-progress-text'),

  dimSwitcher: document.getElementById('dim-switcher'),
  dtypeSwitcher: document.getElementById('dtype-switcher'),
  blobLoadingTag: document.getElementById('blob-loading-tag'),
  blobTelemetryDetail: document.getElementById('blob-telemetry-detail'),

  clusterChips: document.getElementById('cluster-chips'),
  clearClusterBtn: document.getElementById('clear-cluster-btn'),

  layoutSemanticBtn: document.getElementById('layout-semantic-btn'),
  layoutUmapBtn: document.getElementById('layout-umap-btn'),
  layoutForceBtn: document.getElementById('layout-force-btn'),
  umapControls: document.getElementById('umap-controls'),
  umapStatusBadge: document.getElementById('umap-status-badge'),
  umapRerunBtn: document.getElementById('umap-rerun-btn'),
  umapReseedBtn: document.getElementById('umap-reseed-btn'),
  umapSpaceClusteringBtn: document.getElementById('umap-space-clustering-btn'),
  umapSpaceSearchBtn: document.getElementById('umap-space-search-btn'),
  umapDim3dBtn: document.getElementById('umap-dim-3d-btn'),
  umapDim2dBtn: document.getElementById('umap-dim-2d-btn'),
  umapMetricCosineBtn: document.getElementById('umap-metric-cosine-btn'),
  umapMetricEuclideanBtn: document.getElementById('umap-metric-euclidean-btn'),
  umapNeighborsSlider: document.getElementById('umap-neighbors-slider'),
  umapNeighborsVal: document.getElementById('umap-neighbors-val'),
  umapMindistSlider: document.getElementById('umap-mindist-slider'),
  umapMindistVal: document.getElementById('umap-mindist-val'),
  umapSpreadSlider: document.getElementById('umap-spread-slider'),
  umapSpreadVal: document.getElementById('umap-spread-val'),
  umapProgressBar: document.getElementById('umap-progress-bar'),
  umapTelemetry: document.getElementById('umap-telemetry'),

  toggleExistingBtn: document.getElementById('toggle-existing-btn'),
  toggleSemanticBtn: document.getElementById('toggle-semantic-btn'),
  toggleHalosBtn: document.getElementById('toggle-halos-btn'),
  toggleLabelsBtn: document.getElementById('toggle-labels-btn'),
  toggleAutorotateBtn: document.getElementById('toggle-autorotate-btn'),
  resetCameraBtn: document.getElementById('reset-camera-btn'),
  panelBenchmarkBtn: document.getElementById('panel-benchmark-btn'),
  openBenchmarkBtn: document.getElementById('open-benchmark-btn'),

  inspectorPanel: document.getElementById('inspector-panel'),
  closeInspectorBtn: document.getElementById('close-inspector-btn'),
  inspCategory: document.getElementById('insp-category'),
  inspCluster: document.getElementById('insp-cluster'),
  inspTitle: document.getElementById('insp-title'),
  inspOpenLinkSlot: document.getElementById('insp-open-link-slot'),
  inspPathMeta: document.getElementById('insp-path-meta'),
  inspTags: document.getElementById('insp-tags'),
  inspExcerpt: document.getElementById('insp-excerpt'),
  tabMergedBtn: document.getElementById('tab-merged-btn'),
  tabLiveSearchBtn: document.getElementById('tab-live-search-btn'),
  tabMergedPane: document.getElementById('tab-merged-pane'),
  tabLiveSearchPane: document.getElementById('tab-live-search-pane'),
  inspMergedCount: document.getElementById('insp-merged-count'),
  inspMergedList: document.getElementById('insp-merged-list'),
  spaceClusteringBtn: document.getElementById('space-clustering-btn'),
  spaceSearchBtn: document.getElementById('space-search-btn'),
  liveKSlider: document.getElementById('live-k-slider'),
  liveKValue: document.getElementById('live-k-value'),
  liveSearchMeta: document.getElementById('live-search-meta'),
  inspLiveList: document.getElementById('insp-live-list'),

  hoverTooltip: document.getElementById('hover-tooltip'),
  tooltipTitle: document.getElementById('tooltip-title'),
  tooltipCluster: document.getElementById('tooltip-cluster'),
  tooltipCategory: document.getElementById('tooltip-category'),
  tooltipTags: document.getElementById('tooltip-tags'),
  tooltipLinks: document.getElementById('tooltip-links'),

  benchmarkModal: document.getElementById('benchmark-modal'),
  closeBenchmarkBtn: document.getElementById('close-benchmark-btn'),
  benchmarkStatus: document.getElementById('benchmark-status'),
  benchmarkStatusText: document.getElementById('benchmark-status-text'),
  benchmarkReloadBtn: document.getElementById('benchmark-reload-btn'),
  benchmarkContent: document.getElementById('benchmark-content'),
  benchKpiRow: document.getElementById('bench-kpi-row'),
  chartSizeMetric: document.getElementById('chart-size-metric'),
  chartQualityMetric: document.getElementById('chart-quality-metric'),
  chartSizeContainer: document.getElementById('chart-size-container'),
  chartQualityContainer: document.getElementById('chart-quality-container'),
  benchTableWrap: document.getElementById('bench-table-wrap'),
};

const state = {
  activeBlob: null,
  activeDim: DEFAULT_DIM,
  activeDtype: DEFAULT_DTYPE,
  blobLoadToken: 0,
  searchToken: 0,
  searchDebounceId: null,

  docs: [],
  docIndexById: new Map(),
  clusters: [],
  clusterById: new Map(),
  edges: [],
  existingEdges: [],
  semanticEdges: [],
  neighborMap: new Map(),
  degreeByIdx: [],

  selectedIdx: null,
  hoveredIdx: null,
  activeClusterId: null,
  searchMatchSet: null,

  layoutMode: 'semantic',
  forceAlpha: 0,
  forceShellRadius: 8,
  umapConfig: {
    space: 'clustering',
    metric: 'cosine',
    nComponents: 3,
    nNeighbors: 10,
    minDist: 0.15,
    spread: 1.0,
    seed: 42,
  },
  umapWorker: null,
  umapRunToken: 0,
  umapRunning: false,
  umapLastKey: null,
  umapPendingKey: null,
  umapDebounceId: null,
  umapFallbackRafId: null,

  showExisting: true,
  showSemantic: true,
  showHalos: true,
  showLabels: true,
  autoRotate: false,

  searchMode: 'hybrid',
  liveSpace: 'clustering',
  liveK: 8,
  activeInspectorTab: 'merged',

  embedder: null,
  embedderLoading: false,

  benchmarkData: null,
  availableBlobKeys: new Set([
    '128d_int8', '128d_float16',
    '256d_int8', '256d_float16',
    '512d_int8', '512d_float16',
    '768d_int8', '768d_float16', '768d_float32',
  ]),
};

/* ----------------------------- Utility Helpers ----------------------------- */

function formatKB(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatBytesHuman(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function sanitizeUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^(\.\.?\/|\/|https?:\/\/)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function blobUrlFor(dim, dtype) {
  return `blobs/vectors_${dim}d_${dtype}.bin.gz`;
}

function blobKey(dim, dtype) {
  return `${dim}d_${dtype}`;
}

function clearElement(el) {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function makeClusterDot(color) {
  const dot = document.createElement('span');
  dot.className = 'cluster-dot';
  dot.style.backgroundColor = color || '#38bdf8';
  return dot;
}

function showStatus(title, detail, { isError = false, loading = false, showRetry = false } = {}) {
  els.statusTitle.textContent = title;
  els.statusDetail.textContent = detail;
  els.statusBanner.classList.toggle('is-error', isError);
  els.statusSpinner.classList.toggle('hidden', !loading);
  els.retryLoadBtn.classList.toggle('hidden', !showRetry);
  els.statusBanner.classList.remove('hidden');
}

function hideStatus() {
  els.statusBanner.classList.add('hidden');
}

/* ----------------------------- Three.js Scene ------------------------------ */

const sceneCtx = {
  ready: false,
  renderer: null,
  scene: null,
  camera: null,
  controls: null,
  starField: null,
  graphGroup: null,
  nodesGroup: null,
  edgesGroup: null,
  halosGroup: null,
  labelsGroup: null,

  geometries: null,
  glowTexture: null,

  nodeRecords: [],
  nodeMeshes: [],
  existingLines: null,
  semanticLines: null,
  activeEdgeLines: null,
  activeEdgeMaxSegs: 0,
  haloRecords: [],

  flyAnim: null,
  raycaster: new THREE.Raycaster(),
  pointerNdc: new THREE.Vector2(),
  pointerDownPos: null,
  lastPointerClient: { x: 0, y: 0 },
  lastFrameMs: performance.now(),
};

function createRadialTexture(stops) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createClusterLabelTexture(cluster) {
  const w = 512;
  const h = 104;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, w, h);

  const labelText = String(cluster.label || `Cluster ${cluster.id}`);
  const countText = `${cluster.count ?? 0}`;
  const accent = cluster.color || '#38bdf8';

  ctx.font = '600 26px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
  const labelWidth = ctx.measureText(labelText).width;
  ctx.font = '500 22px "JetBrains Mono", monospace';
  const countWidth = ctx.measureText(countText).width;

  const pillW = Math.min(w - 16, Math.max(180, labelWidth + countWidth + 86));
  const pillH = 62;
  const x = (w - pillW) / 2;
  const y = (h - pillH) / 2;
  const r = pillH / 2;

  ctx.beginPath();
  ctx.roundRect(x, y, pillW, pillH, r);
  ctx.fillStyle = 'rgba(7, 11, 20, 0.80)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.72;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Color dot
  ctx.beginPath();
  ctx.arc(x + 28, h / 2, 8, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();

  // Label text
  ctx.font = '600 25px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillStyle = '#f1f5f9';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const maxLabelW = pillW - countWidth - 82;
  ctx.fillText(labelText, x + 46, h / 2 + 1, maxLabelW);

  // Count pill
  ctx.font = '500 21px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText(countText, x + pillW - 22, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function initThreeScene() {
  try {
    const renderer = new THREE.WebGLRenderer({
      canvas: els.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070b14');
    scene.fog = new THREE.FogExp2('#070b14', 0.0135);

    const camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.1,
      240
    );
    camera.position.set(18.5, 12.0, 25.0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.minDistance = 2.6;
    controls.maxDistance = 62;
    controls.autoRotate = state.autoRotate;
    controls.autoRotateSpeed = 0.55;
    controls.addEventListener('start', () => {
      sceneCtx.flyAnim = null;
    });

    // Observatory Lighting
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.7));
    scene.add(new THREE.HemisphereLight(0x93c5fd, 0x0b1222, 0.72));

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
    keyLight.position.set(18, 28, 22);
    scene.add(keyLight);

    const cyanFill = new THREE.PointLight(0x38bdf8, 1.4, 70);
    cyanFill.position.set(-20, -10, 18);
    scene.add(cyanFill);

    const goldFill = new THREE.PointLight(0xf59e0b, 0.85, 60);
    goldFill.position.set(16, -16, -18);
    scene.add(goldFill);

    // Subtle deep-space starfield
    const starTex = createRadialTexture([
      [0, 'rgba(255,255,255,1)'],
      [0.35, 'rgba(226,232,240,0.6)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    const starCount = 1100;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    const starPalette = [
      new THREE.Color('#e2e8f0'),
      new THREE.Color('#93c5fd'),
      new THREE.Color('#bae6fd'),
      new THREE.Color('#fde68a'),
    ];
    for (let i = 0; i < starCount; i++) {
      const r = 36 + Math.random() * 82;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      starPos[i * 3 + 2] = r * Math.cos(phi);
      const c = starPalette[i % starPalette.length];
      const dim = 0.45 + Math.random() * 0.55;
      starCol[i * 3] = c.r * dim;
      starCol[i * 3 + 1] = c.g * dim;
      starCol[i * 3 + 2] = c.b * dim;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.46,
      map: starTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    const graphGroup = new THREE.Group();
    const halosGroup = new THREE.Group();
    const edgesGroup = new THREE.Group();
    const nodesGroup = new THREE.Group();
    const labelsGroup = new THREE.Group();
    graphGroup.add(halosGroup, edgesGroup, nodesGroup, labelsGroup);
    scene.add(graphGroup);

    sceneCtx.renderer = renderer;
    sceneCtx.scene = scene;
    sceneCtx.camera = camera;
    sceneCtx.controls = controls;
    sceneCtx.starField = starField;
    sceneCtx.graphGroup = graphGroup;
    sceneCtx.halosGroup = halosGroup;
    sceneCtx.edgesGroup = edgesGroup;
    sceneCtx.nodesGroup = nodesGroup;
    sceneCtx.labelsGroup = labelsGroup;

    sceneCtx.geometries = {
      cards: new THREE.SphereGeometry(1, 24, 18),
      decks: new THREE.OctahedronGeometry(1.18, 0),
      blog: new THREE.IcosahedronGeometry(1.14, 0),
      root: new THREE.TorusKnotGeometry(0.75, 0.25, 64, 10),
      halo: new THREE.SphereGeometry(1, 28, 20),
    };
    sceneCtx.glowTexture = createRadialTexture([
      [0, 'rgba(255,255,255,0.95)'],
      [0.25, 'rgba(255,255,255,0.45)'],
      [0.65, 'rgba(255,255,255,0.08)'],
      [1, 'rgba(255,255,255,0)'],
    ]);

    sceneCtx.ready = true;
    setupCanvasPointerEvents();
    window.addEventListener('resize', handleResize);
    animate();
  } catch (err) {
    console.error('WebGL initialization failed:', err);
    showStatus(
      'WebGL 3D Context Unavailable',
      'Your browser could not create a 3D WebGL context. Search, Inspector, and Benchmark controls remain usable.',
      { isError: true }
    );
  }
}

function handleResize() {
  if (!sceneCtx.ready) return;
  const w = window.innerWidth;
  const h = Math.max(window.innerHeight, 1);
  sceneCtx.camera.aspect = w / h;
  sceneCtx.camera.updateProjectionMatrix();
  sceneCtx.renderer.setSize(w, h);
}

function disposeObjectTree(obj) {
  if (obj.children && obj.children.length > 0) {
    while (obj.children.length > 0) {
      const sub = obj.children[0];
      obj.remove(sub);
      disposeObjectTree(sub);
    }
  }
  if (obj.material) {
    if (obj.material.map && obj.material.map !== sceneCtx.glowTexture) {
      obj.material.map.dispose();
    }
    obj.material.dispose();
  }
  if (obj.userData && obj.userData.disposeGeo && obj.geometry) {
    obj.geometry.dispose();
  }
}

function disposeGroupChildren(group) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObjectTree(child);
  }
}

function buildGraphDataStructures(meta) {
  const docs = Array.isArray(meta?.docs) ? meta.docs : [];
  const clusters = Array.isArray(meta?.clusters) ? meta.clusters : [];

  state.docs = docs;
  state.docIndexById = new Map();
  docs.forEach((doc, idx) => {
    state.docIndexById.set(doc.id, idx);
  });

  state.clusters = clusters;
  state.clusterById = new Map();
  clusters.forEach((c) => {
    state.clusterById.set(c.id, c);
  });

  const edgeMap = new Map();
  const neighborMap = new Map();
  const degreeByIdx = new Array(docs.length).fill(0);

  const ensureNeighbor = (u, v) => {
    if (!neighborMap.has(u)) neighborMap.set(u, new Map());
    if (!neighborMap.get(u).has(v)) {
      neighborMap.get(u).set(v, { hasExisting: false, hasSemantic: false, semanticScore: 0 });
    }
    return neighborMap.get(u).get(v);
  };

  const upsertEdge = (idxA, idxB, { existing = false, semantic = false, score = 0 }) => {
    if (idxA === idxB || idxA < 0 || idxB < 0 || idxA >= docs.length || idxB >= docs.length) return;
    const min = Math.min(idxA, idxB);
    const max = Math.max(idxA, idxB);
    const key = `${min}:${max}`;
    let edge = edgeMap.get(key);
    if (!edge) {
      edge = { a: min, b: max, hasExisting: false, hasSemantic: false, semanticScore: 0 };
      edgeMap.set(key, edge);
    }
    if (existing) edge.hasExisting = true;
    if (semantic) {
      edge.hasSemantic = true;
      edge.semanticScore = Math.max(edge.semanticScore, score || 0);
    }

    const nAB = ensureNeighbor(idxA, idxB);
    const nBA = ensureNeighbor(idxB, idxA);
    if (existing) {
      nAB.hasExisting = true;
      nBA.hasExisting = true;
    }
    if (semantic) {
      nAB.hasSemantic = true;
      nBA.hasSemantic = true;
      nAB.semanticScore = Math.max(nAB.semanticScore, score || 0);
      nBA.semanticScore = Math.max(nBA.semanticScore, score || 0);
    }
  };

  docs.forEach((doc, idx) => {
    const existing = Array.isArray(doc.existing_links) ? doc.existing_links : [];
    for (const targetId of existing) {
      const targetIdx = state.docIndexById.get(targetId);
      if (targetIdx !== undefined) {
        upsertEdge(idx, targetIdx, { existing: true });
      }
    }
    const sem = Array.isArray(doc.semantic_top5) ? doc.semantic_top5 : [];
    for (const entry of sem) {
      const targetId = Array.isArray(entry) ? entry[0] : entry?.id;
      const score = Array.isArray(entry) ? entry[1] : entry?.score;
      const targetIdx = state.docIndexById.get(targetId);
      if (targetIdx !== undefined) {
        upsertEdge(idx, targetIdx, { semantic: true, score: Number(score) || 0 });
      }
    }
  });

  const edges = Array.from(edgeMap.values());
  for (let i = 0; i < docs.length; i++) {
    degreeByIdx[i] = neighborMap.has(i) ? neighborMap.get(i).size : 0;
  }

  state.edges = edges;
  state.existingEdges = edges.filter((e) => e.hasExisting);
  state.semanticEdges = edges.filter((e) => e.hasSemantic);
  state.neighborMap = neighborMap;
  state.degreeByIdx = degreeByIdx;
}

function buildSceneGraph() {
  if (!sceneCtx.ready) return;

  disposeGroupChildren(sceneCtx.nodesGroup);
  disposeGroupChildren(sceneCtx.edgesGroup);
  disposeGroupChildren(sceneCtx.halosGroup);
  disposeGroupChildren(sceneCtx.labelsGroup);

  sceneCtx.nodeRecords = [];
  sceneCtx.nodeMeshes = [];
  sceneCtx.haloRecords = [];

  const docs = state.docs;
  const n = docs.length;
  if (n === 0) return;

  // Build Node Meshes + Glow Sprites
  for (let i = 0; i < n; i++) {
    const doc = docs[i];
    const cluster = state.clusterById.get(doc.cluster);
    const colorHex = cluster?.color || CATEGORY_COLORS[doc.category] || '#38bdf8';
    const color = new THREE.Color(colorHex);

    const geo = sceneCtx.geometries[doc.category] || sceneCtx.geometries.cards;
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color.clone(),
      emissiveIntensity: 0.28,
      roughness: 0.34,
      metalness: 0.16,
      transparent: true,
      opacity: 0.96,
    });

    const mesh = new THREE.Mesh(geo, mat);
    const degree = state.degreeByIdx[i] || 0;
    const baseScale = 0.25 + Math.min(degree, 18) * 0.022 + (doc.category === 'root' ? 0.09 : 0);

    const p = Array.isArray(doc.pos3d) && doc.pos3d.length === 3
      ? doc.pos3d
      : [
          Math.cos(i * 2.4) * 6,
          ((i / Math.max(n - 1, 1)) - 0.5) * 10,
          Math.sin(i * 2.4) * 6,
        ];
    const semanticPos = new THREE.Vector3(Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0);
    const currentPos = semanticPos.clone();

    mesh.position.copy(currentPos);
    mesh.scale.setScalar(baseScale);
    mesh.userData.docIdx = i;

    const glowMat = new THREE.SpriteMaterial({
      map: sceneCtx.glowTexture,
      color: color.clone(),
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.scale.set(3.8, 3.8, 1);
    mesh.add(glowSprite);

    sceneCtx.nodesGroup.add(mesh);
    sceneCtx.nodeMeshes.push(mesh);
    sceneCtx.nodeRecords.push({
      idx: i,
      doc,
      mesh,
      material: mat,
      glowSprite,
      glowMat,
      baseColor: color,
      baseScale,
      currentScale: baseScale,
      targetScale: baseScale,
      semanticPos,
      umapPos: semanticPos.clone(),
      forcePos: semanticPos.clone(),
      forceVel: new THREE.Vector3(),
      currentPos,
    });
  }

  // Build Dual Static Edge Layers (Existing Gold + Semantic Cyan/Violet)
  const makeEdgeLayer = (edgeList, name) => {
    const segCount = edgeList.length;
    const positions = new Float32Array(segCount * 6);
    const colors = new Float32Array(segCount * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: name === 'existing' ? 0.34 : 0.25,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.name = name;
    lines.userData.disposeGeo = true;
    lines.frustumCulled = false;
    sceneCtx.edgesGroup.add(lines);
    return lines;
  };

  sceneCtx.existingLines = makeEdgeLayer(state.existingEdges, 'existing');
  sceneCtx.semanticLines = makeEdgeLayer(state.semanticEdges, 'semantic');

  // Preallocated Active Highlight Edge Layer (Gold / Cyan / Emerald)
  const maxActive = Math.max(state.edges.length, 1);
  const activePos = new Float32Array(maxActive * 6);
  const activeCol = new Float32Array(maxActive * 6);
  const activeGeo = new THREE.BufferGeometry();
  activeGeo.setAttribute('position', new THREE.BufferAttribute(activePos, 3));
  activeGeo.setAttribute('color', new THREE.BufferAttribute(activeCol, 3));
  activeGeo.setDrawRange(0, 0);
  const activeMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const activeLines = new THREE.LineSegments(activeGeo, activeMat);
  activeLines.userData.disposeGeo = true;
  activeLines.frustumCulled = false;
  activeLines.renderOrder = 10;
  sceneCtx.edgesGroup.add(activeLines);
  sceneCtx.activeEdgeLines = activeLines;
  sceneCtx.activeEdgeMaxSegs = maxActive;

  // Build Cluster Halos & Floating 3D Centroid Labels
  for (const cluster of state.clusters) {
    const memberIndices = [];
    for (let i = 0; i < n; i++) {
      if (docs[i].cluster === cluster.id) memberIndices.push(i);
    }
    if (memberIndices.length === 0) continue;

    const cColor = new THREE.Color(cluster.color || '#38bdf8');
    const haloMat = new THREE.MeshBasicMaterial({
      color: cColor,
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const haloMesh = new THREE.Mesh(sceneCtx.geometries.halo, haloMat);
    haloMesh.renderOrder = 1;
    sceneCtx.halosGroup.add(haloMesh);

    const labelTex = createClusterLabelTexture(cluster);
    const labelMat = new THREE.SpriteMaterial({
      map: labelTex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      opacity: 0.92,
    });
    const labelSprite = new THREE.Sprite(labelMat);
    labelSprite.scale.set(6.4, 1.32, 1);
    labelSprite.renderOrder = 25;
    sceneCtx.labelsGroup.add(labelSprite);

    sceneCtx.haloRecords.push({
      cluster,
      memberIndices,
      haloMesh,
      haloMat,
      labelSprite,
      labelMat,
    });
  }

  updateEdgePositions();
  updateClusterHalosAndLabels();
  refreshVisualState();
}

function updateEdgePositions() {
  if (!sceneCtx.ready) return;
  const nodes = sceneCtx.nodeRecords;

  const syncLayer = (lines, edgeList) => {
    if (!lines) return;
    const posAttr = lines.geometry.getAttribute('position');
    const arr = posAttr.array;
    for (let i = 0; i < edgeList.length; i++) {
      const e = edgeList[i];
      const pa = nodes[e.a].currentPos;
      const pb = nodes[e.b].currentPos;
      const offset = i * 6;
      arr[offset] = pa.x;
      arr[offset + 1] = pa.y;
      arr[offset + 2] = pa.z;
      arr[offset + 3] = pb.x;
      arr[offset + 4] = pb.y;
      arr[offset + 5] = pb.z;
    }
    posAttr.needsUpdate = true;
  };

  syncLayer(sceneCtx.existingLines, state.existingEdges);
  syncLayer(sceneCtx.semanticLines, state.semanticEdges);
  updateActiveHighlightEdges();
}

function updateClusterHalosAndLabels() {
  if (!sceneCtx.ready) return;
  const nodes = sceneCtx.nodeRecords;
  const centroid = new THREE.Vector3();

  for (const rec of sceneCtx.haloRecords) {
    centroid.set(0, 0, 0);
    for (const idx of rec.memberIndices) {
      centroid.add(nodes[idx].currentPos);
    }
    centroid.divideScalar(rec.memberIndices.length);

    let maxDist = 0;
    for (const idx of rec.memberIndices) {
      const d = centroid.distanceTo(nodes[idx].currentPos);
      if (d > maxDist) maxDist = d;
    }
    const radius = Math.max(1.6, maxDist + 1.15);
    rec.haloMesh.position.copy(centroid);
    rec.haloMesh.scale.setScalar(radius);

    rec.labelSprite.position.set(centroid.x, centroid.y + Math.min(radius * 0.62, 2.3) + 0.55, centroid.z);
  }
}

function updateActiveHighlightEdges() {
  if (!sceneCtx.ready || !sceneCtx.activeEdgeLines) return;
  const focusIdx = state.selectedIdx !== null ? state.selectedIdx : state.hoveredIdx;
  const geo = sceneCtx.activeEdgeLines.geometry;

  if (focusIdx === null || (!state.showExisting && !state.showSemantic)) {
    geo.setDrawRange(0, 0);
    return;
  }

  const nodes = sceneCtx.nodeRecords;
  const posAttr = geo.getAttribute('position');
  const colAttr = geo.getAttribute('color');
  const posArr = posAttr.array;
  const colArr = colAttr.array;
  const neighbors = state.neighborMap.get(focusIdx);

  if (!neighbors || neighbors.size === 0) {
    geo.setDrawRange(0, 0);
    return;
  }

  const pA = nodes[focusIdx].currentPos;
  let segIdx = 0;

  for (const [nIdx, info] of neighbors.entries()) {
    const visibleByToggle =
      (info.hasExisting && state.showExisting) || (info.hasSemantic && state.showSemantic);
    if (!visibleByToggle) continue;
    if (segIdx >= sceneCtx.activeEdgeMaxSegs) break;

    const pB = nodes[nIdx].currentPos;
    let color = EDGE_COLOR_CYAN;
    if (info.hasExisting && info.hasSemantic) {
      color = EDGE_COLOR_EMERALD;
    } else if (info.hasExisting) {
      color = EDGE_COLOR_GOLD;
    }

    const offset = segIdx * 6;
    posArr[offset] = pA.x;
    posArr[offset + 1] = pA.y;
    posArr[offset + 2] = pA.z;
    posArr[offset + 3] = pB.x;
    posArr[offset + 4] = pB.y;
    posArr[offset + 5] = pB.z;

    colArr[offset] = color.r;
    colArr[offset + 1] = color.g;
    colArr[offset + 2] = color.b;
    colArr[offset + 3] = color.r;
    colArr[offset + 4] = color.g;
    colArr[offset + 5] = color.b;
    segIdx++;
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  geo.setDrawRange(0, segIdx * 2);
}

function refreshVisualState() {
  if (!sceneCtx.ready) return;

  const focusIdx = state.selectedIdx !== null ? state.selectedIdx : state.hoveredIdx;
  const focusNeighbors = focusIdx !== null ? state.neighborMap.get(focusIdx) : null;
  const clusterFilter = state.activeClusterId;
  const searchSet = state.searchMatchSet;

  // Nodes appearance
  for (const rec of sceneCtx.nodeRecords) {
    let highlightLevel = 'normal'; // 'selected' | 'neighbor' | 'match' | 'normal' | 'dim'

    if (focusIdx !== null) {
      if (rec.idx === focusIdx) {
        highlightLevel = 'selected';
      } else if (focusNeighbors && focusNeighbors.has(rec.idx)) {
        const info = focusNeighbors.get(rec.idx);
        const visibleByToggle =
          (info.hasExisting && state.showExisting) ||
          (info.hasSemantic && state.showSemantic) ||
          (!state.showExisting && !state.showSemantic);
        highlightLevel = visibleByToggle ? 'neighbor' : 'dim';
      } else {
        highlightLevel = 'dim';
      }
    } else if (clusterFilter !== null) {
      highlightLevel = rec.doc.cluster === clusterFilter ? 'match' : 'dim';
    } else if (searchSet !== null) {
      highlightLevel = searchSet.has(rec.idx) ? 'match' : 'dim';
    }

    if (highlightLevel === 'selected') {
      rec.targetScale = rec.baseScale * 1.44;
      rec.material.opacity = 1.0;
      rec.material.emissiveIntensity = 0.78;
      rec.glowMat.opacity = 0.92;
    } else if (highlightLevel === 'neighbor') {
      rec.targetScale = rec.baseScale * 1.18;
      rec.material.opacity = 0.98;
      rec.material.emissiveIntensity = 0.48;
      rec.glowMat.opacity = 0.65;
    } else if (highlightLevel === 'match') {
      rec.targetScale = rec.baseScale * 1.2;
      rec.material.opacity = 0.98;
      rec.material.emissiveIntensity = 0.52;
      rec.glowMat.opacity = 0.68;
    } else if (highlightLevel === 'dim') {
      rec.targetScale = rec.baseScale * 0.84;
      rec.material.opacity = 0.16;
      rec.material.emissiveIntensity = 0.04;
      rec.glowMat.opacity = 0.05;
    } else {
      rec.targetScale = rec.baseScale;
      rec.material.opacity = 0.95;
      rec.material.emissiveIntensity = 0.28;
      rec.glowMat.opacity = 0.4;
    }
  }

  // Static Edge Layers visibility and dimming
  if (sceneCtx.existingLines) {
    sceneCtx.existingLines.visible = state.showExisting;
    const colAttr = sceneCtx.existingLines.geometry.getAttribute('color');
    const colArr = colAttr.array;
    const isDimmedGlobal = focusIdx !== null;
    sceneCtx.existingLines.material.opacity = isDimmedGlobal ? 0.11 : 0.34;

    for (let i = 0; i < state.existingEdges.length; i++) {
      const e = state.existingEdges[i];
      let c = EDGE_COLOR_GOLD;
      let mult = 1.0;
      if (isDimmedGlobal) {
        c = EDGE_COLOR_DIM;
        mult = 0.5;
      } else if (clusterFilter !== null) {
        const aIn = state.docs[e.a].cluster === clusterFilter;
        const bIn = state.docs[e.b].cluster === clusterFilter;
        mult = aIn && bIn ? 1.1 : (aIn || bIn ? 0.42 : 0.08);
      }
      const off = i * 6;
      colArr[off] = c.r * mult;
      colArr[off + 1] = c.g * mult;
      colArr[off + 2] = c.b * mult;
      colArr[off + 3] = c.r * mult;
      colArr[off + 4] = c.g * mult;
      colArr[off + 5] = c.b * mult;
    }
    colAttr.needsUpdate = true;
  }

  if (sceneCtx.semanticLines) {
    sceneCtx.semanticLines.visible = state.showSemantic;
    const colAttr = sceneCtx.semanticLines.geometry.getAttribute('color');
    const colArr = colAttr.array;
    const isDimmedGlobal = focusIdx !== null;
    sceneCtx.semanticLines.material.opacity = isDimmedGlobal ? 0.09 : 0.26;

    for (let i = 0; i < state.semanticEdges.length; i++) {
      const e = state.semanticEdges[i];
      let cA = EDGE_COLOR_CYAN;
      let cB = EDGE_COLOR_VIOLET;
      let mult = 1.0;
      if (isDimmedGlobal) {
        cA = EDGE_COLOR_DIM;
        cB = EDGE_COLOR_DIM;
        mult = 0.45;
      } else if (clusterFilter !== null) {
        const aIn = state.docs[e.a].cluster === clusterFilter;
        const bIn = state.docs[e.b].cluster === clusterFilter;
        mult = aIn && bIn ? 1.1 : (aIn || bIn ? 0.42 : 0.08);
      }
      const off = i * 6;
      colArr[off] = cA.r * mult;
      colArr[off + 1] = cA.g * mult;
      colArr[off + 2] = cA.b * mult;
      colArr[off + 3] = cB.r * mult;
      colArr[off + 4] = cB.g * mult;
      colArr[off + 5] = cB.b * mult;
    }
    colAttr.needsUpdate = true;
  }

  updateActiveHighlightEdges();

  // Halos & Labels visibility
  sceneCtx.halosGroup.visible = state.showHalos;
  sceneCtx.labelsGroup.visible = state.showLabels;
  for (const rec of sceneCtx.haloRecords) {
    const active = clusterFilter === null || rec.cluster.id === clusterFilter;
    rec.haloMat.opacity = active ? (clusterFilter !== null ? 0.095 : 0.055) : 0.012;
    rec.labelMat.opacity = active ? 0.94 : 0.22;
  }
}

function stepForceSimulation() {
  const nodes = sceneCtx.nodeRecords;
  const n = nodes.length;
  if (n === 0 || state.forceAlpha <= 0.002) return;

  const alpha = state.forceAlpha;
  const forces = Array.from({ length: n }, () => new THREE.Vector3());
  const delta = new THREE.Vector3();

  // Pairwise repulsion
  for (let i = 0; i < n; i++) {
    const pi = nodes[i].forcePos;
    for (let j = i + 1; j < n; j++) {
      delta.subVectors(pi, nodes[j].forcePos);
      const distSq = delta.lengthSq() + 0.35;
      const mag = Math.min(2.4, (3.6 * alpha) / distSq);
      delta.normalize().multiplyScalar(mag);
      forces[i].add(delta);
      forces[j].sub(delta);
    }
  }

  // Spring attraction across existing + semantic links
  for (const e of state.edges) {
    const pa = nodes[e.a].forcePos;
    const pb = nodes[e.b].forcePos;
    delta.subVectors(pb, pa);
    const dist = delta.length() || 0.001;
    const rest = e.hasExisting && e.hasSemantic ? 2.1 : (e.hasExisting ? 2.8 : 3.2);
    const k = e.hasExisting && e.hasSemantic ? 0.075 : (e.hasExisting ? 0.052 : 0.036);
    const pull = (dist - rest) * k * alpha;
    delta.multiplyScalar(pull / dist);
    forces[e.a].add(delta);
    forces[e.b].sub(delta);
  }

  // Spherical shell constraint + integration
  const shellRadius = state.forceShellRadius;
  const invShellSq = 1 / (shellRadius * shellRadius);
  for (let i = 0; i < n; i++) {
    const rec = nodes[i];
    const radius = rec.forcePos.length() || 0.001;
    forces[i].addScaledVector(rec.forcePos, ((shellRadius - radius) * 0.06 * alpha) / radius);
    rec.forceVel.add(forces[i]).multiplyScalar(0.82);
    if (rec.forceVel.lengthSq() > 0.25) {
      rec.forceVel.setLength(0.5);
    }
    rec.forcePos.add(rec.forceVel);
    rec.forcePos.setLength(shellRadius);
    rec.forceVel.addScaledVector(rec.forcePos, -rec.forceVel.dot(rec.forcePos) * invShellSq);
  }

  state.forceAlpha *= 0.991;
}

function flyCameraToNode(docIdx) {
  if (!sceneCtx.ready || docIdx === null || !sceneCtx.nodeRecords[docIdx]) return;
  const targetPos = sceneCtx.nodeRecords[docIdx].currentPos.clone();
  const dir = new THREE.Vector3().subVectors(sceneCtx.camera.position, sceneCtx.controls.target);
  if (dir.lengthSq() < 0.01) {
    dir.set(0.6, 0.35, 0.8);
  }
  dir.normalize();
  const desiredCamPos = targetPos.clone().addScaledVector(dir, 6.8);
  desiredCamPos.y = Math.max(desiredCamPos.y, targetPos.y + 0.8);

  sceneCtx.flyAnim = {
    startTime: performance.now(),
    duration: 650,
    fromCam: sceneCtx.camera.position.clone(),
    toCam: desiredCamPos,
    fromTarget: sceneCtx.controls.target.clone(),
    toTarget: targetPos,
  };
}

function resetCamera() {
  if (!sceneCtx.ready) return;
  sceneCtx.flyAnim = {
    startTime: performance.now(),
    duration: 680,
    fromCam: sceneCtx.camera.position.clone(),
    toCam: new THREE.Vector3(18.5, 12.0, 25.0),
    fromTarget: sceneCtx.controls.target.clone(),
    toTarget: new THREE.Vector3(0, 0, 0),
  };
}

function animate() {
  requestAnimationFrame(animate);
  if (!sceneCtx.ready) return;

  const now = performance.now();
  const dt = Math.min((now - sceneCtx.lastFrameMs) / 1000, 0.05);
  sceneCtx.lastFrameMs = now;

  if (sceneCtx.starField) {
    sceneCtx.starField.rotation.y += dt * 0.008;
  }

  if (state.layoutMode === 'force' && state.forceAlpha > 0.002) {
    stepForceSimulation();
  }

  let anyNodeMoved = false;
  const posLerp = 1 - Math.exp(-8.5 * dt);
  const scaleLerp = 1 - Math.exp(-12 * dt);

  for (const rec of sceneCtx.nodeRecords) {
    const target =
      state.layoutMode === 'force'
        ? rec.forcePos
        : (state.layoutMode === 'umap' ? (rec.umapPos || rec.semanticPos) : rec.semanticPos);
    if (rec.currentPos.distanceToSquared(target) > 1e-6) {
      rec.currentPos.lerp(target, posLerp);
      rec.mesh.position.copy(rec.currentPos);
      anyNodeMoved = true;
    }
    if (Math.abs(rec.currentScale - rec.targetScale) > 1e-4) {
      rec.currentScale += (rec.targetScale - rec.currentScale) * scaleLerp;
      rec.mesh.scale.setScalar(rec.currentScale);
    }
  }

  if (anyNodeMoved) {
    updateEdgePositions();
    updateClusterHalosAndLabels();
  }

  // Camera Fly-To Animation
  if (sceneCtx.flyAnim) {
    const elapsed = performance.now() - sceneCtx.flyAnim.startTime;
    const rawT = Math.min(1, elapsed / sceneCtx.flyAnim.duration);
    const ease = 1 - Math.pow(1 - rawT, 3);
    sceneCtx.camera.position.lerpVectors(sceneCtx.flyAnim.fromCam, sceneCtx.flyAnim.toCam, ease);
    sceneCtx.controls.target.lerpVectors(sceneCtx.flyAnim.fromTarget, sceneCtx.flyAnim.toTarget, ease);
    if (rawT >= 1) {
      sceneCtx.flyAnim = null;
    }
  }

  sceneCtx.controls.autoRotate = state.autoRotate && sceneCtx.flyAnim === null;
  sceneCtx.controls.update();
  sceneCtx.renderer.render(sceneCtx.scene, sceneCtx.camera);
}

/* ------------------------ Raycast Hover & Selection ------------------------ */

function setupCanvasPointerEvents() {
  const canvas = sceneCtx.renderer.domElement;

  canvas.addEventListener('pointerdown', (e) => {
    sceneCtx.pointerDownPos = { x: e.clientX, y: e.clientY };
  });

  canvas.addEventListener('pointerleave', () => {
    setHoveredNode(null);
  });

  canvas.addEventListener('pointermove', (e) => {
    sceneCtx.lastPointerClient = { x: e.clientX, y: e.clientY };
    if (sceneCtx.pointerDownPos) {
      const moved = Math.hypot(
        e.clientX - sceneCtx.pointerDownPos.x,
        e.clientY - sceneCtx.pointerDownPos.y
      );
      if (moved > 5) {
        setHoveredNode(null);
        return;
      }
    }
    const hitIdx = pickNodeAt(e.clientX, e.clientY);
    setHoveredNode(hitIdx, e.clientX, e.clientY);
  });

  canvas.addEventListener('pointerup', (e) => {
    const down = sceneCtx.pointerDownPos;
    sceneCtx.pointerDownPos = null;
    if (!down) return;
    const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (dist > 5) return; // Dragged orbit, not a click

    const hitIdx = pickNodeAt(e.clientX, e.clientY);
    if (hitIdx !== null) {
      selectDocByIndex(hitIdx, { fly: true });
    } else {
      clearSelection();
    }
  });
}

function pickNodeAt(clientX, clientY) {
  if (!sceneCtx.ready || sceneCtx.nodeMeshes.length === 0) return null;
  const rect = sceneCtx.renderer.domElement.getBoundingClientRect();
  sceneCtx.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  sceneCtx.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  sceneCtx.raycaster.setFromCamera(sceneCtx.pointerNdc, sceneCtx.camera);
  const hits = sceneCtx.raycaster.intersectObjects(sceneCtx.nodeMeshes, false);
  if (hits.length > 0 && hits[0].object.userData.docIdx !== undefined) {
    return hits[0].object.userData.docIdx;
  }
  return null;
}

function setHoveredNode(docIdx, clientX = 0, clientY = 0) {
  if (sceneCtx.ready) {
    sceneCtx.renderer.domElement.style.cursor = docIdx !== null ? 'pointer' : 'grab';
  }
  if (docIdx === state.hoveredIdx) {
    if (docIdx !== null) positionTooltip(clientX, clientY);
    return;
  }
  state.hoveredIdx = docIdx;
  refreshVisualState();

  if (docIdx === null || !state.docs[docIdx]) {
    els.hoverTooltip.classList.add('hidden');
    return;
  }

  const doc = state.docs[docIdx];
  const cluster = state.clusterById.get(doc.cluster);
  els.tooltipTitle.textContent = doc.title || doc.rel_path;

  clearElement(els.tooltipCluster);
  els.tooltipCluster.appendChild(makeClusterDot(cluster?.color));
  els.tooltipCluster.appendChild(document.createTextNode(cluster?.label || `Cluster ${doc.cluster}`));

  els.tooltipCategory.textContent = doc.category || 'note';

  clearElement(els.tooltipTags);
  const tags = Array.isArray(doc.tags) ? doc.tags.slice(0, 5) : [];
  for (const t of tags) {
    const span = document.createElement('span');
    span.className = 'tag-pill';
    span.textContent = `#${t}`;
    els.tooltipTags.appendChild(span);
  }
  els.tooltipTags.classList.toggle('hidden', tags.length === 0);

  const existingCount = Array.isArray(doc.existing_links) ? doc.existing_links.length : 0;
  const semCount = Array.isArray(doc.semantic_top5) ? doc.semantic_top5.length : 0;
  els.tooltipLinks.textContent = `${existingCount} existing · ${semCount} semantic top-5`;

  els.hoverTooltip.classList.remove('hidden');
  positionTooltip(clientX, clientY);
}

function positionTooltip(clientX, clientY) {
  const pad = 16;
  const w = els.hoverTooltip.offsetWidth || 260;
  const h = els.hoverTooltip.offsetHeight || 110;
  const x = Math.min(window.innerWidth - w - pad, clientX + 16);
  const y = Math.min(window.innerHeight - h - pad, clientY + 16);
  els.hoverTooltip.style.left = `${Math.max(pad, x)}px`;
  els.hoverTooltip.style.top = `${Math.max(pad, y)}px`;
}

/* ----------------------------- Blob Loading -------------------------------- */

async function loadAndActivateBlob(dim, dtype, { allowFallback = false } = {}) {
  const token = ++state.blobLoadToken;
  const url = blobUrlFor(dim, dtype);
  els.blobLoadingTag.classList.remove('hidden');

  if (!state.activeBlob) {
    showStatus(
      'Loading Vector Observatory…',
      `Fetching ${url}`,
      { loading: true }
    );
  }

  try {
    const blob = await loadVectorBlob(url);
    if (token !== state.blobLoadToken) return;

    activateBlob(blob);
    hideStatus();
  } catch (err) {
    if (token !== state.blobLoadToken) return;
    console.warn(`Failed loading ${url}:`, err);

    if (allowFallback && !(dim === FALLBACK_BLOB.dim && dtype === FALLBACK_BLOB.dtype)) {
      try {
        const fbUrl = blobUrlFor(FALLBACK_BLOB.dim, FALLBACK_BLOB.dtype);
        showStatus(
          'Switching to Baseline Vector Blob…',
          `${url} unavailable; trying ${fbUrl}`,
          { loading: true }
        );
        const fbBlob = await loadVectorBlob(fbUrl);
        if (token !== state.blobLoadToken) return;
        activateBlob(fbBlob);
        hideStatus();
        return;
      } catch (fbErr) {
        console.error('Fallback blob also failed:', fbErr);
      }
    }

    if (!state.activeBlob) {
      showStatus(
        'Vector Blobs Not Ready Yet',
        `Could not load ${url}. Generate embeddings with scripts/embed_documents.py and click Retry.`,
        { isError: true, loading: false, showRetry: true }
      );
    } else {
      showStatus(
        `Could not load ${dim}d ${dtype}`,
        err.message || 'Falling back to previously loaded vector blob.',
        { isError: true, loading: false, showRetry: false }
      );
      setTimeout(() => {
        if (state.activeBlob) hideStatus();
      }, 3200);
      syncSwitcherUI();
    }
  } finally {
    if (token === state.blobLoadToken) {
      els.blobLoadingTag.classList.add('hidden');
    }
  }
}

function activateBlob(blob) {
  const prevDocId =
    state.selectedIdx !== null && state.docs[state.selectedIdx]
      ? state.docs[state.selectedIdx].id
      : null;
  const hadDocsBefore = state.docs.length > 0;
  const prevLen = state.docs.length;

  state.activeBlob = blob;
  state.activeDim = blob.header?.dim ?? blob.meta?.dim ?? DEFAULT_DIM;
  state.activeDtype = blob.header?.dtype ?? blob.meta?.dtype ?? DEFAULT_DTYPE;

  buildGraphDataStructures(blob.meta);
  updateTelemetryUI(blob);
  syncSwitcherUI();
  renderClusterChips();

  // Only rebuild Three.js geometry if first load or document count changed
  if (!hadDocsBefore || prevLen !== state.docs.length || sceneCtx.nodeRecords.length === 0) {
    buildSceneGraph();
  } else {
    // Keep current node positions & camera steady while refreshing metadata references
    state.docs.forEach((doc, idx) => {
      const rec = sceneCtx.nodeRecords[idx];
      if (rec) {
        rec.doc = doc;
        if (Array.isArray(doc.pos3d) && doc.pos3d.length === 3) {
          rec.semanticPos.set(
            Number(doc.pos3d[0]) || 0,
            Number(doc.pos3d[1]) || 0,
            Number(doc.pos3d[2]) || 0
          );
        }
        if (!rec.umapPos) {
          rec.umapPos = rec.semanticPos.clone();
        }
      }
    });
    refreshVisualState();
  }

  // Clamp UMAP Neighbors slider bounds to active corpus size
  const maxNeighbors = Math.min(40, Math.max(3, state.docs.length - 1));
  if (els.umapNeighborsSlider) {
    els.umapNeighborsSlider.max = String(maxNeighbors);
    const clampedNeighbors = Math.max(3, Math.min(maxNeighbors, state.umapConfig.nNeighbors));
    state.umapConfig.nNeighbors = clampedNeighbors;
    els.umapNeighborsSlider.value = String(clampedNeighbors);
    if (els.umapNeighborsVal) {
      els.umapNeighborsVal.textContent = String(clampedNeighbors);
    }
  }

  if (els.umapSpaceClusteringBtn) {
    els.umapSpaceClusteringBtn.disabled = !blob.clusteringVectors;
  }
  if (els.umapSpaceSearchBtn) {
    els.umapSpaceSearchBtn.disabled = !blob.searchVectors;
  }
  if (state.umapConfig.space === 'search' && !blob.searchVectors && blob.clusteringVectors) {
    state.umapConfig.space = 'clustering';
  } else if (state.umapConfig.space === 'clustering' && !blob.clusteringVectors && blob.searchVectors) {
    state.umapConfig.space = 'search';
  }
  syncUmapControlsUI();

  state.umapLastKey = null;
  if (state.layoutMode === 'umap') {
    runClientUmap({ force: true });
  } else {
    if (state.umapRunning || state.umapDebounceId !== null) {
      cancelActiveUmapRun();
    }
    setUmapUI({
      badge: 'Idle',
      badgeState: 'idle',
      progressPct: 0,
      telemetry: 'Switch to Live UMAP to project active vector blob',
    });
  }

  // Preserve active selection across dimension/dtype switches
  if (prevDocId !== null) {
    const newIdx = state.docIndexById.get(prevDocId);
    if (newIdx !== undefined) {
      selectDocByIndex(newIdx, { fly: false });
    }
  }

  // Preserve active search query across dimension/dtype switches
  if (els.searchInput.value.trim()) {
    executeSearch();
  }
}

function updateTelemetryUI(blob) {
  const dim = blob.header?.dim ?? state.activeDim;
  const dtype = blob.header?.dtype ?? state.activeDtype;
  const numDocs = blob.header?.numDocs ?? state.docs.length;
  const numClusters = state.clusters.length;

  els.pillConfig.textContent = `${dim}d · ${dtype}`;
  els.pillGzip.textContent = `Gzip ${formatKB(blob.compressedBytes)}`;
  els.pillRaw.textContent = `Raw ${formatKB(blob.rawBytes)}`;
  const decodeTotal = (blob.decompressMs || 0) + (blob.decodeMs || 0);
  els.pillDecode.textContent = `Decode ${decodeTotal.toFixed(1)} ms`;
  els.pillCounts.textContent = `${numDocs} docs · ${numClusters} clusters`;

  const modelName = blob.meta?.model || 'google/embeddinggemma-2';
  const backendName = blob.meta?.backend || 'onnx';
  const ratio = blob.rawBytes && blob.compressedBytes
    ? `${(blob.rawBytes / blob.compressedBytes).toFixed(1)}× wire gzip`
    : '';
  els.blobTelemetryDetail.textContent =
    `${modelName} (${backendName}) · ${formatKB(blob.compressedBytes)} gz / ${formatKB(blob.rawBytes)} raw ${ratio ? `(${ratio})` : ''}`;
}

function syncSwitcherUI() {
  for (const btn of els.dimSwitcher.querySelectorAll('.choice-chip')) {
    const dim = Number(btn.dataset.dim);
    btn.classList.toggle('is-active', dim === state.activeDim);
  }

  for (const btn of els.dtypeSwitcher.querySelectorAll('.choice-chip')) {
    const dtype = btn.dataset.dtype;
    const key = blobKey(state.activeDim, dtype);
    const isAvailable = state.availableBlobKeys.has(key);
    btn.disabled = !isAvailable;
    btn.classList.toggle('is-active', dtype === state.activeDtype);
    if (!isAvailable && dtype === 'float32') {
      btn.title = 'FP32 baseline stored at 768d (select 768d for float32)';
    } else {
      btn.title = `Load ${state.activeDim}d ${dtype} binary blob`;
    }
  }
}

/* ------------------------ Client-Side UMAP Projection ---------------------- */

function setUmapUI({ badge, badgeState, progressPct, telemetry }) {
  if (badge !== undefined && els.umapStatusBadge) {
    els.umapStatusBadge.textContent = badge;
    els.umapStatusBadge.classList.remove('is-running', 'is-ready', 'is-error');
    if (badgeState === 'running') {
      els.umapStatusBadge.classList.add('is-running');
    } else if (badgeState === 'ready') {
      els.umapStatusBadge.classList.add('is-ready');
    } else if (badgeState === 'error') {
      els.umapStatusBadge.classList.add('is-error');
    }
  }
  if (progressPct !== undefined && els.umapProgressBar) {
    const clamped = Math.max(0, Math.min(100, Number(progressPct) || 0));
    els.umapProgressBar.style.width = `${clamped}%`;
  }
  if (telemetry !== undefined && els.umapTelemetry) {
    els.umapTelemetry.textContent = telemetry;
  }
}

function syncUmapControlsUI() {
  const cfg = state.umapConfig;
  if (els.umapSpaceClusteringBtn) {
    els.umapSpaceClusteringBtn.classList.toggle('is-active', cfg.space === 'clustering');
  }
  if (els.umapSpaceSearchBtn) {
    els.umapSpaceSearchBtn.classList.toggle('is-active', cfg.space === 'search');
  }
  if (els.umapDim3dBtn) {
    els.umapDim3dBtn.classList.toggle('is-active', cfg.nComponents === 3);
  }
  if (els.umapDim2dBtn) {
    els.umapDim2dBtn.classList.toggle('is-active', cfg.nComponents === 2);
  }
  if (els.umapMetricCosineBtn) {
    els.umapMetricCosineBtn.classList.toggle('is-active', cfg.metric === 'cosine');
  }
  if (els.umapMetricEuclideanBtn) {
    els.umapMetricEuclideanBtn.classList.toggle('is-active', cfg.metric === 'euclidean');
  }
  if (els.umapNeighborsSlider) {
    els.umapNeighborsSlider.value = String(cfg.nNeighbors);
  }
  if (els.umapNeighborsVal) {
    els.umapNeighborsVal.textContent = String(cfg.nNeighbors);
  }
  if (els.umapMindistSlider) {
    els.umapMindistSlider.value = String(cfg.minDist);
  }
  if (els.umapMindistVal) {
    els.umapMindistVal.textContent = cfg.minDist.toFixed(2);
  }
  if (els.umapSpreadSlider) {
    els.umapSpreadSlider.value = String(cfg.spread);
  }
  if (els.umapSpreadVal) {
    els.umapSpreadVal.textContent = cfg.spread.toFixed(1);
  }
  if (els.umapReseedBtn) {
    els.umapReseedBtn.textContent = `Seed ${cfg.seed}`;
    els.umapReseedBtn.title = `Pick a new random seed (current: ${cfg.seed})`;
  }
}

function applyUmapCoords(coords3d) {
  if (!coords3d || !sceneCtx.ready) return;
  const nodes = sceneCtx.nodeRecords;
  const count = Math.min(nodes.length, Math.floor(coords3d.length / 3));
  for (let i = 0; i < count; i++) {
    const rec = nodes[i];
    if (!rec) continue;
    if (!rec.umapPos) {
      rec.umapPos = rec.semanticPos.clone();
    }
    const x = coords3d[i * 3];
    const y = coords3d[i * 3 + 1];
    const z = coords3d[i * 3 + 2];
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      rec.umapPos.set(x, y, z);
    }
  }
}

function cancelActiveUmapRun() {
  state.umapRunToken++;
  if (state.umapDebounceId !== null) {
    clearTimeout(state.umapDebounceId);
    state.umapDebounceId = null;
  }
  if (state.umapWorker) {
    try {
      state.umapWorker.terminate();
    } catch (_) {
      // Ignore worker termination errors
    }
    state.umapWorker = null;
  }
  if (state.umapFallbackRafId !== null) {
    cancelAnimationFrame(state.umapFallbackRafId);
    state.umapFallbackRafId = null;
  }
  state.umapRunning = false;
  state.umapPendingKey = null;
}

function runMainThreadUmapFallback(token, cacheKey, sourceSlice, numDocs, dim, dtype, effectiveSpace, options) {
  if (token !== state.umapRunToken) return;
  try {
    const t0 = performance.now();
    const vectorCopy = new Float32Array(sourceSlice);
    const umap = new UMAP(options);
    const meta = umap.initializeFit(vectorCopy, numDocs, dim);
    if (token !== state.umapRunToken) return;

    applyUmapCoords(umap.getNormalizedCoords3D());
    const totalEpochs = meta?.totalEpochs || 0;
    const initMethod = meta?.initMethod || 'spectral';

    if (totalEpochs <= 0) {
      state.umapRunning = false;
      state.umapPendingKey = null;
      state.umapLastKey = cacheKey;
      const elapsed = (performance.now() - t0).toFixed(0);
      setUmapUI({
        badge: 'Ready',
        badgeState: 'ready',
        progressPct: 100,
        telemetry: `${dim}d ${dtype} · ${effectiveSpace} · ${options.nComponents}D ${options.metric} · 0/0 ep · ${elapsed} ms · seed ${options.seed} · ${initMethod} (main)`,
      });
      return;
    }

    setUmapUI({
      badge: 'Running',
      badgeState: 'running',
      progressPct: 8,
      telemetry: `${dim}d ${dtype} · ${effectiveSpace} · ${options.nComponents}D ${options.metric} · init ${initMethod} (${(performance.now() - t0).toFixed(0)} ms, main)`,
    });

    const tick = () => {
      if (token !== state.umapRunToken) return;
      state.umapFallbackRafId = null;
      try {
        const stepRes = umap.step(8);
        applyUmapCoords(umap.getNormalizedCoords3D());
        const elapsedMs = performance.now() - t0;
        if (stepRes.done) {
          state.umapRunning = false;
          state.umapPendingKey = null;
          state.umapLastKey = cacheKey;
          setUmapUI({
            badge: 'Ready',
            badgeState: 'ready',
            progressPct: 100,
            telemetry: `${dim}d ${dtype} · ${effectiveSpace} · ${options.nComponents}D ${options.metric} · ${stepRes.epoch}/${stepRes.totalEpochs} ep · ${elapsedMs.toFixed(0)} ms · seed ${options.seed} · ${initMethod} (main)`,
          });
        } else {
          const pct = Math.min(
            99,
            Math.max(8, Math.round((stepRes.epoch / Math.max(1, stepRes.totalEpochs)) * 100))
          );
          setUmapUI({
            badge: 'Running',
            badgeState: 'running',
            progressPct: pct,
            telemetry: `${dim}d ${dtype} · ${effectiveSpace} · ${options.nComponents}D ${options.metric} · epoch ${stepRes.epoch}/${stepRes.totalEpochs} · ${elapsedMs.toFixed(0)} ms · seed ${options.seed} (main)`,
          });
          state.umapFallbackRafId = requestAnimationFrame(tick);
        }
      } catch (stepErr) {
        state.umapRunning = false;
        state.umapPendingKey = null;
        setUmapUI({
          badge: 'Error',
          badgeState: 'error',
          progressPct: 0,
          telemetry: `UMAP error: ${stepErr?.message || String(stepErr)}`,
        });
      }
    };

    state.umapFallbackRafId = requestAnimationFrame(tick);
  } catch (err) {
    state.umapRunning = false;
    state.umapPendingKey = null;
    setUmapUI({
      badge: 'Error',
      badgeState: 'error',
      progressPct: 0,
      telemetry: `UMAP error: ${err?.message || String(err)}`,
    });
  }
}

function runClientUmap({ force = false } = {}) {
  if (!state.activeBlob || state.docs.length === 0) {
    setUmapUI({
      badge: 'Idle',
      badgeState: 'idle',
      progressPct: 0,
      telemetry: 'Waiting for active vector blob…',
    });
    return;
  }

  const blob = state.activeBlob;
  const numDocs = blob.header?.numDocs ?? state.docs.length;
  const dim = blob.header?.dim ?? state.activeDim;
  const dtype = blob.header?.dtype ?? state.activeDtype;
  const cfg = state.umapConfig;

  let effectiveSpace = cfg.space;
  let matrix = effectiveSpace === 'search' ? blob.searchVectors : blob.clusteringVectors;
  if (!matrix) {
    if (blob.clusteringVectors) {
      effectiveSpace = 'clustering';
      matrix = blob.clusteringVectors;
    } else if (blob.searchVectors) {
      effectiveSpace = 'search';
      matrix = blob.searchVectors;
    }
  }

  const expectedLen = numDocs * dim;
  if (!matrix || matrix.length < expectedLen) {
    setUmapUI({
      badge: 'Error',
      badgeState: 'error',
      progressPct: 0,
      telemetry: 'Active vector blob has no compatible vector matrix.',
    });
    return;
  }

  const cacheKey = [
    dim,
    dtype,
    numDocs,
    effectiveSpace,
    cfg.metric,
    cfg.nComponents,
    cfg.nNeighbors,
    cfg.minDist.toFixed(2),
    cfg.spread.toFixed(2),
    cfg.seed,
  ].join('|');

  if (!force && state.umapLastKey === cacheKey && !state.umapRunning) {
    return;
  }
  if (!force && state.umapRunning && state.umapPendingKey === cacheKey) {
    return;
  }

  cancelActiveUmapRun();
  const token = state.umapRunToken;
  state.umapLastKey = null;
  state.umapRunning = true;
  state.umapPendingKey = cacheKey;

  const sourceSlice = matrix.length === expectedLen ? matrix : matrix.subarray(0, expectedLen);
  const options = {
    nComponents: cfg.nComponents,
    nNeighbors: cfg.nNeighbors,
    minDist: cfg.minDist,
    spread: cfg.spread,
    metric: cfg.metric,
    seed: cfg.seed,
  };

  setUmapUI({
    badge: 'Running',
    badgeState: 'running',
    progressPct: 4,
    telemetry: `Projecting ${numDocs} docs (${dim}d ${dtype} · ${effectiveSpace} · ${cfg.nComponents}D ${cfg.metric})…`,
  });

  if (typeof Worker === 'undefined') {
    runMainThreadUmapFallback(token, cacheKey, sourceSlice, numDocs, dim, dtype, effectiveSpace, options);
    return;
  }

  let worker;
  try {
    worker = new Worker(new URL('./umap_worker.js', import.meta.url), { type: 'module' });
  } catch (err) {
    console.warn('UMAP Worker construction failed; falling back to main thread:', err);
    runMainThreadUmapFallback(token, cacheKey, sourceSlice, numDocs, dim, dtype, effectiveSpace, options);
    return;
  }

  state.umapWorker = worker;
  let receivedAnyMessage = false;
  let runMeta = null;

  worker.onmessage = (event) => {
    if (token !== state.umapRunToken) return;
    const msg = event.data;
    if (!msg || msg.runId !== token) return;
    receivedAnyMessage = true;

    if (msg.type === 'init') {
      runMeta = msg.meta || null;
      if (msg.coords3d) applyUmapCoords(msg.coords3d);
      const totalEpochs = runMeta?.totalEpochs ?? 0;
      const initMethod = runMeta?.initMethod || 'spectral';
      const elapsed = Number.isFinite(msg.elapsedMs) ? msg.elapsedMs.toFixed(0) : '0';
      setUmapUI({
        badge: 'Running',
        badgeState: 'running',
        progressPct: totalEpochs > 0 ? 8 : 100,
        telemetry: `${dim}d ${dtype} · ${effectiveSpace} · ${cfg.nComponents}D ${cfg.metric} · init ${initMethod} (${elapsed} ms) · seed ${cfg.seed}`,
      });
    } else if (msg.type === 'progress') {
      if (msg.coords3d) applyUmapCoords(msg.coords3d);
      const totalEpochs = Math.max(1, msg.totalEpochs ?? runMeta?.totalEpochs ?? 1);
      const epoch = msg.epoch ?? 0;
      const pct = Math.min(99, Math.max(8, Math.round((epoch / totalEpochs) * 100)));
      const elapsed = Number.isFinite(msg.elapsedMs) ? msg.elapsedMs.toFixed(0) : '0';
      setUmapUI({
        badge: 'Running',
        badgeState: 'running',
        progressPct: pct,
        telemetry: `${dim}d ${dtype} · ${effectiveSpace} · ${cfg.nComponents}D ${cfg.metric} · ${epoch}/${totalEpochs} ep · ${elapsed} ms · seed ${cfg.seed}`,
      });
    } else if (msg.type === 'done') {
      if (msg.meta) runMeta = msg.meta;
      if (msg.coords3d) applyUmapCoords(msg.coords3d);
      state.umapRunning = false;
      state.umapPendingKey = null;
      state.umapLastKey = cacheKey;
      if (state.umapWorker === worker) {
        try {
          worker.terminate();
        } catch (_) {
          // Ignore worker termination errors
        }
        state.umapWorker = null;
      }
      const totalEpochs = msg.totalEpochs ?? runMeta?.totalEpochs ?? 0;
      const epoch = msg.epoch ?? totalEpochs;
      const initMethod = runMeta?.initMethod || 'spectral';
      const elapsed = Number.isFinite(msg.elapsedMs) ? msg.elapsedMs.toFixed(0) : '0';
      setUmapUI({
        badge: 'Ready',
        badgeState: 'ready',
        progressPct: 100,
        telemetry: `${dim}d ${dtype} · ${effectiveSpace} · ${cfg.nComponents}D ${cfg.metric} · ${epoch}/${totalEpochs} ep · ${elapsed} ms · seed ${cfg.seed} · ${initMethod}`,
      });
    } else if (msg.type === 'error') {
      state.umapRunning = false;
      state.umapPendingKey = null;
      if (state.umapWorker === worker) {
        try {
          worker.terminate();
        } catch (_) {
          // Ignore worker termination errors
        }
        state.umapWorker = null;
      }
      setUmapUI({
        badge: 'Error',
        badgeState: 'error',
        progressPct: 0,
        telemetry: `UMAP error: ${msg.message || 'Unknown worker error'}`,
      });
    }
  };

  worker.onerror = (err) => {
    if (token !== state.umapRunToken) return;
    err?.preventDefault?.();
    if (state.umapWorker === worker) {
      try {
        worker.terminate();
      } catch (_) {
        // Ignore worker termination errors
      }
      state.umapWorker = null;
    }
    if (!receivedAnyMessage) {
      console.warn('UMAP Worker errored before init; falling back to main thread:', err);
      runMainThreadUmapFallback(token, cacheKey, sourceSlice, numDocs, dim, dtype, effectiveSpace, options);
    } else {
      state.umapRunning = false;
      state.umapPendingKey = null;
      setUmapUI({
        badge: 'Error',
        badgeState: 'error',
        progressPct: 0,
        telemetry: `UMAP worker error: ${err?.message || 'execution failed'}`,
      });
    }
  };

  try {
    // CRITICAL: clone vectors so transferring vectorCopy.buffer never detaches state.activeBlob buffers
    const vectorCopy = new Float32Array(sourceSlice);
    worker.postMessage(
      {
        type: 'run',
        runId: token,
        vectors: vectorCopy,
        numDocs,
        dim,
        options,
        emitEvery: 6,
      },
      [vectorCopy.buffer]
    );
  } catch (postErr) {
    console.warn('UMAP Worker postMessage failed; falling back to main thread:', postErr);
    if (state.umapWorker === worker) {
      try {
        worker.terminate();
      } catch (_) {
        // Ignore worker termination errors
      }
      state.umapWorker = null;
    }
    runMainThreadUmapFallback(token, cacheKey, sourceSlice, numDocs, dim, dtype, effectiveSpace, options);
  }
}

function scheduleUmapRun() {
  if (state.umapDebounceId !== null) {
    clearTimeout(state.umapDebounceId);
  }
  state.umapDebounceId = setTimeout(() => {
    state.umapDebounceId = null;
    if (state.layoutMode === 'umap') {
      runClientUmap({ force: false });
    }
  }, 120);
}

function setLayoutMode(mode) {
  state.layoutMode = mode;
  els.layoutSemanticBtn.classList.toggle('is-active', mode === 'semantic');
  els.layoutUmapBtn.classList.toggle('is-active', mode === 'umap');
  els.layoutForceBtn.classList.toggle('is-active', mode === 'force');
  els.umapControls.classList.toggle('hidden', mode !== 'umap');

  if (mode !== 'umap') {
    if (state.umapRunning || state.umapDebounceId !== null) {
      cancelActiveUmapRun();
      setUmapUI({
        badge: 'Idle',
        badgeState: 'idle',
        progressPct: 0,
        telemetry: 'Switch to Live UMAP to project active vector blob',
      });
    }
  }

  if (mode === 'force') {
    state.forceAlpha = 1.0;
    const records = sceneCtx.nodeRecords;
    let radiusSum = 0;
    for (const rec of records) {
      radiusSum += rec.currentPos.length();
    }
    state.forceShellRadius = records.length > 0 ? Math.max(radiusSum / records.length, 1) : 8;
    for (const rec of records) {
      rec.forcePos.copy(rec.currentPos);
      if (rec.forcePos.lengthSq() < 1e-6) {
        rec.forcePos.set(0, 0, state.forceShellRadius);
      } else {
        rec.forcePos.setLength(state.forceShellRadius);
      }
      rec.forceVel.set(0, 0, 0);
    }
  } else if (mode === 'umap') {
    runClientUmap({ force: false });
  }
}

/* ----------------------------- Cluster Chips ------------------------------- */

function renderClusterChips() {
  clearElement(els.clusterChips);
  for (const cluster of state.clusters) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cluster-chip';
    if (state.activeClusterId === cluster.id) {
      btn.classList.add('is-active');
    }
    btn.style.setProperty('--cluster-color', cluster.color || '#38bdf8');
    btn.title = `${cluster.label} (${cluster.count} notes)`;

    btn.appendChild(makeClusterDot(cluster.color));
    const labelSpan = document.createElement('span');
    labelSpan.className = 'cluster-chip-label';
    labelSpan.textContent = cluster.label || `Cluster ${cluster.id}`;
    btn.appendChild(labelSpan);

    const countSpan = document.createElement('span');
    countSpan.className = 'cluster-chip-count';
    countSpan.textContent = String(cluster.count ?? '');
    btn.appendChild(countSpan);

    btn.addEventListener('click', () => {
      if (state.activeClusterId === cluster.id) {
        setClusterFilter(null);
      } else {
        setClusterFilter(cluster.id);
      }
    });
    els.clusterChips.appendChild(btn);
  }
  els.clearClusterBtn.classList.toggle('hidden', state.activeClusterId === null);
}

function setClusterFilter(clusterId) {
  state.activeClusterId = clusterId;
  renderClusterChips();
  refreshVisualState();
}

/* ------------------------- Search & Neural Embedder ------------------------ */

function executeSearch({ immediate = false } = {}) {
  const query = els.searchInput.value.trim();
  els.searchClearBtn.classList.toggle('hidden', !els.searchInput.value);

  if (!query || !state.activeBlob) {
    state.searchToken++;
    state.searchMatchSet = null;
    els.searchResultsWrap.classList.add('hidden');
    clearElement(els.searchResultsList);
    els.searchMeta.textContent = state.activeBlob ? 'Type to scan' : 'Waiting for blob';
    refreshVisualState();
    return;
  }

  if (state.searchMode === 'neural' && state.embedder?.isReady()) {
    clearTimeout(state.searchDebounceId);
    const runNeural = async () => {
      const token = ++state.searchToken;
      els.searchMeta.textContent = 'Embedding query…';
      try {
        const t0 = performance.now();
        const queryVec = await state.embedder.embedQuery(query, state.activeDim);
        const embedMs = performance.now() - t0;
        if (token !== state.searchToken) return;

        const matrix = state.activeBlob.searchVectors || state.activeBlob.clusteringVectors;
        const numDocs = state.activeBlob.header?.numDocs ?? state.docs.length;
        const res = naiveSearchByVector(queryVec, matrix, numDocs, state.activeDim, { topK: 10 });
        els.pillScan.textContent = `Scan ${res.scanMs.toFixed(2)} ms`;
        els.searchMeta.textContent = `Embed ${embedMs.toFixed(0)} ms · Scan ${res.scanMs.toFixed(2)} ms`;

        renderSearchResults(
          res.results.map((r) => ({
            docIndex: r.docIndex,
            score: r.score,
            subtitle: `cosine ${r.score.toFixed(3)} · ${state.embedder.getDevice() || 'onnx'}`,
          }))
        );
      } catch (err) {
        if (token !== state.searchToken) return;
        console.error('Neural query failed:', err);
        els.searchMeta.textContent = 'Neural query error; switch to Hybrid';
      }
    };

    if (immediate) {
      runNeural();
    } else {
      state.searchDebounceId = setTimeout(runNeural, 220);
    }
    return;
  }

  // Instant Hybrid Search
  const res = naiveHybridSearch(query, state.activeBlob, { topK: 10 });
  els.pillScan.textContent = `Scan ${res.scanMs.toFixed(2)} ms`;
  els.searchMeta.textContent = `${res.results.length} hits · ${res.scanMs.toFixed(2)} ms (${res.mode || 'hybrid'})`;

  renderSearchResults(
    res.results.map((r) => {
      const matched = Array.isArray(r.matchedBy)
        ? r.matchedBy.join(', ')
        : (r.matchedBy || 'hybrid');
      const details = [];
      if (Number.isFinite(r.cosine)) details.push(`cos ${r.cosine.toFixed(2)}`);
      if (Number.isFinite(r.lexical) && r.lexical > 0) details.push(`lex ${r.lexical.toFixed(2)}`);
      if (matched) details.push(matched);
      return {
        docIndex: r.docIndex,
        score: r.score,
        subtitle: details.join(' · '),
      };
    })
  );
}

function renderSearchResults(items) {
  clearElement(els.searchResultsList);

  if (!items || items.length === 0) {
    state.searchMatchSet = new Set();
    const empty = document.createElement('li');
    empty.className = 'mono-muted';
    empty.style.padding = '8px 4px';
    empty.textContent = state.embedder?.isReady()
      ? 'No matching notes found.'
      : 'No lexical hits — try Load EmbeddingGemma 2 below for pure neural search.';
    els.searchResultsList.appendChild(empty);
    els.searchResultsWrap.classList.remove('hidden');
    refreshVisualState();
    return;
  }

  const matchSet = new Set();
  for (const item of items) {
    const doc = state.docs[item.docIndex];
    if (!doc) continue;
    matchSet.add(item.docIndex);
    const cluster = state.clusterById.get(doc.cluster);

    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'search-result-item';
    btn.dataset.docIdx = String(item.docIndex);
    if (state.selectedIdx === item.docIndex) btn.classList.add('is-selected');

    const top = document.createElement('div');
    top.className = 'result-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'result-title-wrap';
    titleWrap.appendChild(makeClusterDot(cluster?.color));
    const titleSpan = document.createElement('span');
    titleSpan.className = 'result-title';
    titleSpan.textContent = doc.title || doc.rel_path;
    titleWrap.appendChild(titleSpan);

    const scoreSpan = document.createElement('span');
    scoreSpan.className = 'result-score';
    scoreSpan.textContent = Number(item.score).toFixed(3);

    top.appendChild(titleWrap);
    top.appendChild(scoreSpan);

    const track = document.createElement('div');
    track.className = 'result-bar-track';
    const fill = document.createElement('div');
    fill.className = 'result-bar-fill';
    const pct = Math.max(4, Math.min(100, Math.round(Math.max(0, item.score) * 100)));
    fill.style.width = `${pct}%`;
    track.appendChild(fill);

    const sub = document.createElement('div');
    sub.className = 'result-sub';
    const subLeft = document.createElement('span');
    subLeft.textContent = item.subtitle;
    const subCat = document.createElement('span');
    subCat.textContent = doc.category || 'note';
    sub.appendChild(subLeft);
    sub.appendChild(subCat);

    btn.appendChild(top);
    btn.appendChild(track);
    btn.appendChild(sub);
    btn.addEventListener('click', () => {
      selectDocByIndex(item.docIndex, { fly: true });
    });

    li.appendChild(btn);
    els.searchResultsList.appendChild(li);
  }

  state.searchMatchSet = matchSet;
  els.searchResultsWrap.classList.remove('hidden');
  refreshVisualState();
}

async function handleLoadEmbedder() {
  if (state.embedderLoading || state.embedder?.isReady()) return;
  state.embedderLoading = true;
  els.loadEmbedderBtn.disabled = true;
  els.embedderProgressWrap.classList.remove('hidden');
  els.embedderProgressBar.style.width = '6%';
  els.embedderProgressText.textContent = 'Downloading Transformers.js & EmbeddingGemma 2…';

  const fileProgress = new Map();

  try {
    const embedder = new Gemma2BrowserEmbedder({
      onProgress: (info) => {
        if (!info) return;
        const file = info.file || info.name || 'model';
        if (typeof info.progress === 'number') {
          fileProgress.set(file, info.progress);
          let sum = 0;
          for (const val of fileProgress.values()) sum += val;
          const avg = sum / Math.max(fileProgress.size, 1);
          els.embedderProgressBar.style.width = `${Math.max(5, Math.min(100, avg)).toFixed(0)}%`;
          els.embedderProgressText.textContent = `${info.status || 'loading'}: ${file} (${avg.toFixed(0)}%)`;
        } else if (info.status) {
          els.embedderProgressText.textContent = `${info.status}: ${file}`;
        }
      },
    });

    const res = await embedder.init();
    state.embedder = embedder;
    const device = (res?.device || embedder.getDevice() || 'wasm').toUpperCase();

    els.embedderProgressBar.style.width = '100%';
    els.embedderProgressText.textContent = `Initialized on ${device} in ${(res?.loadMs || 0).toFixed(0)} ms`;
    els.embedderDeviceBadge.textContent = `${device} Ready`;
    els.embedderDeviceBadge.classList.remove('hidden');
    els.loadEmbedderBtn.querySelector('span').textContent = `EmbeddingGemma 2 Active (${device})`;
    els.modeNeuralBtn.disabled = false;
    setSearchMode('neural');
  } catch (err) {
    console.error('Failed to initialize Gemma2BrowserEmbedder:', err);
    els.embedderProgressText.textContent = `Load failed: ${err.message || 'Check network / WebGPU support'}`;
    els.loadEmbedderBtn.disabled = false;
  } finally {
    state.embedderLoading = false;
  }
}

function setSearchMode(mode) {
  if (mode === 'neural' && !state.embedder?.isReady()) return;
  state.searchMode = mode;
  els.modeHybridBtn.classList.toggle('is-active', mode === 'hybrid');
  els.modeNeuralBtn.classList.toggle('is-active', mode === 'neural');
  if (els.searchInput.value.trim()) {
    executeSearch({ immediate: true });
  }
}

/* ------------------------- Document Inspector Drawer ----------------------- */

function selectDocByIndex(docIdx, { fly = true } = {}) {
  const doc = state.docs[docIdx];
  if (!doc) return;

  state.selectedIdx = docIdx;
  refreshVisualState();
  renderInspector(doc, docIdx);

  if (fly) {
    flyCameraToNode(docIdx);
  }

  // On narrow screens, close left controls drawer when opening inspector
  if (window.innerWidth <= 900) {
    els.controlsPanel.classList.add('is-collapsed');
    els.toggleControlsBtn.setAttribute('aria-expanded', 'false');
  }

  // Highlight selected search result row if visible
  for (const item of els.searchResultsList.querySelectorAll('.search-result-item')) {
    item.classList.toggle('is-selected', item.dataset.docIdx === String(docIdx));
  }
}

function clearSelection() {
  state.selectedIdx = null;
  els.inspectorPanel.classList.add('is-closed');
  els.inspectorPanel.setAttribute('aria-hidden', 'true');
  for (const item of els.searchResultsList.querySelectorAll('.search-result-item')) {
    item.classList.remove('is-selected');
  }
  refreshVisualState();
}

function renderInspector(doc, docIdx) {
  const cluster = state.clusterById.get(doc.cluster);
  els.inspCategory.textContent = doc.category || 'note';

  clearElement(els.inspCluster);
  els.inspCluster.appendChild(makeClusterDot(cluster?.color));
  els.inspCluster.appendChild(document.createTextNode(cluster?.label || `Cluster ${doc.cluster}`));
  els.inspCluster.onclick = () => {
    setClusterFilter(state.activeClusterId === doc.cluster ? null : doc.cluster);
  };

  els.inspTitle.textContent = doc.title || doc.rel_path;

  clearElement(els.inspOpenLinkSlot);
  const safeHref = sanitizeUrl(doc.url);
  if (safeHref) {
    const a = document.createElement('a');
    a.className = 'open-note-btn';
    a.href = safeHref;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = 'Open Note ↗';
    els.inspOpenLinkSlot.appendChild(a);
  } else {
    const pill = document.createElement('span');
    pill.className = 'md-only-pill';
    pill.textContent = 'Markdown only (docs-md)';
    els.inspOpenLinkSlot.appendChild(pill);
  }

  const charCount = Number.isFinite(doc.char_count) ? `${doc.char_count.toLocaleString()} chars` : '';
  els.inspPathMeta.textContent = [doc.rel_path, charCount].filter(Boolean).join(' · ');

  clearElement(els.inspTags);
  const tags = Array.isArray(doc.tags) ? doc.tags : [];
  const aliases = Array.isArray(doc.aliases) ? doc.aliases : [];
  for (const tag of tags) {
    const span = document.createElement('span');
    span.className = 'tag-pill';
    span.textContent = `#${tag}`;
    els.inspTags.appendChild(span);
  }
  for (const alias of aliases) {
    const span = document.createElement('span');
    span.className = 'tag-pill alias-pill';
    span.textContent = `aka: ${alias}`;
    els.inspTags.appendChild(span);
  }
  els.inspTags.classList.toggle('hidden', tags.length === 0 && aliases.length === 0);

  els.inspExcerpt.textContent = doc.excerpt || 'No excerpt available.';

  renderMergedLinksTab(doc);
  runInspectorLiveSearch();

  els.inspectorPanel.classList.remove('is-closed');
  els.inspectorPanel.setAttribute('aria-hidden', 'false');
}

function renderMergedLinksTab(doc) {
  const merged = Array.isArray(doc.merged_links) ? doc.merged_links : [];
  els.inspMergedCount.textContent = String(merged.length);
  clearElement(els.inspMergedList);

  if (merged.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'mono-muted';
    empty.style.padding = '8px 2px';
    empty.textContent = 'No merged connections recorded for this note.';
    els.inspMergedList.appendChild(empty);
    return;
  }

  for (const item of merged) {
    const targetIdx = state.docIndexById.get(item.id);
    if (targetIdx === undefined) continue;
    const targetDoc = state.docs[targetIdx];
    const targetCluster = state.clusterById.get(targetDoc.cluster);
    const sources = Array.isArray(item.sources) ? item.sources : [];

    const hasTag = sources.includes('tag');
    const hasBacklink = sources.includes('backlink');
    const hasSemantic = sources.includes('semantic');
    const hasBoth = (hasTag || hasBacklink) && hasSemantic;

    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'neighbor-item';

    const top = document.createElement('div');
    top.className = 'neighbor-row-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'neighbor-title-wrap';
    titleWrap.appendChild(makeClusterDot(targetCluster?.color));
    const titleSpan = document.createElement('span');
    titleSpan.className = 'neighbor-title';
    titleSpan.textContent = targetDoc.title || targetDoc.rel_path;
    titleWrap.appendChild(titleSpan);

    const scoreSpan = document.createElement('span');
    scoreSpan.className = 'result-score';
    scoreSpan.textContent = typeof item.score === 'number' ? item.score.toFixed(3) : '—';

    top.appendChild(titleWrap);
    top.appendChild(scoreSpan);

    const badgesRow = document.createElement('div');
    badgesRow.className = 'neighbor-badges';
    const provGroup = document.createElement('div');
    provGroup.className = 'prov-group';

    if (hasBoth) {
      const both = document.createElement('span');
      both.className = 'prov-badge prov-both';
      both.textContent = 'Both ✓';
      provGroup.appendChild(both);
    }
    if (hasTag) {
      const tagB = document.createElement('span');
      tagB.className = 'prov-badge prov-tag';
      tagB.textContent = 'Tag';
      provGroup.appendChild(tagB);
    }
    if (hasBacklink) {
      const backB = document.createElement('span');
      backB.className = 'prov-badge prov-backlink';
      backB.textContent = 'Backlink';
      provGroup.appendChild(backB);
    }
    if (hasSemantic) {
      const semB = document.createElement('span');
      semB.className = 'prov-badge prov-semantic';
      semB.textContent = 'Semantic Top-5';
      provGroup.appendChild(semB);
    }

    const catSpan = document.createElement('span');
    catSpan.className = 'mono-muted';
    catSpan.textContent = targetDoc.category || 'note';

    badgesRow.appendChild(provGroup);
    badgesRow.appendChild(catSpan);

    btn.appendChild(top);
    btn.appendChild(badgesRow);
    btn.addEventListener('click', () => {
      selectDocByIndex(targetIdx, { fly: true });
    });

    li.appendChild(btn);
    els.inspMergedList.appendChild(li);
  }
}

function runInspectorLiveSearch() {
  clearElement(els.inspLiveList);
  if (state.selectedIdx === null || !state.activeBlob) return;

  const docIdx = state.selectedIdx;
  const res = naiveSearchByDoc(docIdx, state.activeBlob, {
    space: state.liveSpace,
    topK: state.liveK,
  });

  els.pillScan.textContent = `Scan ${res.scanMs.toFixed(2)} ms`;
  els.liveSearchMeta.textContent =
    `${res.scanMs.toFixed(3)} ms brute-force scan · ${state.activeBlob.header.numDocs} docs · ${state.activeDim}d ${state.activeDtype} (${state.liveSpace})`;

  const existingSet = new Set(state.docs[docIdx]?.existing_links || []);

  for (const hit of res.results) {
    const targetDoc = state.docs[hit.docIndex];
    if (!targetDoc) continue;
    const targetCluster = state.clusterById.get(targetDoc.cluster);
    const isExisting = existingSet.has(targetDoc.id);

    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'neighbor-item';

    const top = document.createElement('div');
    top.className = 'neighbor-row-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'neighbor-title-wrap';
    titleWrap.appendChild(makeClusterDot(targetCluster?.color));
    const titleSpan = document.createElement('span');
    titleSpan.className = 'neighbor-title';
    titleSpan.textContent = targetDoc.title || targetDoc.rel_path;
    titleWrap.appendChild(titleSpan);

    const scoreSpan = document.createElement('span');
    scoreSpan.className = 'result-score';
    scoreSpan.textContent = hit.score.toFixed(4);

    top.appendChild(titleWrap);
    top.appendChild(scoreSpan);

    const track = document.createElement('div');
    track.className = 'result-bar-track';
    const fill = document.createElement('div');
    fill.className = 'result-bar-fill';
    fill.style.width = `${Math.max(4, Math.min(100, Math.round(Math.max(0, hit.score) * 100)))}%`;
    track.appendChild(fill);

    const badgesRow = document.createElement('div');
    badgesRow.className = 'neighbor-badges';
    const provGroup = document.createElement('div');
    provGroup.className = 'prov-group';
    if (isExisting) {
      const b = document.createElement('span');
      b.className = 'prov-badge prov-both';
      b.textContent = 'Existing + Vector';
      provGroup.appendChild(b);
    } else {
      const b = document.createElement('span');
      b.className = 'prov-badge prov-semantic';
      b.textContent = 'Vector Neighbor';
      provGroup.appendChild(b);
    }
    const catSpan = document.createElement('span');
    catSpan.className = 'mono-muted';
    catSpan.textContent = targetDoc.category || 'note';
    badgesRow.appendChild(provGroup);
    badgesRow.appendChild(catSpan);

    btn.appendChild(top);
    btn.appendChild(track);
    btn.appendChild(badgesRow);
    btn.addEventListener('click', () => {
      selectDocByIndex(hit.docIndex, { fly: true });
    });

    li.appendChild(btn);
    els.inspLiveList.appendChild(li);
  }
}

function setInspectorTab(tab) {
  state.activeInspectorTab = tab;
  const isMerged = tab === 'merged';
  els.tabMergedBtn.classList.toggle('is-active', isMerged);
  els.tabMergedBtn.setAttribute('aria-selected', String(isMerged));
  els.tabLiveSearchBtn.classList.toggle('is-active', !isMerged);
  els.tabLiveSearchBtn.setAttribute('aria-selected', String(!isMerged));

  els.tabMergedPane.classList.toggle('is-active', isMerged);
  els.tabMergedPane.hidden = !isMerged;
  els.tabLiveSearchPane.classList.toggle('is-active', !isMerged);
  els.tabLiveSearchPane.hidden = isMerged;
}

/* -------------------------- Benchmark Dashboard Modal ---------------------- */

async function openBenchmarkModal() {
  els.benchmarkModal.classList.remove('hidden');
  if (state.benchmarkData) {
    renderBenchmarkDashboard(state.benchmarkData);
    return;
  }
  await fetchBenchmarkData();
}

function closeBenchmarkModal() {
  els.benchmarkModal.classList.add('hidden');
}

async function fetchBenchmarkData() {
  els.benchmarkStatus.classList.remove('hidden');
  els.benchmarkContent.classList.add('hidden');
  els.benchmarkReloadBtn.classList.add('hidden');
  els.benchmarkStatusText.textContent = 'Loading benchmark metrics from blobs/benchmark.json…';

  try {
    const resp = await fetch('blobs/benchmark.json', { cache: 'no-cache' });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = await resp.json();
    state.benchmarkData = data;

    if (Array.isArray(data.blobs_manifest) && data.blobs_manifest.length > 0) {
      state.availableBlobKeys = new Set(
        data.blobs_manifest.map((b) => blobKey(b.dim, b.dtype))
      );
      syncSwitcherUI();
    }

    renderBenchmarkDashboard(data);
  } catch (err) {
    els.benchmarkStatusText.textContent =
      `Benchmark metrics (blobs/benchmark.json) are not available yet (${err.message}). Run the benchmark script once vector blobs are generated.`;
    els.benchmarkReloadBtn.classList.remove('hidden');
  }
}

function renderBenchmarkDashboard(data) {
  const results = Array.isArray(data?.results) ? [...data.results] : [];
  const dtypeOrder = { int8: 0, float16: 1, float32: 2 };
  results.sort((a, b) => (a.dim - b.dim) || ((dtypeOrder[a.dtype] ?? 9) - (dtypeOrder[b.dtype] ?? 9)));

  els.benchmarkStatus.classList.add('hidden');
  els.benchmarkContent.classList.remove('hidden');

  const row256 = results.find((r) => r.dim === 256 && r.dtype === 'int8') || results[0];
  const row768 = results.find((r) => r.dim === 768 && r.dtype === 'float32') || results[results.length - 1];

  clearElement(els.benchKpiRow);
  const kpis = [
    {
      label: 'Corpus Documents',
      value: `${data.num_docs ?? state.docs.length}`,
      sub: `Baseline ${data.baseline?.dim ?? 768}d ${data.baseline?.dtype ?? 'float32'}`,
    },
    {
      label: '256d INT8 Bundle',
      value: row256 ? formatBytesHuman(row256.bundle_bytes?.gzip) : '—',
      sub: row256 ? `${Number(row256.compression_ratio_vs_768_fp32_raw || 0).toFixed(1)}× vs 768d FP32 raw` : '',
    },
    {
      label: '256d INT8 Recall@5',
      value: row256 ? `${(Number(row256.top5_recall_clustering || 0) * 100).toFixed(1)}%` : '—',
      sub: row256 ? `Spearman ρ = ${Number(row256.spearman_rho_clustering || 0).toFixed(3)}` : '',
    },
    {
      label: '768d FP32 Baseline',
      value: row768 ? formatBytesHuman(row768.bundle_bytes?.raw) : '—',
      sub: row256 ? `10k docs @ 256d INT8 ≈ ${Number(row256.projected_gzip_mb_10k_docs || 0).toFixed(1)} MB gz` : '',
    },
  ];

  for (const kpi of kpis) {
    const card = document.createElement('div');
    card.className = 'bench-kpi';
    const l = document.createElement('div');
    l.className = 'bench-kpi-label';
    l.textContent = kpi.label;
    const v = document.createElement('div');
    v.className = 'bench-kpi-value';
    v.textContent = kpi.value;
    const s = document.createElement('div');
    s.className = 'bench-kpi-sub';
    s.textContent = kpi.sub;
    card.append(l, v, s);
    els.benchKpiRow.appendChild(card);
  }

  renderSizeChart(results);
  renderQualityChart(results);
  renderBenchmarkTable(results);
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function renderSizeChart(results) {
  clearElement(els.chartSizeContainer);
  const metric = els.chartSizeMetric.value;
  const dims = DIMENSIONS;
  const dtypes = DTYPES;
  const colors = { int8: '#38bdf8', float16: '#f59e0b', float32: '#10b981' };

  const getValueKB = (r) => {
    if (!r) return null;
    if (metric === 'bundle_gzip') return (r.bundle_bytes?.gzip ?? 0) / 1024;
    if (metric === 'bundle_brotli') return (r.bundle_bytes?.brotli ?? 0) / 1024;
    if (metric === 'bundle_raw') return (r.bundle_bytes?.raw ?? 0) / 1024;
    if (metric === 'vec_gzip') return (r.vector_only_bytes?.gzip ?? 0) / 1024;
    return 0;
  };

  let maxKB = 10;
  for (const r of results) {
    const v = getValueKB(r);
    if (v !== null && v > maxKB) maxKB = v;
  }
  maxKB *= 1.14;

  const W = 460;
  const H = 225;
  const pad = { top: 24, right: 16, bottom: 38, left: 48 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const svg = createSvgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Blob size chart' });

  // Horizontal grid lines
  const ticks = 4;
  for (let t = 0; t <= ticks; t++) {
    const frac = t / ticks;
    const y = pad.top + plotH * (1 - frac);
    const val = maxKB * frac;
    svg.appendChild(createSvgEl('line', {
      x1: pad.left, y1: y, x2: W - pad.right, y2: y,
      stroke: 'rgba(148,163,184,0.14)', 'stroke-width': 1,
    }));
    const label = createSvgEl('text', {
      x: pad.left - 7, y: y + 3.5,
      fill: '#64748b', 'font-size': 10, 'font-family': 'JetBrains Mono, monospace', 'text-anchor': 'end',
    });
    label.textContent = `${val >= 100 ? val.toFixed(0) : val.toFixed(1)}`;
    svg.appendChild(label);
  }

  const groupW = plotW / dims.length;
  const barW = Math.min(24, (groupW - 22) / dtypes.length);

  dims.forEach((dim, dIdx) => {
    const gx = pad.left + dIdx * groupW + groupW / 2;
    const xLbl = createSvgEl('text', {
      x: gx, y: H - 14,
      fill: '#94a3b8', 'font-size': 11, 'font-family': 'JetBrains Mono, monospace', 'text-anchor': 'middle',
    });
    xLbl.textContent = `${dim}d`;
    svg.appendChild(xLbl);

    const items = dtypes
      .map((dt) => ({ dt, row: results.find((r) => r.dim === dim && r.dtype === dt) }))
      .filter((x) => x.row);

    const totalBarsW = items.length * barW + (items.length - 1) * 4;
    const startX = gx - totalBarsW / 2;

    items.forEach((item, bIdx) => {
      const kb = getValueKB(item.row) || 0;
      const bh = Math.max(2, (kb / maxKB) * plotH);
      const bx = startX + bIdx * (barW + 4);
      const by = pad.top + plotH - bh;

      const rect = createSvgEl('rect', {
        x: bx, y: by, width: barW, height: bh, rx: 3,
        fill: colors[item.dt], opacity: 0.88,
      });
      const titleEl = createSvgEl('title');
      titleEl.textContent = `${dim}d ${item.dt}: ${kb.toFixed(1)} KB`;
      rect.appendChild(titleEl);
      svg.appendChild(rect);
    });
  });

  // Legend top right
  dtypes.forEach((dt, idx) => {
    const lx = W - pad.right - (3 - idx) * 72;
    svg.appendChild(createSvgEl('rect', { x: lx, y: 6, width: 9, height: 9, rx: 2, fill: colors[dt] }));
    const lt = createSvgEl('text', {
      x: lx + 13, y: 14,
      fill: '#94a3b8', 'font-size': 10, 'font-family': 'JetBrains Mono, monospace',
    });
    lt.textContent = dt;
    svg.appendChild(lt);
  });

  els.chartSizeContainer.appendChild(svg);
}

function renderQualityChart(results) {
  clearElement(els.chartQualityContainer);
  const metric = els.chartQualityMetric.value;
  const dims = DIMENSIONS;
  const dtypes = ['int8', 'float16', 'float32'];
  const colors = { int8: '#38bdf8', float16: '#f59e0b', float32: '#10b981' };

  let minVal = 1.0;
  for (const r of results) {
    const v = Number(r[metric]);
    if (Number.isFinite(v) && v < minVal) minVal = v;
  }
  const yMin = Math.max(0, Math.floor(Math.min(minVal, 0.85) * 10) / 10 - 0.05);
  const yMax = 1.02;

  const W = 460;
  const H = 225;
  const pad = { top: 24, right: 20, bottom: 38, left: 48 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const yFor = (val) => pad.top + plotH * (1 - (val - yMin) / (yMax - yMin));
  const xFor = (idx) => pad.left + (idx / Math.max(dims.length - 1, 1)) * plotW;

  const svg = createSvgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Quality fidelity chart' });

  const ticks = 4;
  for (let t = 0; t <= ticks; t++) {
    const val = yMin + ((1.0 - yMin) * t) / ticks;
    const y = yFor(val);
    svg.appendChild(createSvgEl('line', {
      x1: pad.left, y1: y, x2: W - pad.right, y2: y,
      stroke: 'rgba(148,163,184,0.14)', 'stroke-width': 1,
    }));
    const label = createSvgEl('text', {
      x: pad.left - 7, y: y + 3.5,
      fill: '#64748b', 'font-size': 10, 'font-family': 'JetBrains Mono, monospace', 'text-anchor': 'end',
    });
    label.textContent = val.toFixed(2);
    svg.appendChild(label);
  }

  dims.forEach((dim, idx) => {
    const x = xFor(idx);
    const xLbl = createSvgEl('text', {
      x, y: H - 14,
      fill: '#94a3b8', 'font-size': 11, 'font-family': 'JetBrains Mono, monospace', 'text-anchor': 'middle',
    });
    xLbl.textContent = `${dim}d`;
    svg.appendChild(xLbl);
  });

  // 1.0 Baseline dashed line
  const yOne = yFor(1.0);
  svg.appendChild(createSvgEl('line', {
    x1: pad.left, y1: yOne, x2: W - pad.right, y2: yOne,
    stroke: 'rgba(16, 185, 129, 0.35)', 'stroke-dasharray': '4 4', 'stroke-width': 1.2,
  }));

  for (const dt of dtypes) {
    const pts = [];
    dims.forEach((dim, idx) => {
      const r = results.find((row) => row.dim === dim && row.dtype === dt);
      if (r && Number.isFinite(Number(r[metric]))) {
        pts.push({ dim, idx, val: Number(r[metric]), x: xFor(idx), y: yFor(Number(r[metric])) });
      }
    });
    if (pts.length >= 2) {
      const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      svg.appendChild(createSvgEl('path', {
        d, fill: 'none', stroke: colors[dt], 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      }));
    }
    for (const p of pts) {
      const dot = createSvgEl('circle', {
        cx: p.x, cy: p.y, r: 4.5,
        fill: '#070b14', stroke: colors[dt], 'stroke-width': 2.2,
      });
      const titleEl = createSvgEl('title');
      titleEl.textContent = `${p.dim}d ${dt}: ${p.val.toFixed(4)}`;
      dot.appendChild(titleEl);
      svg.appendChild(dot);
    }
  }

  dtypes.forEach((dt, idx) => {
    const lx = W - pad.right - (3 - idx) * 72;
    svg.appendChild(createSvgEl('circle', { cx: lx + 4, cy: 10.5, r: 4, fill: colors[dt] }));
    const lt = createSvgEl('text', {
      x: lx + 12, y: 14,
      fill: '#94a3b8', 'font-size': 10, 'font-family': 'JetBrains Mono, monospace',
    });
    lt.textContent = dt;
    svg.appendChild(lt);
  });

  els.chartQualityContainer.appendChild(svg);
}

function renderBenchmarkTable(results) {
  clearElement(els.benchTableWrap);

  const table = document.createElement('table');
  table.className = 'bench-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const headers = [
    'Config', 'Raw', 'Gzip', 'Brotli', 'Zstd', 'LZMA',
    'B/Doc (Gz)', 'Ratio', 'Recall@5', 'NDCG@5', 'Spearman ρ', '1k Docs', '10k Docs',
  ];
  for (const h of headers) {
    const th = document.createElement('th');
    th.textContent = h;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const r of results) {
    const tr = document.createElement('tr');
    const isCurrent = r.dim === state.activeDim && r.dtype === state.activeDtype;
    const isLoadable = state.availableBlobKeys.has(blobKey(r.dim, r.dtype));

    if (isCurrent) tr.classList.add('is-current');
    if (isLoadable) {
      tr.classList.add('is-clickable');
      tr.title = `Click to load ${r.dim}d ${r.dtype} in the 3D observatory`;
      tr.addEventListener('click', () => {
        closeBenchmarkModal();
        loadAndActivateBlob(r.dim, r.dtype);
      });
    }

    const cells = [
      `${r.dim}d ${r.dtype}${isCurrent ? ' ●' : ''}`,
      formatKB(r.bundle_bytes?.raw),
      formatKB(r.bundle_bytes?.gzip),
      formatKB(r.bundle_bytes?.brotli),
      formatKB(r.bundle_bytes?.zstd),
      formatKB(r.bundle_bytes?.lzma),
      Number.isFinite(r.bytes_per_doc_gzip) ? `${r.bytes_per_doc_gzip.toFixed(0)} B` : '—',
      Number.isFinite(r.compression_ratio_vs_768_fp32_raw) ? `${r.compression_ratio_vs_768_fp32_raw.toFixed(1)}×` : '—',
      Number.isFinite(r.top5_recall_clustering) ? `${(r.top5_recall_clustering * 100).toFixed(1)}%` : '—',
      Number.isFinite(r.top5_ndcg_clustering) ? Number(r.top5_ndcg_clustering).toFixed(3) : '—',
      Number.isFinite(r.spearman_rho_clustering) ? Number(r.spearman_rho_clustering).toFixed(3) : '—',
      Number.isFinite(r.projected_gzip_kb_1k_docs) ? `${r.projected_gzip_kb_1k_docs.toFixed(0)} KB` : '—',
      Number.isFinite(r.projected_gzip_mb_10k_docs) ? `${r.projected_gzip_mb_10k_docs.toFixed(1)} MB` : '—',
    ];

    for (const val of cells) {
      const td = document.createElement('td');
      td.textContent = val;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  els.benchTableWrap.appendChild(table);
}

/* ----------------------------- Event Wiring -------------------------------- */

function wireEventListeners() {
  // Panel collapse & mobile toggles
  els.toggleControlsBtn.addEventListener('click', () => {
    const collapsed = els.controlsPanel.classList.toggle('is-collapsed');
    els.toggleControlsBtn.setAttribute('aria-expanded', String(!collapsed));
    if (!collapsed && window.innerWidth <= 900) {
      els.inspectorPanel.classList.add('is-closed');
    }
  });

  els.toggleInspectorBtn.addEventListener('click', () => {
    const closed = els.inspectorPanel.classList.toggle('is-closed');
    els.inspectorPanel.setAttribute('aria-hidden', String(closed));
    if (!closed && window.innerWidth <= 900) {
      els.controlsPanel.classList.add('is-collapsed');
    }
  });

  els.closeInspectorBtn.addEventListener('click', clearSelection);

  // Search form
  els.searchInput.addEventListener('input', () => executeSearch({ immediate: false }));
  els.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    executeSearch({ immediate: true });
  });
  els.searchClearBtn.addEventListener('click', () => {
    els.searchInput.value = '';
    executeSearch({ immediate: true });
    els.searchInput.focus();
  });

  els.modeHybridBtn.addEventListener('click', () => setSearchMode('hybrid'));
  els.modeNeuralBtn.addEventListener('click', () => setSearchMode('neural'));
  els.loadEmbedderBtn.addEventListener('click', handleLoadEmbedder);

  // Matryoshka Dimension & Precision Switchers
  els.dimSwitcher.addEventListener('click', (e) => {
    const btn = e.target.closest('.choice-chip');
    if (!btn || btn.disabled) return;
    const nextDim = Number(btn.dataset.dim);
    if (!DIMENSIONS.includes(nextDim) || nextDim === state.activeDim) return;
    let nextDtype = state.activeDtype;
    if (!state.availableBlobKeys.has(blobKey(nextDim, nextDtype))) {
      nextDtype = 'int8';
    }
    loadAndActivateBlob(nextDim, nextDtype);
  });

  els.dtypeSwitcher.addEventListener('click', (e) => {
    const btn = e.target.closest('.choice-chip');
    if (!btn || btn.disabled) return;
    const nextDtype = btn.dataset.dtype;
    if (!DTYPES.includes(nextDtype) || nextDtype === state.activeDtype) return;
    loadAndActivateBlob(state.activeDim, nextDtype);
  });

  els.clearClusterBtn.addEventListener('click', () => setClusterFilter(null));

  // Layout & Scene Toggles
  els.layoutSemanticBtn.addEventListener('click', () => setLayoutMode('semantic'));
  els.layoutUmapBtn.addEventListener('click', () => setLayoutMode('umap'));
  els.layoutForceBtn.addEventListener('click', () => setLayoutMode('force'));

  // Client-Side UMAP Controls
  els.umapSpaceClusteringBtn.addEventListener('click', () => {
    if (els.umapSpaceClusteringBtn.disabled) return;
    state.umapConfig.space = 'clustering';
    syncUmapControlsUI();
    if (state.layoutMode === 'umap') {
      runClientUmap({ force: false });
    }
  });
  els.umapSpaceSearchBtn.addEventListener('click', () => {
    if (els.umapSpaceSearchBtn.disabled) return;
    state.umapConfig.space = 'search';
    syncUmapControlsUI();
    if (state.layoutMode === 'umap') {
      runClientUmap({ force: false });
    }
  });

  els.umapDim3dBtn.addEventListener('click', () => {
    state.umapConfig.nComponents = 3;
    syncUmapControlsUI();
    if (state.layoutMode === 'umap') {
      runClientUmap({ force: false });
    }
  });
  els.umapDim2dBtn.addEventListener('click', () => {
    state.umapConfig.nComponents = 2;
    syncUmapControlsUI();
    if (state.layoutMode === 'umap') {
      runClientUmap({ force: false });
    }
  });

  els.umapMetricCosineBtn.addEventListener('click', () => {
    state.umapConfig.metric = 'cosine';
    syncUmapControlsUI();
    if (state.layoutMode === 'umap') {
      runClientUmap({ force: false });
    }
  });
  els.umapMetricEuclideanBtn.addEventListener('click', () => {
    state.umapConfig.metric = 'euclidean';
    syncUmapControlsUI();
    if (state.layoutMode === 'umap') {
      runClientUmap({ force: false });
    }
  });

  els.umapNeighborsSlider.addEventListener('input', () => {
    const val = Number(els.umapNeighborsSlider.value);
    state.umapConfig.nNeighbors = val;
    els.umapNeighborsVal.textContent = String(val);
    scheduleUmapRun();
  });

  els.umapMindistSlider.addEventListener('input', () => {
    const val = Number(els.umapMindistSlider.value);
    state.umapConfig.minDist = val;
    els.umapMindistVal.textContent = val.toFixed(2);
    scheduleUmapRun();
  });

  els.umapSpreadSlider.addEventListener('input', () => {
    const val = Number(els.umapSpreadSlider.value);
    state.umapConfig.spread = val;
    els.umapSpreadVal.textContent = val.toFixed(1);
    scheduleUmapRun();
  });

  els.umapRerunBtn.addEventListener('click', () => {
    if (state.umapDebounceId !== null) {
      clearTimeout(state.umapDebounceId);
      state.umapDebounceId = null;
    }
    if (state.layoutMode === 'umap') {
      runClientUmap({ force: true });
    }
  });

  els.umapReseedBtn.addEventListener('click', () => {
    if (state.umapDebounceId !== null) {
      clearTimeout(state.umapDebounceId);
      state.umapDebounceId = null;
    }
    let nextSeed = Math.floor(1 + Math.random() * 9999);
    if (nextSeed === state.umapConfig.seed) {
      nextSeed = (nextSeed % 9999) + 1;
    }
    state.umapConfig.seed = nextSeed;
    syncUmapControlsUI();
    if (state.layoutMode === 'umap') {
      runClientUmap({ force: true });
    }
  });

  const bindToggle = (btn, prop) => {
    btn.addEventListener('click', () => {
      state[prop] = !state[prop];
      btn.classList.toggle('is-on', state[prop]);
      btn.setAttribute('aria-pressed', String(state[prop]));
      refreshVisualState();
    });
  };
  bindToggle(els.toggleExistingBtn, 'showExisting');
  bindToggle(els.toggleSemanticBtn, 'showSemantic');
  bindToggle(els.toggleHalosBtn, 'showHalos');
  bindToggle(els.toggleLabelsBtn, 'showLabels');
  bindToggle(els.toggleAutorotateBtn, 'autoRotate');

  els.resetCameraBtn.addEventListener('click', resetCamera);
  els.openBenchmarkBtn.addEventListener('click', openBenchmarkModal);
  els.panelBenchmarkBtn.addEventListener('click', openBenchmarkModal);
  els.closeBenchmarkBtn.addEventListener('click', closeBenchmarkModal);
  els.benchmarkReloadBtn.addEventListener('click', fetchBenchmarkData);
  els.benchmarkModal.addEventListener('click', (e) => {
    if (e.target === els.benchmarkModal) closeBenchmarkModal();
  });

  els.chartSizeMetric.addEventListener('change', () => {
    if (state.benchmarkData) renderSizeChart(state.benchmarkData.results || []);
  });
  els.chartQualityMetric.addEventListener('change', () => {
    if (state.benchmarkData) renderQualityChart(state.benchmarkData.results || []);
  });

  // Inspector Tabs & Live Search Controls
  els.tabMergedBtn.addEventListener('click', () => setInspectorTab('merged'));
  els.tabLiveSearchBtn.addEventListener('click', () => setInspectorTab('live'));

  els.spaceClusteringBtn.addEventListener('click', () => {
    state.liveSpace = 'clustering';
    els.spaceClusteringBtn.classList.add('is-active');
    els.spaceSearchBtn.classList.remove('is-active');
    runInspectorLiveSearch();
  });
  els.spaceSearchBtn.addEventListener('click', () => {
    state.liveSpace = 'search';
    els.spaceSearchBtn.classList.add('is-active');
    els.spaceClusteringBtn.classList.remove('is-active');
    runInspectorLiveSearch();
  });

  els.liveKSlider.addEventListener('input', () => {
    state.liveK = Number(els.liveKSlider.value);
    els.liveKValue.textContent = String(state.liveK);
    runInspectorLiveSearch();
  });

  els.retryLoadBtn.addEventListener('click', () => {
    loadAndActivateBlob(DEFAULT_DIM, DEFAULT_DTYPE, { allowFallback: true });
  });

  window.addEventListener('beforeunload', cancelActiveUmapRun);

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.benchmarkModal.classList.contains('hidden')) {
        closeBenchmarkModal();
      } else if (!els.inspectorPanel.classList.contains('is-closed')) {
        clearSelection();
      }
    }
  });
}

/* ------------------------------- Bootstrap -------------------------------- */

async function bootstrap() {
  initThreeScene();
  wireEventListeners();
  syncSwitcherUI();
  syncUmapControlsUI();

  // Start collapsed on narrow viewports so 3D graph is visible immediately
  if (window.innerWidth <= 900) {
    els.controlsPanel.classList.add('is-collapsed');
    els.toggleControlsBtn.setAttribute('aria-expanded', 'false');
  }

  // Opportunistically fetch benchmark manifest in background if present
  fetch('blobs/benchmark.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data) {
        state.benchmarkData = data;
        if (Array.isArray(data.blobs_manifest) && data.blobs_manifest.length > 0) {
          state.availableBlobKeys = new Set(
            data.blobs_manifest.map((b) => blobKey(b.dim, b.dtype))
          );
          syncSwitcherUI();
        }
      }
    })
    .catch(() => {});

  await loadAndActivateBlob(DEFAULT_DIM, DEFAULT_DTYPE, { allowFallback: true });
}

bootstrap();
