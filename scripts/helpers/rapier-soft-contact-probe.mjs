import { RAPIER as R, initializePelvicWasm } from '../../app/pelvic-wasm-runtime.ts';

/** Identical open tube and motion for each shape. Sampled separation is measured geometrically, outside contact solving. */
export async function probeNativeSoftContact(shape) {
  await initializePelvicWasm();
  const world = new R.World({ x: 0, y: 0, z: 0 }), started = performance.now();
  try {
    world.timestep = 1 / 240;
    world.integrationParameters.numSolverIterations = 12;
    world.integrationParameters.contact_natural_frequency = 2000;
    world.integrationParameters.normalizedAllowedLinearError = 0.000005;
    const points = [], faces = [], edges = [], sides = 12, rows = 5;
    for (let row = 0; row < rows; row++) for (let side = 0; side < sides; side++) {
      const angle = side * 2 * Math.PI / sides;
      points.push(Math.cos(angle) * 0.003, Math.sin(angle) * 0.003, row * 0.005);
      const a = row * sides + side, b = row * sides + (side + 1) % sides;
      edges.push(a, b);
      if (row) { const c = a - sides, d = b - sides; edges.push(c, a, c, b); faces.push(c, a, b, c, b, d); }
    }
    const soft = world.createSoftBody(new R.SoftBodyDesc(Float32Array.from(points)).setEdges(Uint32Array.from(edges)).setSurface(Uint32Array.from(faces))
      .setParticleMass(0.001).setParticleRadius(0.00015).setSoftness(30, 1).setLinearDamping(20)
      .setPinnedParticles(Array.from({ length: sides }, (_value, index) => (rows - 1) * sides + index)).setOriented(false));
    const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0, -0.01));
    const vertices = [];
    for (let row = 0; row <= 12; row++) for (let side = 0; side < 48; side++) {
      const theta = row * Math.PI / 12, angle = side * 2 * Math.PI / 48;
      vertices.push(0.004 * Math.sin(theta) * Math.cos(angle), 0.004 * Math.sin(theta) * Math.sin(angle), 0.004 * Math.cos(theta));
    }
    const desc = shape === 'ball' ? R.ColliderDesc.ball(0.004) : shape === 'hull' ? R.ColliderDesc.convexHull(Float32Array.from(vertices)) :
      shape === 'capsule' ? R.ColliderDesc.capsule(0.002, 0.004) : shape === 'cone' ?
        R.ColliderDesc.cone(0.004, 0.004).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }) : undefined;
    if (!desc) throw new Error(`Invalid probe shape: ${shape}`);
    const collider = world.createCollider(desc.setContactSkin(0.00015), body);
    // Independent convex half-space test, using the actual hull planes rather than engine contact distances.
    const planes = [];
    if (shape === 'hull') {
      const p = collider.vertices(), indices = collider.indices();
      for (let face = 0; face < indices.length; face += 3) {
        const [a, b, c] = Array.from(indices.slice(face, face + 3), index => Array.from(p.slice(index * 3, index * 3 + 3)));
        const u = b.map((value, axis) => value - a[axis]), v = c.map((value, axis) => value - a[axis]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], norm = Math.hypot(...n);
        if (norm > 1e-12) planes.push({ a, n: n.map(value => value / norm) });
      }
    }
    const localGap = ([x, y, z]) => {
      if (shape === 'ball') return Math.hypot(x, y, z) - 0.004;
      if (shape === 'capsule') return Math.hypot(x, Math.max(Math.abs(y) - 0.002, 0), z) - 0.004;
      if (shape === 'cone') return Math.max(-z - 0.004, (Math.hypot(x, y) + 0.5 * z - 0.002) / Math.sqrt(1.25));
      return Math.max(...planes.map(({ a, n }) => (x - a[0]) * n[0] + (y - a[1]) * n[1] + (z - a[2]) * n[2]));
    };
    let maximumPenetration = 0, firstRejectedStep = null, finalGap = Infinity;
    for (let step = 0; step < 120; step++) {
      body.setNextKinematicTranslation({ x: 0, y: 0, z: -0.01 + Math.min(step, 60) * 0.00015 }); world.step();
      const positions = soft.particlePositions(), origin = body.translation();
      const samples = Array.from({ length: positions.length / 3 }, (_value, index) => Array.from(positions.slice(index * 3, index * 3 + 3)));
      for (let face = 0; face < faces.length; face += 3) {
        const indices = faces.slice(face, face + 3);
        samples.push([0, 1, 2].map(axis => indices.reduce((sum, node) => sum + positions[node * 3 + axis] / 3, 0)));
        for (let edge = 0; edge < 3; edge++) samples.push([0, 1, 2].map(axis =>
          (positions[indices[edge] * 3 + axis] + positions[indices[(edge + 1) % 3] * 3 + axis]) / 2));
      }
      finalGap = Math.min(...samples.map(([x, y, z]) => localGap([x - origin.x, y - origin.y, z - origin.z])));
      maximumPenetration = Math.max(maximumPenetration, -finalGap);
      if (firstRejectedStep === null && finalGap < -0.0001) firstRejectedStep = step;
    }
    return { shape, steps: 120, physicalSeconds: 0.5, milliseconds: performance.now() - started, maximumPenetration, firstRejectedStep, finalGap };
  } finally { world.free(); }
}
