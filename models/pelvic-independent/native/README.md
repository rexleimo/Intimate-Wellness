# Experimental native mechanics adapters

This plugin is an isolated candidate for SOFA 26.06. It is not the accepted tissue backend and does not establish full prop loading.

The constitutive dissipation is `R = beta*V*(mu*Edot:Edot + lambda*tr(Edot)^2/2)`, with `Edot = sym(F^T Fdot)`. Thus `D = beta*V*B^T C B` is positive semidefinite for the declared moduli. Rigid translations and instantaneous rotations have zero internal drag. The scalar beta remains 0.01 s; the finite-strain law changes explicitly from tangent Rayleigh damping.

The native component implements force, differential force and both legacy/current velocity-matrix assembly. Geometry is lagged within each implicit velocity solve; a converged nonlinear solve is not claimed. The Python kernel supplies an independent matrix/power reference for tests.

Build with the existing MSVC x64 toolchain and CMake 3.31.10 in `.venv4`. Boost 1.87 headers and Eigen 3.4 headers are downloaded by CMake and checked against pinned SHA256 digests. No SOFA runtime binaries are replaced.

```text
node models/pelvic-independent/run-python.mjs -m pip install cmake==3.31.10
node models/pelvic-independent/run-python.mjs -m cmake -S native -B native/build -A x64 -DCMAKE_PREFIX_PATH=E:/coding/nswt/models/pelvic-independent/runtime/SOFA_v26.06.00_Win64/SOFA_v26.06.00_Win64
node models/pelvic-independent/run-python.mjs -m cmake --build native/build --config Release
node models/pelvic-independent/run-python.mjs test-sofa-viscosity.py
```

The standalone native-step regression compares against `(M + dt*D) v_next = M v` and rejects missing implicit damping. Positive power, rigid-motion invariance and native-step tests must pass before this candidate is used in a contact experiment.

## Rigid joint matrix adapter

`PelvicRod.dll` adds `AssembledJointSpringForceField`, a subclass of SOFA's existing `JointSpringForceField<Rigid3d>`. The bundled component supplies force and differential force but no sparse stiffness assembly. Its matrix-free `GraphScattered` path cannot be used by the installed native constraint-correction components. The adapter assembles columns through the existing `addSpringDForce`; it does not introduce a second spring force law. Its scope is one rigid state and zero joint damping, checked at initialization. It supplies both legacy and current stiffness matrix APIs.

`test-sofa-prop.py` compares five implicit steps under nonzero joint rotation/angular velocity with the original component's matrix-free integration. It separately checks exact original-S surface transport, 28-link length bounds and end-to-end axial acceleration against total lumped mass. These tests pass; full surface contact and anatomical loading require separate evidence. Rigid masses live in separate child nodes, since SOFA permits one mass component per node. Spring/constraint contributions still assemble on the shared rigid mechanical state.

```text
node models/pelvic-independent/run-python.mjs -m cmake --build native/build --config Release --target PelvicRod
node models/pelvic-independent/run-python.mjs test-sofa-prop.py
```
