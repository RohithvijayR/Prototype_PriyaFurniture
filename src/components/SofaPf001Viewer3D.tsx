import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Eye, EyeOff, RotateCcw, RotateCw } from 'lucide-react';
import {
  buildChesterfieldPf001,
  ChesterfieldBuildResult,
} from '../utils/chesterfield3d';

type CameraPresetKey = 'threeQuarter' | 'front' | 'side' | 'back' | 'top';

interface CameraPreset {
  id: CameraPresetKey;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'threeQuarter', label: '3/4 View', position: [1.65, 1.02, 2.38], target: [0, 0.42, 0] },
  { id: 'front', label: 'Front', position: [0, 0.72, 2.75], target: [0, 0.42, 0] },
  { id: 'side', label: 'Side', position: [2.72, 0.76, 0.25], target: [0, 0.42, 0] },
  { id: 'back', label: 'Back', position: [-1.4, 0.92, -2.42], target: [0, 0.42, 0] },
  { id: 'top', label: 'Top', position: [0, 2.75, 0.95], target: [0, 0.35, 0] },
];

export interface SofaPf001Viewer3DProps {
  variantId?: string;
  imageUrl?: string;
  colorName: string;
  colorHex: string;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl =
      (probe.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (probe.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return true;
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugExt) {
      const rendererStr = String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) || '');
      if (/swiftshader|llvmpipe|software|mesa|microsoft basic render/i.test(rendererStr)) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

export function SofaPf001Viewer3D({
  variantId,
  imageUrl,
  colorName,
  colorHex,
}: SofaPf001Viewer3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sofaRef = useRef<ChesterfieldBuildResult | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const applyPresetRef = useRef<((preset: CameraPreset) => void) | null>(null);
  const setAutoRotateRef = useRef<((enabled: boolean) => void) | null>(null);

  const [activePreset, setActivePreset] = useState<CameraPresetKey>('threeQuarter');
  const [autoRotate, setAutoRotate] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [isSoftGl, setIsSoftGl] = useState(false);

  // Keep latest variant props in ref for initial scene creation without recreating WebGL on swatch click
  const initialVariantRef = useRef({ colorHex, variantId, imageUrl });
  initialVariantRef.current = { colorHex, variantId, imageUrl };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const softwareGl = detectSoftwareWebGL();
    setIsSoftGl(softwareGl);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !softwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('3D preview requires WebGL, which is unavailable in this browser.');
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    renderer.setPixelRatio(softwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !softwareGl;
    if (!softwareGl) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    renderer.domElement.className = 'block w-full h-full touch-none outline-none cursor-grab active:cursor-grabbing';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#FFFFFF');

    // Studio IBL via RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Camera framed on PF 001 Chesterfield 3-seater
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
    const initialPreset = CAMERA_PRESETS[0];
    camera.position.set(...initialPreset.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialPreset.target);
    controls.enableDamping = !softwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 1.6;
    controls.maxDistance = 4.6;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 1.35;
    controls.update();

    // Softbox studio lighting calibrated to the white-background catalogue photographs
    const hemiLight = new THREE.HemisphereLight('#FFFFFF', '#EFECE7', 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFFBF5', 1.55);
    keyLight.position.set(2.4, 4.6, 3.2);
    if (!softwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 12;
      keyLight.shadow.camera.left = -2;
      keyLight.shadow.camera.right = 2;
      keyLight.shadow.camera.top = 1.6;
      keyLight.shadow.camera.bottom = -1.6;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#F2F6FF', 0.72);
    fillLight.position.set(-3.0, 2.5, 2.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#FFFFFF', 0.72);
    rimLight.position.set(-0.4, 2.8, -3.4);
    scene.add(rimLight);

    // Build PF 001 Chesterfield sofa with real photo-sampled leather texture
    const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
    const builtSofa = buildChesterfieldPf001(
      initialVariantRef.current.variantId,
      initialVariantRef.current.imageUrl,
      initialVariantRef.current.colorHex,
      maxAnisotropy,
      () => requestRenderRef.current?.()
    );
    sofaRef.current = builtSofa;
    scene.add(builtSofa.group);

    // Smooth camera preset transition state
    let goalPos: THREE.Vector3 | null = null;
    let goalTarget: THREE.Vector3 | null = null;

    // Coalesced on-demand rendering loop with software-WebGL afterDraw pacing
    let disposed = false;
    let rafId: number | null = null;
    let softTimerId: number | null = null;
    let renderPending = false;
    let needsAnotherFrame = false;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      if (softwareGl) {
        renderer.getContext().finish();
        softTimerId = window.setTimeout(cb, 32);
      } else {
        rafId = window.requestAnimationFrame(cb);
      }
    };

    const drawFrame = () => {
      renderPending = false;
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.08);
      lastTime = now;

      let keepRunning = false;

      if (goalPos && goalTarget) {
        if (softwareGl) {
          camera.position.copy(goalPos);
          controls.target.copy(goalTarget);
          goalPos = null;
          goalTarget = null;
        } else {
          const lambda = 7.5;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, goalPos.x, lambda, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, goalPos.y, lambda, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, goalPos.z, lambda, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, goalTarget.x, lambda, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, goalTarget.y, lambda, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, goalTarget.z, lambda, dt);

          if (
            camera.position.distanceTo(goalPos) < 0.008 &&
            controls.target.distanceTo(goalTarget) < 0.008
          ) {
            camera.position.copy(goalPos);
            controls.target.copy(goalTarget);
            goalPos = null;
            goalTarget = null;
          } else {
            keepRunning = true;
          }
        }
      }

      const controlsChanged = controls.update();
      if (controlsChanged || controls.autoRotate) {
        keepRunning = true;
      }

      renderer.render(scene, camera);

      if (keepRunning || needsAnotherFrame) {
        needsAnotherFrame = false;
        renderPending = true;
        afterDraw(drawFrame);
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderPending) {
        needsAnotherFrame = true;
        return;
      }
      renderPending = true;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(drawFrame);
    };

    requestRenderRef.current = requestRender;

    applyPresetRef.current = (preset: CameraPreset) => {
      goalPos = new THREE.Vector3(...preset.position);
      goalTarget = new THREE.Vector3(...preset.target);
      requestRender();
    };

    setAutoRotateRef.current = (enabled: boolean) => {
      controls.autoRotate = enabled && !softwareGl;
      if (controls.autoRotate) {
        goalPos = null;
        goalTarget = null;
      }
      requestRender();
    };

    // Cancel camera tween if user manually interacts
    const handleControlStart = () => {
      goalPos = null;
      goalTarget = null;
    };
    const handleControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('change', handleControlChange);

    // Responsive sizing via ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || disposed) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 280);
      const h = Math.max(Math.floor(entry.contentRect.height), 220);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    });
    resizeObserver.observe(container);

