import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import {
  Box3,
  Color,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  type Material,
  type Object3D,
  PerspectiveCamera,
  Scene,
  Sphere,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { loadModel, materialsOf, triangleCount, type ModelFormat } from './modelLoaders';
import styles from './ModelViewer.module.css';

export interface ModelInfo {
  /** Bounding box size; STL has no units, 3D printing reads them as millimetres. */
  size: { x: number; y: number; z: number };
  triangles: number;
}

export interface ModelViewerHandle {
  resetCamera(): void;
  zoom(factor: number): void;
}

interface ModelViewerProps {
  data: Uint8Array;
  format: ModelFormat;
  wireframe: boolean;
  onInfo?(info: ModelInfo | null): void;
  /** Reports a model the loader could not read. */
  onError?(): void;
  ref?: Ref<ModelViewerHandle>;
}

function setWireframe(material: Material, on: boolean) {
  if ('wireframe' in material) (material as MeshStandardMaterial).wireframe = on;
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

/** Colors come from the design tokens, read once from the page. */
function token(name: string): Color {
  return new Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim());
}

/**
 * A 3D model with orbit controls. It draws only when something changes, so an open
 * tab costs nothing while nobody touches it.
 */
export function ModelViewer({ data, format, wireframe, onInfo, onError, ref }: ModelViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<ModelViewerHandle | null>(null);
  const materialsRef = useRef<Material[]>([]);
  const wireframeRef = useRef(wireframe);
  const drawRef = useRef<() => void>(() => {});

  useImperativeHandle(ref, () => ({
    resetCamera: () => handleRef.current?.resetCamera(),
    zoom: (factor) => handleRef.current?.zoom(factor),
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let cleanup = () => {};

    const material = new MeshStandardMaterial({
      color: token('--accent'),
      roughness: 0.6,
      metalness: 0.05,
    });

    // Most loaders parse in one go on this thread: the spinner gets two frames to appear first.
    void nextPaint()
      .then(() =>
        disposed ? Promise.reject(new Error('disposed')) : loadModel(data, format, material),
      )
      .then(
        (model) => {
          if (disposed) return;
          cleanup = show(container, model, material);
        },
        () => {
          if (disposed) return;
          material.dispose();
          onError?.();
          onInfo?.(null);
        },
      );

    function show(target: HTMLDivElement, model: Object3D, ownMaterial: MeshStandardMaterial) {
      model.updateMatrixWorld(true);
      const box = new Box3().setFromObject(model);
      const size = box.getSize(new Vector3());
      const center = box.getCenter(new Vector3());
      // Centered over the grid, standing on it.
      model.position.set(-center.x, -center.y, -box.min.z);
      const materials = materialsOf(model);
      materialsRef.current = materials;
      for (const item of materials) setWireframe(item, wireframeRef.current);

      const renderer = new WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(window.devicePixelRatio);
      target.append(renderer.domElement);

      const scene = new Scene();
      const camera = new PerspectiveCamera(40, 1, 0.1, 100_000);
      camera.up.set(0, 0, 1);
      scene.add(new HemisphereLight(0xffffff, 0x404040, 1.6));
      const light = new DirectionalLight(0xffffff, 1.4);
      light.position.set(1, -1, 2);
      camera.add(light);
      scene.add(camera);
      scene.add(model);

      const span = Math.max(size.x, size.y, 1);
      const grid = new GridHelper(span * 1.6, 16, token('--border-control'), token('--border'));
      grid.rotation.x = Math.PI / 2;
      scene.add(grid);

      const controls = new OrbitControls(camera, renderer.domElement);
      const draw = () => renderer.render(scene, camera);
      drawRef.current = draw;
      controls.addEventListener('change', draw);
      // Until the user moves the camera, a resized view frames the model again.
      let moved = false;
      controls.addEventListener('start', () => {
        moved = true;
      });

      const sphere = new Sphere(new Vector3(0, 0, size.z / 2), size.length() / 2 || 1);
      const fit = () => {
        // The narrower of the two view angles decides: a tall, thin view needs more distance.
        const vertical = (camera.fov * Math.PI) / 360;
        const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
        const distance = sphere.radius / Math.sin(Math.min(vertical, horizontal));
        const direction = new Vector3(1, -1.2, 0.9).normalize();
        camera.position.copy(sphere.center).addScaledVector(direction, distance * 1.15);
        controls.target.copy(sphere.center);
        controls.update();
        draw();
      };
      handleRef.current = {
        resetCamera: () => {
          moved = false;
          fit();
        },
        zoom: (factor) => {
          moved = true;
          const offset = camera.position
            .clone()
            .sub(controls.target)
            .multiplyScalar(1 / factor);
          camera.position.copy(controls.target).add(offset);
          controls.update();
          draw();
        },
      };

      const resize = () => {
        const { clientWidth, clientHeight } = target;
        if (!clientWidth || !clientHeight) return;
        renderer.setSize(clientWidth, clientHeight);
        camera.aspect = clientWidth / clientHeight;
        camera.updateProjectionMatrix();
        if (moved) draw();
        else fit();
      };
      const observer = new ResizeObserver(resize);
      observer.observe(target);
      resize();
      onInfo?.({ size: { x: size.x, y: size.y, z: size.z }, triangles: triangleCount(model) });

      return () => {
        observer.disconnect();
        controls.dispose();
        model.traverse((child) => {
          if (child instanceof Mesh) child.geometry.dispose();
        });
        for (const item of materials) item.dispose();
        ownMaterial.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        handleRef.current = null;
        materialsRef.current = [];
      };
    }

    return () => {
      disposed = true;
      cleanup();
    };
    // `wireframe` changes the materials below, without rebuilding the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, format]);

  useEffect(() => {
    wireframeRef.current = wireframe;
    for (const item of materialsRef.current) setWireframe(item, wireframe);
    drawRef.current();
  }, [wireframe]);

  return <div ref={containerRef} className={styles.viewer} />;
}
