use crate::boundary::BoundaryMobility;
use crate::linear::SpdFactor;
use crate::math::*;
use crate::model::Model;

pub(crate) struct RodFactor {
    start: usize,
    count: usize,
    normals: [V; 64],
    diagonal: [f64; 64],
    upper: [f64; 64],
    lower: [f64; 64],
    reaction: [f64; 64],
    reference: Vec<V>,
    root_mass: f64,
}
impl RodFactor {
    pub(crate) fn new(model: &Model) -> Self {
        Self::with_root(model, 0.0)
    }
    pub(crate) fn with_root(model: &Model, root_mass: f64) -> Self {
        let mut factor = Self {
            start: 0,
            count: 0,
            normals: [[0.0; 3]; 64],
            diagonal: [0.0; 64],
            upper: [0.0; 64],
            lower: [0.0; 64],
            reaction: [0.0; 64],
            reference: Vec::new(),
            root_mass,
        };
        factor.prepare(model);
        factor
    }
    fn prepare(&mut self, model: &Model) {
        self.start = (0..model.rod_count - 1)
            .find(|i| model.mass[model.rod_first + *i] + model.mass[model.rod_first + *i + 1] > 0.0)
            .unwrap_or(model.rod_count - 1);
        self.count = model.rod_count - 1 - self.start;
        self.upper.fill(0.0);
        self.lower.fill(0.0);
        for i in 0..self.count {
            let a = model.rod_first + self.start + i;
            self.normals[i] = unit(sub(model.p[a + 1], model.p[a]));
            self.diagonal[i] = model.mass[a] + model.mass[a + 1];
            if model.mass[a] == 0.0 {
                self.diagonal[i] += self.root_mass * dot(self.normals[i], model.direction).powi(2);
            }
            if i > 0 {
                self.upper[i - 1] = -model.mass[a] * dot(self.normals[i - 1], self.normals[i]);
            }
        }
        for i in 1..self.count {
            self.lower[i] = self.upper[i - 1] / self.diagonal[i - 1].max(1e-12);
            self.diagonal[i] -= self.lower[i] * self.upper[i - 1];
        }
        self.reference = model.p[model.rod_first..].to_vec();
    }
    pub(crate) fn project(&mut self, model: &Model, q: &mut [V]) {
        if self
            .reference
            .iter()
            .enumerate()
            .any(|(i, p)| norm(sub(*p, model.p[model.rod_first + i])) > 0.00025)
        {
            self.prepare(model);
        }
        self.reaction.fill(0.0);
        for i in 0..self.count {
            let a = model.rod_first + self.start + i;
            let qa = if self.root_mass > 0.0 && model.mass[a] == 0.0 {
                mul(model.direction, q[model.p.len()][0])
            } else {
                q[a]
            };
            self.reaction[i] = dot(self.normals[i], sub(q[a + 1], qa));
        }
        for i in 1..self.count {
            self.reaction[i] -= self.lower[i] * self.reaction[i - 1];
        }
        for i in (0..self.count).rev() {
            self.reaction[i] = (self.reaction[i]
                - if i + 1 < self.count {
                    self.upper[i] * self.reaction[i + 1]
                } else {
                    0.0
                })
                / self.diagonal[i].max(1e-12);
        }
        for i in 0..self.count {
            let a = model.rod_first + self.start + i;
            let d = mul(self.normals[i], self.reaction[i]);
            q[a] = add(q[a], mul(d, model.mass[a]));
            q[a + 1] = sub(q[a + 1], mul(d, model.mass[a + 1]));
        }
        if self.root_mass > 0.0 && self.count > 0 {
            let a = model.rod_first + self.start;
            if model.mass[a] == 0.0 {
                q[model.p.len()][0] +=
                    self.root_mass * dot(self.normals[0], model.direction) * self.reaction[0];
            }
        }
    }
}

