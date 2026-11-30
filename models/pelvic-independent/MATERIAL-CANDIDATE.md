# Finite-extensibility reference and adoption boundary

Decision: **Build an isolated mathematical reference; do not adopt it in the pelvic scene yet.** The full original-S run has a material-limit failure and conspicuous loaded deformation, while anatomical support is incomplete. A new constitutive parameter cannot substitute for that missing structure.

## Search and model selection

The installed SOFA 26.06 materials include `BoyceAndArruda` and `Ogden`, but no Gent implementation. The installed Boyce–Arruda implementation uses a finite polynomial in the first invariant; it does not provide an exact singular limiting-extension boundary. Reusing it would not implement the proposed law.

The [COMSOL hyperelastic material reference](https://doc.comsol.com/6.4/doc/com.comsol.help.sme/sme_ug_theory.06.031.html) describes Gent's limiting-invariant model and its compressible isochoric/volumetric split. The original model is A. N. Gent, “A New Constitutive Relation for Rubber,” Rubber Chemistry and Technology 69 (1996), 59–61. These sources motivate a mathematical candidate, not calibration for vaginal tissue.

```text
J = det(F) > 0
Ibar = J^(-2/3) * (F:F)
q = 1 - (Ibar - 3)/Jm > 0
W = -mu*Jm/2 * log(q) + K/4 * (J^2 - 1 - 2*log(J))
mu = E/(2*(1+nu)), K = E/(3*(1-2*nu))
```

Energy is per reference volume, stress is its first Piola derivative, and `tangent(F,H)` is the exact directional derivative of stress. Invalid J or q raises an error. No eigenvalue projection, stress clipping or continuation beyond the logarithm domain is used. Small-strain E and nu match the declared material inputs. At finite deformation this law differs from SOFA's current compressible Neo-Hookean law even as Jm tends to infinity, because the volumetric/isochoric split differs.

Jm limits an isochoric invariant, not maximum principal stretch. Pure dilation `F=3I` has `Ibar=3`: finite Gent energy is possible while maximum stretch is 3, above the current vaginal gate of 2.2. A regression explicitly checks this counterexample. Existing principal-stretch and positive-volume gates would remain necessary with any Gent implementation.

## Completed checks

```text
node models/pelvic-independent/run-python.mjs -m unittest -v test_gent_candidate
node models/pelvic-independent/run-python.mjs verify-gent-candidate.py --snapshot output/frozen-sofa-c7a5b7a5116e
```

Six tests pass: undeformed stress/energy and small-strain moduli for all three regions; finite-difference energy/stress/tangent agreement; frame objectivity, material isotropy and Hessian symmetry; closed-form simple-shear stress and stiffening near the domain boundary; rejection of invalid parameters/deformation; and the principal-stretch counterexample.

Three force-driven affine simple-shear specimens start at rest, load from 0.02 to 0.52 s, then release and evolve to 2 s without a recovery target. All use E=20 kPa, nu=0.45, a 10 mm height, 100 mm² area, 2.068966 N applied force, and the analytic simple-shear reduction of the existing Green-strain-rate viscosity plus mass drag. Only Jm varies over `[2, 5, 20]`, an exploratory dimensionless sweep. Peak displacements are 11.196330, 15.529364 and 21.453653 mm. All recover below the specimen's 1-micrometre check, have decreasing free energy after release and relative integrated work/energy residual below 4e-10. Residual displacements far below integration tolerances are not measurements at that precision.

These specimens have one affine shear degree of freedom and constrained normal motion. They are neither a tetrahedral/native-SOFA assembly test nor a tissue/contact/full-loading test. They verify mathematical consistency and passive release in that narrow setting only.

Postprocessing old accepted geometry gives maximum vaginal `Ibar-3 = 3.068376266`. Jm=2 would put 38 existing cells outside its domain; Jm=5 or 20 would not. This is sensitivity of retained Neo-Hookean coordinates, not a new equilibrium or evidence favoring either value. No parameter is selected. Raw results, library versions and code/input hashes are in `output/gent-candidate-diagnostic.json`.

## Anatomical boundary work precedes adoption

The [multi-compartment pelvic model](https://pmc.ncbi.nlm.nih.gov/articles/PMC4459898/) includes anterior/posterior support and attachment structures. The [whole pelvic support-system study](https://pmc.ncbi.nlm.nih.gov/articles/PMC9393536/) includes vagina, uterus, bladder, rectum, cardinal/uterosacral ligaments, levator ani, perineal body and pelvis. These support the need to model attachments and organ interactions explicitly. Their pressure-driven prolapse experiments do not calibrate this prop-loading experiment, so their outcome measurements are not adopted as thresholds.

The next independent revision needs named attachment regions and pelvic anchor geometry; directional attachment mechanics; explicit neighboring-organ contact and bone boundaries; force/reaction/energy accounting; and static plus loaded inspection. Positions, materials and attachment parameters must distinguish authored assumptions from reference measurements. Added structures must participate in physics, not only rendering.

A selected material candidate then requires parameter provenance or explicit sensitivity evidence, native force/tangent equivalence, domain-safe stepping without relaxing rejection gates, rollback consistency, a full from-rest original-S request, independent loaded geometry/visual review, and spatial/time convergence. A force-limited stop must complete hold/withdrawal/natural recovery and cannot be manufactured by clipping positions or freezing an accepted state. Page integration remains unaccepted.
