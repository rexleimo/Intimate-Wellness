# Bounded-nearest query experiment — rejected performance

This isolated experiment replaces the embedded zero-multiplier sample's capsule-membership query followed by an unlimited nearest query with one nearest query bounded by the global profile radius plus the unchanged 2 mm candidate window. Loaded samples retain the unlimited nearest query so their release correction remains available.

The comparison includes 48 perturbed states, 480 paired query calls, frozen and mobile rods, both contact modes, and seeded nonzero contact multipliers in the later cases. Every particle coordinate, contact multiplier, rod reaction multiplier and query result matched exactly. At least one case retained a nonzero contact correction.

The same comparison took 1637.94 ms with the current query and 2669.89 ms with the candidate. Reject this performance result; no production query or embedded-contact source was changed. This microbenchmark does not establish a complete-cycle time for either implementation.

The structural graph did not index the two target modules. Its empty dependency and change results are not evidence of no impact; the experiment used direct source inspection and the exact numerical comparison instead. The workspace has no Git metadata.
