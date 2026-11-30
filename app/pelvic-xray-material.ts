import { Mesh, type BufferGeometry, type Material, type MeshStandardMaterial } from 'three';

export function styleXrayTissue(material: MeshStandardMaterial) {
  material.forceSinglePass = true;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      #ifndef OPAQUE
        vec3 viewAxis = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        float edge = pow(1.0 - clamp(abs(dot(normal, viewAxis)), 0.0, 1.0), 1.55);
        diffuseColor.a *= mix(0.30, 1.15, edge);
        outgoingLight += diffuseColor.rgb * (0.10 + 0.38 * edge);
      #endif
      #include <opaque_fragment>
    `);
  };
}

export function createXrayMoldOverlay(mesh: Mesh<BufferGeometry, Material>) {
  const material = mesh.material.clone();
  material.transparent = true;
  material.depthWrite = false;
  material.opacity = 1;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 viewAxis = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
      float edge = pow(1.0 - clamp(abs(dot(normal, viewAxis)), 0.0, 1.0), 1.7);
      diffuseColor.a = mix(0.37, 0.73, edge);
      outgoingLight += vec3(0.30, 0.41, 0.49) * edge;
      #include <opaque_fragment>
    `);
  };
  const overlay = new Mesh(mesh.geometry, material);
  overlay.frustumCulled = false;
  overlay.renderOrder = 6.5;
  return overlay;
}
