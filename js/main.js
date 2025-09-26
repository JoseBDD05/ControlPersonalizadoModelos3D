import * as THREE from 'three';
import Stats from 'three/addons/libs/stats.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GUI } from 'three/addons/libs/lil-gui.module.min.js';

const manager = new THREE.LoadingManager();
let camera, scene, renderer, stats, loader;
let model, mixer, guiMorphsFolder;
let clock = new THREE.Clock();

// === Config ===
const ANIM_LIST = [
  { name: 'Angry',           url: 'models/fbx/anims/Angry.fbx' },
  { name: 'Defeated',        url: 'models/fbx/anims/Defeated.fbx' },
  { name: 'Sitting Clap',    url: 'models/fbx/anims/Sitting Clap.fbx' },
  { name: 'Sitting Yell',    url: 'models/fbx/anims/Sitting Yell.fbx' },
  { name: 'Arm Stretching',  url: 'models/fbx/anims/Arm Stretching.fbx' },
];

const params = {
  animation: ANIM_LIST[0].name,
  timeScale: 1.0,
  crossfade: 0.35
};

const actions = {};
let activeAction = null;

init();

function init() {
  const container = document.createElement('div');
  document.body.appendChild(container);

  camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 2000);
  camera.position.set(100, 200, 300);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa0a0a0);
  scene.fog = new THREE.Fog(0xa0a0a0, 200, 1000);

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 5);
  hemiLight.position.set(0, 200, 0);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 5);
  dirLight.position.set(0, 200, 100);
  dirLight.castShadow = true;
  dirLight.shadow.camera.top = 180;
  dirLight.shadow.camera.bottom = -100;
  dirLight.shadow.camera.left = -120;
  dirLight.shadow.camera.right = 120;
  scene.add(dirLight);

  // ground
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2000, 2000),
    new THREE.MeshPhongMaterial({ color: 0x999999, depthWrite: false })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  scene.add(mesh);

  const grid = new THREE.GridHelper(2000, 20, 0x000000, 0x000000);
  grid.material.opacity = 0.2;
  grid.material.transparent = true;
  scene.add(grid);

  loader = new FBXLoader(manager);

  // 1) Cargar personaje base (WITH SKIN en Mixamo)
  loadCharacter('models/fbx/character.fbx').then(() => {
    // 2) Cargar animaciones (WITHOUT SKIN en Mixamo)
    loadAllAnimations(ANIM_LIST).then(() => {
      fadeToAction(params.animation, 0.0);
    });
  });

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setAnimationLoop(animate);
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 100, 0);
  controls.update();

  window.addEventListener('resize', onWindowResize);

  // stats
  stats = new Stats();
  container.appendChild(stats.dom);

  // GUI
  const gui = new GUI();
  gui.add(params, 'animation', ANIM_LIST.map(a => a.name)).name('Animación').onChange(name => {
    fadeToAction(name, params.crossfade);
  });
  gui.add(params, 'timeScale', 0.1, 2.0, 0.05).name('Velocidad').onChange(v => {
    if (mixer) mixer.timeScale = v;
  });
  gui.add(params, 'crossfade', 0.0, 2.0, 0.05).name('Transición (s)');
  guiMorphsFolder = gui.addFolder('Morphs').hide();

  // === TECLAS 1–5 PARA CAMBIO DE ANIMACIÓN ===
  window.addEventListener('keydown', (e) => {
    const idx = parseInt(e.key, 10) - 1;
    if (idx >= 0 && idx < ANIM_LIST.length) {
      const name = ANIM_LIST[idx].name;
      console.log(`▶ Cambio a animación: ${name}`);
      params.animation = name;
      fadeToAction(name, params.crossfade);
    }
  });
}

function loadCharacter(url) {
  return new Promise((resolve, reject) => {
    loader.load(url, (group) => {
      if (model) {
        disposeObject(model);
        scene.remove(model);
      }

      model = group;
      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;

          if (child.morphTargetDictionary) {
            guiMorphsFolder.show();
            const meshFolder = guiMorphsFolder.addFolder(child.name || child.uuid);
            Object.keys(child.morphTargetDictionary).forEach((key) => {
              meshFolder.add(child.morphTargetInfluences, child.morphTargetDictionary[key], 0, 1, 0.01);
            });
          }
        }
      });

      mixer = new THREE.AnimationMixer(model);
      mixer.timeScale = params.timeScale;
      scene.add(model);
      resolve();
    }, undefined, reject);
  });
}

function loadAllAnimations(list) {
  return Promise.all(list.map(item => loadAnimation(item.name, item.url)));
}

function loadAnimation(name, url) {
  return new Promise((resolve, reject) => {
    loader.load(url, (animFbx) => {
      if (!animFbx.animations || animFbx.animations.length === 0) {
        console.warn(`[Anim] "${name}" no trae clips`);
        resolve();
        return;
      }
      const clip = animFbx.animations[0];
      const action = mixer.clipAction(clip);
      action.clampWhenFinished = false;
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.enabled = true;
      action.setEffectiveWeight(1);
      actions[name] = action;
      resolve();
    }, undefined, reject);
  });
}

function fadeToAction(name, duration = 0.35) {
  const nextAction = actions[name];
  if (!nextAction) return;

  if (activeAction === nextAction) {
    nextAction.reset().play();
    return;
  }

  if (activeAction) {
    activeAction.crossFadeTo(nextAction.reset().play(), duration, false);
  } else {
    nextAction.reset().play();
  }
  activeAction = nextAction;
}

function disposeObject(root) {
  root.traverse((child) => {
    if (child.isSkinnedMesh) {
      child.skeleton?.dispose?.();
    }
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach(m => {
        m.map?.dispose?.();
        m.dispose?.();
      });
    }
    if (child.geometry) child.geometry.dispose();
  });
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate() {
  const delta = clock.getDelta();
  if (mixer) mixer.update(delta);
  renderer.render(scene, camera);
  stats.update();
}
