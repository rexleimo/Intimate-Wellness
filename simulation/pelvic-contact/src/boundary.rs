use crate::linear::SpdFactor;
use crate::math::*;
use crate::model::Model;

/// Mass-metric mobility in the entrance plane and the tangent space of a freely translating/tilting cervical plane.
pub struct BoundaryMobility {
    tangent: V,
    rim_weights: [f64; 12],
    rim_weight: f64,
    cap_first: usize,
    cap_normal: V,
    cap_masses: [f64; 12],
    cap_basis: [V; 12],
    cap_factor: Option<SpdFactor>,
}
impl BoundaryMobility {
    pub fn new(model: &Model) -> Self {
        let mut rim_weights = [0.0; 12];
        let mut rim_weight = 0.0;
        for i in 0..12 {
            rim_weights[i] = model.mass[i];
            rim_weight += model.mass[i];
        }
        let cap_first = (model.rows - 1) * model.sides;
        let mut center = [0.0; 3];
        for i in 0..12 {
            center = add(center, mul(model.p[cap_first + i], 1.0 / 12.0));
        }
        let cap_normal = model.cap_normal(center);
        let u = unit(sub(model.p[cap_first], center));
        let v = unit(cross(cap_normal, u));
        let radius = (0..12)
            .map(|i| norm(sub(model.p[cap_first + i], center)))
            .fold(1e-6, f64::max);
        let mut cap_masses = [0.0; 12];
        let mut cap_basis = [[0.0; 3]; 12];
        let mut gram = [0.0; 9];
        for i in 0..12 {
            cap_masses[i] = 1.0 / model.mass[cap_first + i];
            let r = sub(model.p[cap_first + i], center);
            cap_basis[i] = [1.0, dot(r, u) / radius, dot(r, v) / radius];
            for a in 0..3 {
                for b in 0..3 {
                    gram[a * 3 + b] += cap_masses[i] * cap_basis[i][a] * cap_basis[i][b];
                }
            }
        }
        Self {
            tangent: model.tangent,
            rim_weights,
            rim_weight,
            cap_first,
            cap_normal,
            cap_masses,
            cap_basis,
            cap_factor: SpdFactor::new(&gram, 3),
        }
    }
    pub fn project(&self, q: &mut [V]) {
        let mut sum = [0.0; 3];
        for i in 0..12 {
            q[i] = sub(q[i], mul(self.tangent, dot(q[i], self.tangent)));
            sum = add(sum, q[i]);
        }
        if self.rim_weight > 0.0 {
            for i in 0..12 {
                q[i] = sub(q[i], mul(sum, self.rim_weights[i] / self.rim_weight));
            }
        }
        if let Some(factor) = &self.cap_factor {
            let mut rhs = [0.0; 3];
            for i in 0..12 {
                let value = dot(q[self.cap_first + i], self.cap_normal) * self.cap_masses[i];
                for a in 0..3 {
                    rhs[a] += self.cap_basis[i][a] * value;
                }
            }
            let mut beta = [0.0; 3];
            factor.solve_into(&rhs, &mut beta);
            for i in 0..12 {
                let node = self.cap_first + i;
                let fitted = dot(self.cap_basis[i], beta);
                q[node] = add(
                    q[node],
                    mul(self.cap_normal, fitted - dot(q[node], self.cap_normal)),
                );
            }
        }
    }
}
