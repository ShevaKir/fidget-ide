import { Mesh, type Material, type MeshStandardMaterial, type Object3D } from 'three';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

/** 3D formats the view shows (0.3.3 and after). */
export type ModelFormat = 'stl' | 'obj' | '3mf' | 'glb' | 'gltf' | 'ply';

function arrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

/**
 * Reads a model into one object. Formats without colors get `material`; 3MF and glTF
 * keep their own. Everything ends up Z-up, as slicers and CAD show it.
 */
export async function loadModel(
  data: Uint8Array,
  format: ModelFormat,
  material: MeshStandardMaterial,
): Promise<Object3D> {
  switch (format) {
    case 'stl':
    case 'ply': {
      const loader = format === 'stl' ? new STLLoader() : new PLYLoader();
      const geometry = loader.parse(arrayBuffer(data));
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
      return new Mesh(geometry, material);
    }
    case '3mf':
      return new ThreeMFLoader().parse(arrayBuffer(data));
    case 'obj': {
      const group = new OBJLoader().parse(new TextDecoder().decode(data));
      group.traverse((child) => {
        if (child instanceof Mesh) {
          if (!child.geometry.getAttribute('normal')) child.geometry.computeVertexNormals();
          child.material = material;
        }
      });
      // Most tools export OBJ Y-up.
      group.rotation.x = Math.PI / 2;
      return group;
    }
    case 'glb':
    case 'gltf': {
      // A .gltf that points to separate .bin or texture files fails here: only
      // self-contained files load, the rest shows "cannot be read".
      const gltf = await new GLTFLoader().parseAsync(arrayBuffer(data), '');
      gltf.scene.rotation.x = Math.PI / 2;
      return gltf.scene;
    }
  }
}

/** Every material in the model, to switch wireframe and to free them. */
export function materialsOf(object: Object3D): Material[] {
  const found = new Set<Material>();
  object.traverse((child) => {
    if (child instanceof Mesh) {
      for (const material of [child.material].flat()) found.add(material as Material);
    }
  });
  return [...found];
}

export function triangleCount(object: Object3D): number {
  let count = 0;
  object.traverse((child) => {
    if (child instanceof Mesh) {
      const index = child.geometry.getIndex();
      count += (index ? index.count : child.geometry.getAttribute('position').count) / 3;
    }
  });
  return count;
}