    // Trigger initial render
    requestRender();

    return () => {
      disposed = true;
      requestRenderRef.current = null;
      applyPresetRef.current = null;
      setAutoRotateRef.current = null;
      sofaRef.current = null;

      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (softTimerId !== null) window.clearTimeout(softTimerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('change', handleControlChange);
      controls.dispose();
      builtSofa.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Reactively sync PF 001 real photo texture, colour & nailhead trim without recreating WebGL
  useEffect(() => {
    if (!sofaRef.current) return;
    sofaRef.current.applyVariant(variantId, imageUrl, colorHex, () => {
      requestRenderRef.current?.();
    });
  }, [colorHex, variantId, imageUrl]);

  const handleSelectPreset = (preset: CameraPreset) => {
    setActivePreset(preset.id);
    applyPresetRef.current?.(preset);
  };

  const handleResetView = () => {
    const defaultPreset = CAMERA_PRESETS[0];
    setActivePreset(defaultPreset.id);
    setAutoRotate(false);
    setAutoRotateRef.current?.(false);
    applyPresetRef.current?.(defaultPreset);
  };

  const handleToggleAutoRotate = () => {
    setAutoRotate((prev) => {
      const next = !prev;
      setAutoRotateRef.current?.(next);
      return next;
    });
  };

  if (webglError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-white text-center px-6">
        <p className="text-sm font-medium text-[#202735] mb-1">3D Preview Unavailable</p>
        <p className="text-xs text-[#586070] max-w-sm">{webglError}</p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full bg-white select-none">
      {/* Isolated WebGL mount container */}
      <div
        ref={mountRef}
        className="w-full h-full"
        role="img"
        aria-label={`Interactive 3D model of Priya Furniture PF 001 Classic Chesterfield 3-Seater Sofa in ${colorName}. Drag to rotate and scroll to zoom.`}
      />

      {/* Minimal top-left active finish caption (solid crisp pill, zero backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-[#D9CBB8]/90 shadow-xs">
        <span className="text-[11px] font-medium text-[#202735]">PF 001 · {colorName}</span>
        <span className="hidden sm:inline text-[11px] text-[#586070]">· Drag to orbit</span>
      </div>

      {/* Collapsible compact bottom control dock (zero backdrop-filter, zero side overlays) */}
      <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-end justify-between gap-2 pointer-events-none">
        {controlsVisible ? (
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white border border-[#D9CBB8]/90 shadow-sm">
            {CAMERA_PRESETS.map((preset) => {
              const isSelected = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  aria-pressed={isSelected}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#202735] text-white'
                      : 'bg-[#FAF7F2] text-[#202735] hover:bg-[#EFE7DA]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}

            <span className="w-px h-4 bg-[#D9CBB8]/80 mx-0.5" aria-hidden="true" />

            {!isSoftGl && (
              <button
                type="button"
                onClick={handleToggleAutoRotate}
                aria-pressed={autoRotate}
                title={autoRotate ? 'Pause rotation' : 'Auto-rotate 360°'}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors cursor-pointer ${
                  autoRotate
                    ? 'bg-[#9B4D17] text-white'
                    : 'bg-[#FAF7F2] text-[#202735] hover:bg-[#EFE7DA]'
                }`}
              >
                <RotateCw className="w-3 h-3" aria-hidden="true" />
                <span className="hidden sm:inline">{autoRotate ? 'Spinning' : 'Spin'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleResetView}
              title="Reset camera angle"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg bg-[#FAF7F2] text-[#202735] hover:bg-[#EFE7DA] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>
        ) : (
          <span />
        )}

        <button
          type="button"
          onClick={() => setControlsVisible((v) => !v)}
          aria-label={controlsVisible ? 'Hide 3D controls' : 'Show 3D controls'}
          className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white border border-[#D9CBB8]/90 text-[11px] font-medium text-[#202735] hover:bg-[#FAF7F2] shadow-sm transition-colors cursor-pointer"
        >
          {controlsVisible ? (
            <>
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Hide</span>
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Controls</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
