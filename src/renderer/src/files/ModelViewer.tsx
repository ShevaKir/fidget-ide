import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import {
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Sphere,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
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
  /** STL bytes, binary or ASCII. */
  data: Uint8Array;
  wireframe: boolean;
  onInfo?(info: ModelInfo | null): void;
  /** Reports a model the loader could not read. */
  onError?(): void;
  ref?: Ref<ModelViewerHandle>;
}

/** Colors come from the design tokens, read once from the page. */
function token(name: string): Color {
  return new Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim());
}

/**
 * An STL model with orbit controls. It draws only when something changes, so an open
 * tab costs nothing while nobody touches it.
 */
export function ModelViewer({ data, wireframe, onInfo, onError, ref }: ModelViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<ModelViewerHandle | null>(null);
  const materialRef = useRef<MeshStandardMaterial | null>(null);
  const drawRef = useRef<() => void>(() => {});

  useImperativeHandle(ref, () => ({
    resetCamera: () => handleRef.current?.resetCamera(),
    zoom: (factor) => handleRef.current?.zoom(factor),
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let geometry: BufferGeometry;
    try {
      const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      geometry = new STLLoader().parse(buffer as ArrayBuffer);
    } catch {
      onError?.();
      onInfo?.(null);
      return;
    }
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    const box = geometry.boundingBox ?? new Box3();
    const size = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());
    // Centered over the grid, standing on it: STL is Z-up, as slicers read it.
    geometry.translate(-center.x, -center.y, -box.min.z);

    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    container.append(renderer.domElement);

    const scene = new Scene();
    const camera = new PerspectiveCamera(40, 1, 0.1, 100_000);
    camera.up.set(0, 0, 1);
    scene.add(new HemisphereLight(0xffffff, 0x404040, 1.6));
    const light = new DirectionalLight(0xffffff, 1.4);
    light.position.set(1, -1, 2);
    camera.add(light);
    scene.add(camera);

    const material = new MeshStandardMaterial({
      color: token('--accent'),
      roughness: 0.6,
      metalness: 0.05,
      wireframe,
    });
    materialRef.current = material;
    scene.add(new Mesh(geometry, material));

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
    const resetCamera = () => {
      moved = false;
      fit();
    };
    handleRef.current = {
      resetCamera,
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
      const { clientWidth, clientHeight } = container;
      if (!clientWidth || !clientHeight) return;
      renderer.setSize(clientWidth, clientHeight);
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
      if (moved) draw();
      else fit();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    resetCamera();
    onInfo?.({
      size: { x: size.x, y: size.y, z: size.z },
      triangles: geometry.getAttribute('position').count / 3,
    });

    return () => {
      observer.disconnect();
      controls.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      handleRef.current = null;
      materialRef.current = null;
    };
    // `wireframe` changes the material below, without rebuilding the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => {
    if (!materialRef.current) return;
    materialRef.current.wireframe = wireframe;
    drawRef.current();
  }, [wireframe]);

  return <div ref={containerRef} className={styles.viewer} />;
}
