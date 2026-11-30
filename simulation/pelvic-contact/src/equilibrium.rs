use crate::boundary::BoundaryMobility;
use crate::math::*;
use crate::model::Model;
use crate::projection::RodFactor;

#[derive(Clone, Copy)]
pub enum Owner {
    Edge(usize),
    Bend(usize, usize),
    Volume(usize),
    Coupling(usize, usize),
    Limit(usize),
    Wall(usize),
    Embedded(usize),
    Cap(usize),
    Drive(usize),
}
pub struct Row {
    pub nodes: Vec<usize>,
    pub gradients: Vec<V>,
    pub error: f64,
    pub compliance: f64,
    pub lambda: f64,
    pub lower: f64,
    pub upper: f64,
    pub owner: Owner,
}
impl Row {
    pub fn new(
        nodes: Vec<usize>,
        gradients: Vec<V>,
        error: f64,
        compliance: f64,
        lambda: f64,
        owner: Owner,
    ) -> Self {
        Self {
            nodes,
            gradients,
            error,
            compliance,
            lambda,
            lower: f64::NEG_INFINITY,
            upper: f64::INFINITY,
            owner,
        }
    }
    pub fn unilateral(mut self) -> Self {
        self.lower = 0.0;
        self
    }
}
struct Prepared {
    mobility: Vec<(usize, V)>,
    denominator: f64,
    alpha: f64,
    delta: f64,
}
impl Model {
    pub fn equilibrium(
        &mut self,
        dt: f64,
        refresh: bool,
        target: f64,
        origin: f64,
        feasibility: bool,
    ) {
        self.chain();
        self.chain();
        let mut rows = self.contact_rows(refresh);
        for (index, e) in self.edges.iter().enumerate() {
            if e.a >= self.rod_first && e.b == e.a + 1 {
                continue;
            }
            let delta = sub(self.p[e.b], self.p[e.a]);
            let distance = norm(delta);
            if distance < 1e-12 {
                continue;
            }
            let n = mul(delta, 1.0 / distance);
            let mut row = Row::new(
                vec![e.a, e.b],
                vec![mul(n, -1.0), n],
                distance - e.rest,
                e.compliance,
                e.lambda,
                Owner::Edge(index),
            );
            if e.tension {
                row.upper = 0.0;
            }
            rows.push(row);
        }
        for (index, b) in self.bends.iter().enumerate() {
            for axis in 0..3 {
                let mut g = [0.0; 3];
                g[axis] = 1.0;
                let [a, c, d] = b.nodes;
                rows.push(Row::new(
                    b.nodes.to_vec(),
                    vec![g, mul(g, -2.0), g],
                    self.p[a][axis] - 2.0 * self.p[c][axis] + self.p[d][axis] - b.rest[axis],
                    b.compliance,
                    b.lambda[axis],
                    Owner::Bend(index, axis),
                ));
            }
        }
        for (index, c) in self.couplings.iter().enumerate() {
            for axis in 0..3 {
                let mut nodes = vec![c.node];
                nodes.extend_from_slice(&c.nodes);
                let mut unit = [0.0; 3];
                unit[axis] = 1.0;
                let mut gradients = vec![unit];
                gradients.extend(c.weights.iter().map(|w| mul(unit, -w)));
                let mut error = self.p[c.node][axis] - c.rest[axis];
                for i in 0..c.nodes.len() {
                    error -= c.weights[i] * self.p[c.nodes[i]][axis];
                }
                rows.push(Row::new(
                    nodes,
                    gradients,
                    error,
                    c.compliance[axis],
                    c.lambda[axis],
                    Owner::Coupling(index, axis),
                ));
            }
        }
        // Logarithmic volumetric strain preserves the reference small-strain modulus and diverges at inversion.
        for (index, v) in self.volumes.iter().enumerate() {
            let [a, b, c, d] = v.nodes;
            let x = sub(self.p[b], self.p[a]);
            let y = sub(self.p[c], self.p[a]);
            let z = sub(self.p[d], self.p[a]);
            let ratio = (dot(x, cross(y, z)) / v.rest).max(1e-12);
            let scale = 1.0 / (v.rest * ratio);
            let gb = mul(cross(y, z), scale);
            let gc = mul(cross(z, x), scale);
            let gd = mul(cross(x, y), scale);
            let ga = mul(add(gb, add(gc, gd)), -1.0);
            rows.push(Row::new(
                v.nodes.to_vec(),
                vec![ga, gb, gc, gd],
                ratio.ln(),
                v.compliance,
                v.lambda,
                Owner::Volume(index),
            ));
        }
        for (index, l) in self.limits.iter().enumerate() {
            let delta = sub(self.p[l.b], self.p[l.a]);
            let distance = norm(delta);
            if distance < 1e-12 || feasibility && l.maximum - distance > 0.001 && l.lambda == 0.0 {
                continue;
            }
            let n = mul(delta, 1.0 / distance);
            rows.push(
                Row::new(
                    vec![l.a, l.b],
                    vec![n, mul(n, -1.0)],
                    l.maximum * (1.0 - 1e-8) - distance,
                    0.0,
                    l.lambda,
                    Owner::Limit(index),
                )
                .unilateral(),
            );
        }
        let root = self.p.len();
        let root_mass = 1000.0;
        for row in &mut rows {
            let mut root_gradient = 0.0;
            for i in 0..row.nodes.len() {
                let node = row.nodes[i];
                if node >= self.rod_first && self.mass[node] == 0.0 {
                    root_gradient += dot(row.gradients[i], self.direction);
                    row.gradients[i] = [0.0; 3];
                }
            }
            if root_gradient != 0.0 {
                row.nodes.push(root);
                row.gradients.push([root_gradient, 0.0, 0.0]);
            }
        }
        rows.push(Row::new(
            vec![root],
            vec![[1.0, 0.0, 0.0]],
            self.command - target,
            1e-10,
            self.drive_lambda[0],
            Owner::Drive(0),
        ));
        rows.push(
            Row::new(
                vec![root],
                vec![[1.0, 0.0, 0.0]],
                self.command - (origin.min(target) - 0.18 * dt).max(-0.018),
                0.0,
                self.drive_lambda[1],
                Owner::Drive(1),
            )
            .unilateral(),
        );
        rows.push(
            Row::new(
                vec![root],
                vec![[-1.0, 0.0, 0.0]],
                origin.max(target) - self.command,
                0.0,
                self.drive_lambda[2],
                Owner::Drive(2),
            )
            .unilateral(),
        );
        let boundary = BoundaryMobility::new(self);
        let mut rod = RodFactor::with_root(self, root_mass);
        let mut prepared = Vec::with_capacity(rows.len());
        let mut scratch = vec![[0.0; 3]; root + 1];
        for row in &rows {
            let mut touched = row.nodes.clone();
            let rim = row.nodes.iter().any(|n| *n < self.sides);
            let cap_first = (self.rows - 1) * self.sides;
            let cap = row
                .nodes
                .iter()
                .any(|n| *n >= cap_first && *n < cap_first + self.sides);
            let touches_rod = row.nodes.iter().any(|n| *n >= self.rod_first);
            if rim {
                touched.extend(0..self.sides);
            }
            if cap {
                touched.extend(cap_first..cap_first + self.sides);
            }
            if touches_rod {
                touched.extend(self.rod_first..=root);
            }
            touched.sort_unstable();
            touched.dedup();
            for i in 0..row.nodes.len() {
                let node = row.nodes[i];
                let mass = if node == root {
                    root_mass
                } else {
                    self.mass[node]
                };
                scratch[node] = add(scratch[node], mul(row.gradients[i], mass));
            }
            if rim || cap {
                boundary.project(&mut scratch);
            }
            if touches_rod {
                rod.project(self, &mut scratch);
            }
            let alpha = row.compliance / (dt * dt);
            let mut denominator = alpha;
            for i in 0..row.nodes.len() {
                denominator += dot(row.gradients[i], scratch[row.nodes[i]]);
            }
            let mobility = touched
                .iter()
                .filter_map(|i| {
                    if dot(scratch[*i], scratch[*i]) > 1e-30 {
                        Some((*i, scratch[*i]))
                    } else {
                        None
                    }
                })
                .collect();
            for i in touched {
                scratch[i] = [0.0; 3];
            }
            prepared.push(Prepared {
                mobility,
                denominator,
                alpha,
                delta: 0.0,
            });
        }
        let mut displacement = vec![[0.0; 3]; root + 1];
        for sweep in 0..if feasibility { 8 } else { 16 } {
            let mut largest: f64 = 0.0;
            for ordinal in 0..rows.len() {
                let i = if sweep % 2 == 0 {
                    ordinal
                } else {
                    rows.len() - 1 - ordinal
                };
                let row = &rows[i];
                let data = &mut prepared[i];
                if data.denominator <= 1e-20 {
                    continue;
                }
                let mut residual = row.error + data.alpha * (row.lambda + data.delta);
                for j in 0..row.nodes.len() {
                    residual += dot(row.gradients[j], displacement[row.nodes[j]]);
                }
                let next = (row.lambda + data.delta - residual / data.denominator)
                    .clamp(row.lower, row.upper);
                let change = next - row.lambda - data.delta;
                data.delta += change;
                for &(node, mobility) in &data.mobility {
                    let movement = mul(mobility, change);
                    displacement[node] = add(displacement[node], movement);
                    largest = largest.max(dot(movement, movement));
                }
            }
            if sweep >= 3 && largest < 1e-16 {
                break;
            }
        }
        if feasibility {
            let count = rows.len();
            let mut gradient = vec![0.0; count];
            let mut direction = vec![0.0; count];
            let mut previous_free = vec![false; count];
            let mut free = vec![false; count];
            let mut previous_norm = 0.0;
            let mut reset = true;
            let mut search_displacement = vec![[0.0; 3]; root + 1];
            for _ in 0..96 {
                let mut norm_squared = 0.0;
                let mut violation: f64 = 0.0;
                for i in 0..count {
                    let row = &rows[i];
                    let data = &prepared[i];
                    let mut g = row.error + data.alpha * (row.lambda + data.delta);
                    for j in 0..row.nodes.len() {
                        g += dot(row.gradients[j], displacement[row.nodes[j]]);
                    }
                    gradient[i] = g;
                    let lambda = row.lambda + data.delta;
                    free[i] = data.denominator > 1e-20
                        && ((lambda > row.lower + 1e-16 || g < 0.0)
                            && (lambda < row.upper - 1e-16 || g > 0.0));
                    if free[i] {
                        norm_squared += g * g / data.denominator;
                        violation = violation.max(g.abs() / data.denominator.sqrt());
                    }
                }
                if violation < 1e-8 {
                    break;
                }
                if free != previous_free {
                    reset = true
                }
                let beta = if reset || previous_norm <= 0.0 {
                    0.0
                } else {
                    norm_squared / previous_norm
                };
                search_displacement.fill([0.0; 3]);
                for i in 0..count {
                    direction[i] = if free[i] {
                        -gradient[i] / prepared[i].denominator + beta * direction[i]
                    } else {
                        0.0
                    };
                    let lambda = rows[i].lambda + prepared[i].delta;
                    if lambda <= rows[i].lower + 1e-16 && direction[i] < 0.0
                        || lambda >= rows[i].upper - 1e-16 && direction[i] > 0.0
                    {
                        direction[i] = 0.0;
                    }
                    for &(node, mobility) in &prepared[i].mobility {
                        search_displacement[node] =
                            add(search_displacement[node], mul(mobility, direction[i]));
                    }
                }
                let mut curvature = 0.0;
                let mut slope = 0.0;
                for i in 0..count {
                    let row = &rows[i];
                    let mut v = prepared[i].alpha * direction[i];
                    for j in 0..row.nodes.len() {
                        v += dot(row.gradients[j], search_displacement[row.nodes[j]]);
                    }
                    curvature += v * direction[i];
                    slope -= gradient[i] * direction[i];
                }
                if curvature <= 1e-30 || slope <= 0.0 {
                    if reset {
                        break;
                    }
                    reset = true;
                    continue;
                }
                let mut fraction = slope / curvature;
                let unconstrained = fraction;
                for i in 0..count {
                    let lambda = rows[i].lambda + prepared[i].delta;
                    if direction[i] > 0.0 {
                        fraction = fraction.min(((rows[i].upper - lambda) / direction[i]).max(0.0));
                    } else if direction[i] < 0.0 {
                        fraction = fraction.min(((rows[i].lower - lambda) / direction[i]).max(0.0));
                    }
                }
                for i in 0..count {
                    prepared[i].delta += direction[i] * fraction;
                }
                for i in 0..displacement.len() {
                    displacement[i] = add(displacement[i], mul(search_displacement[i], fraction));
                }
                previous_norm = norm_squared;
                previous_free.copy_from_slice(&free);
                reset = fraction < unconstrained * (1.0 - 1e-10);
            }
        }
        let maximum = displacement.iter().map(|d| norm(*d)).fold(0.0, f64::max);
        let mut fraction = (0.001 / maximum.max(1e-12)).min(1.0);
        for _ in 0..24 {
            let valid = self.volumes.iter().all(|v| {
                let candidate = v
                    .nodes
                    .map(|i| add(self.p[i], mul(displacement[i], fraction)));
                determinant(candidate[0], candidate[1], candidate[2], candidate[3]) / v.rest > 1e-8
            });
            if valid {
                break;
            }
            fraction *= 0.5;
        }
        let advance = displacement[root][0] * fraction;
        self.command += advance;
        for i in 0..self.p.len() {
            self.p[i] = add(
                self.p[i],
                if i >= self.rod_first && self.mass[i] == 0.0 {
                    mul(self.direction, advance)
                } else {
                    mul(displacement[i], fraction)
                },
            );
        }
        for (row, data) in rows.iter().zip(&prepared) {
            let lambda = row.lambda + data.delta * fraction;
            match row.owner {
                Owner::Edge(i) => self.edges[i].lambda = lambda,
                Owner::Bend(i, a) => self.bends[i].lambda[a] = lambda,
                Owner::Volume(i) => self.volumes[i].lambda = lambda,
                Owner::Coupling(i, a) => self.couplings[i].lambda[a] = lambda,
                Owner::Limit(i) => self.limits[i].lambda = lambda,
                Owner::Wall(i) => self.walls[i].lambda = lambda,
                Owner::Embedded(i) => self.embedded[i].lambda = lambda,
                Owner::Cap(i) => self.caps[i].lambda = lambda,
                Owner::Drive(i) => self.drive_lambda[i] = lambda,
            }
        }
        self.planes();
        self.chain();
        self.chain();
        self.refresh_query();
    }
}