struct MaterialRow {
    index: usize,
    a: usize,
    b: usize,
    normal: V,
    mobility: Vec<V>,
    nonzero: Vec<usize>,
}
pub struct ContactProjection {
    boundary: BoundaryMobility,
    rod: RodFactor,
    rows: Vec<MaterialRow>,
    active: Vec<usize>,
    factor: Option<SpdFactor>,
    base: Vec<V>,
    q: Vec<V>,
    mu: Vec<f64>,
    rhs: Vec<f64>,
}
impl ContactProjection {
    pub fn new(model: &Model) -> Self {
        let boundary = BoundaryMobility::new(model);
        let mut rows = Vec::new();
        let mut active = Vec::new();
        for (index, l) in model.limits.iter().enumerate() {
            let delta = sub(model.p[l.b], model.p[l.a]);
            let distance = norm(delta);
            let gap = l.maximum - distance;
            if gap > 0.0005 && l.lambda == 0.0 || distance < 1e-12 {
                continue;
            }
            let normal = mul(delta, 1.0 / distance);
            let mut mobility = vec![[0.0; 3]; model.p.len()];
            mobility[l.a] = mul(normal, model.mass[l.a]);
            mobility[l.b] = mul(normal, -model.mass[l.b]);
            boundary.project(&mut mobility);
            let nonzero = mobility
                .iter()
                .enumerate()
                .filter_map(|(i, q)| if *q != [0.0; 3] { Some(i) } else { None })
                .collect();
            if gap <= 1e-8 && l.lambda > 1e-16 {
                active.push(rows.len());
            }
            rows.push(MaterialRow {
                index,
                a: l.a,
                b: l.b,
                normal,
                mobility,
                nonzero,
            });
        }
        let mut projection = Self {
            boundary,
            rod: RodFactor::new(model),
            rows,
            active,
            factor: None,
            base: vec![[0.0; 3]; model.p.len()],
            q: vec![[0.0; 3]; model.p.len()],
            mu: Vec::new(),
            rhs: Vec::new(),
        };
        projection.factor();
        projection
    }
    fn factor(&mut self) {
        let count = self.active.len();
        let mut gram = vec![0.0; count * count];
        for i in 0..count {
            let a = &self.rows[self.active[i]];
            for j in 0..count {
                let b = &self.rows[self.active[j]];
                gram[i * count + j] = dot(a.normal, sub(b.mobility[a.a], b.mobility[a.b]));
            }
        }
        self.factor = SpdFactor::new(&gram, count);
        self.mu.resize(count, 0.0);
        self.rhs.resize(count, 0.0);
    }
    pub fn solve(
        &mut self,
        model: &mut Model,
        nodes: &[usize],
        gradients: &[V],
        gap: f64,
        lambda: f64,
    ) -> f64 {
        self.base.fill([0.0; 3]);
        for i in 0..nodes.len() {
            let node = nodes[i];
            self.base[node] = add(self.base[node], mul(gradients[i], model.mass[node]));
        }
        self.boundary.project(&mut self.base);
        self.rod.project(model, &mut self.base);
        for _ in 0..self.rows.len() * 4 + 4 {
            self.q.copy_from_slice(&self.base);
            for i in 0..self.active.len() {
                let row = &self.rows[self.active[i]];
                self.rhs[i] = dot(row.normal, sub(self.base[row.a], self.base[row.b]));
            }
            if let Some(factor) = &self.factor {
                factor.solve_into(&self.rhs, &mut self.mu);
            } else {
                return lambda;
            }
            for i in 0..self.active.len() {
                let row = &self.rows[self.active[i]];
                for &node in &row.nonzero {
                    self.q[node] = sub(self.q[node], mul(row.mobility[node], self.mu[i]));
                }
            }
            let mut denominator = 0.0;
            for i in 0..nodes.len() {
                denominator += dot(gradients[i], self.q[nodes[i]]);
            }
            if denominator < 1e-12 {
                return lambda;
            }
            let mut change = 0.9 * ((lambda - gap / denominator).max(0.0) - lambda);
            if let Some(i) = (0..self.active.len()).find(|i| {
                self.mu[*i] * change > model.limits[self.rows[self.active[*i]].index].lambda
                    && model.limits[self.rows[self.active[*i]].index].lambda <= 1e-14
            }) {
                self.active.remove(i);
                self.factor();
                continue;
            }
            let mut activate = None;
            for (i, row) in self.rows.iter().enumerate() {
                if self.active.contains(&i) {
                    continue;
                }
                let limit = &model.limits[row.index];
                let current = limit.maximum - norm(sub(model.p[row.b], model.p[row.a]));
                let closing = dot(row.normal, sub(self.q[row.a], self.q[row.b])) * change;
                if current <= 1e-10 && closing < -1e-15 {
                    activate = Some(i);
                    break;
                }
            }
            if let Some(i) = activate {
                self.active.push(i);
                self.factor();
                continue;
            }
            let largest = self
                .q
                .iter()
                .map(|q| dot(*q, *q))
                .fold(0.0, f64::max)
                .sqrt()
                * change.abs();
            change *= (0.00025 / largest.max(1e-12)).min(1.0);
            let mut fraction: f64 = 1.0;
            for i in 0..self.active.len() {
                let old = model.limits[self.rows[self.active[i]].index].lambda;
                let release = self.mu[i] * change;
                if release > old && release > 0.0 {
                    fraction = fraction.min(old / release);
                }
            }
            for (i, row) in self.rows.iter().enumerate() {
                if self.active.contains(&i) {
                    continue;
                }
                let d = sub(model.p[row.b], model.p[row.a]);
                let movement = mul(sub(self.q[row.b], self.q[row.a]), change);
                let maximum = model.limits[row.index].maximum * (1.0 - 1e-9);
                if norm(d) < maximum && norm(add(d, movement)) > maximum {
                    let a = dot(movement, movement);
                    let b = 2.0 * dot(d, movement);
                    let c = dot(d, d) - maximum * maximum;
                    if a > 1e-30 {
                        fraction = fraction.min(
                            ((-b + (b * b - 4.0 * a * c).max(0.0).sqrt()) / (2.0 * a))
                                .clamp(0.0, 1.0),
                        );
                    }
                }
            }
            change *= fraction;
            for node in 0..model.p.len() {
                model.p[node] = add(model.p[node], mul(self.q[node], change));
            }
            for i in 0..self.active.len() {
                let index = self.rows[self.active[i]].index;
                model.limits[index].lambda =
                    (model.limits[index].lambda - self.mu[i] * change).max(0.0);
            }
            for i in 0..self.rod.count {
                let index = model.rod_edge_indices[self.rod.start + i];
                if index != usize::MAX {
                    model.edges[index].lambda -= self.rod.reaction[i] * change;
                }
            }
            model.refresh_query();
            return lambda + change;
        }
        lambda
    }
}
