use crate::boundary::BoundaryMobility;
use crate::linear::SpdFactor;
use crate::math::*;
use crate::model::Model;

fn solve_spd(matrix: &[f64], rhs: &[f64]) -> Option<Vec<f64>> {
    let factor = SpdFactor::new(matrix, rhs.len())?;
    let mut result = vec![0.0; rhs.len()];
    factor.solve_into(rhs, &mut result);
    Some(result)
}

pub(crate) fn nonnegative_projection(matrix: &[f64], gap: &[f64]) -> Option<Vec<f64>> {
    let n = gap.len();
    let mut active = gap.iter().map(|g| *g < 0.0).collect::<Vec<_>>();
    let mut seen = std::collections::BTreeSet::new();
    let mut single = false;
    for _ in 0..n * 4 + 4 {
        let ids = (0..n).filter(|i| active[*i]).collect::<Vec<_>>();
        let mut a = Vec::with_capacity(ids.len() * ids.len());
        let rhs = ids.iter().map(|i| -gap[*i]).collect::<Vec<_>>();
        if !seen.insert(active.clone()) {
            single = true;
        }
        for &i in &ids {
            for &j in &ids {
                a.push(matrix[i * n + j]);
            }
        }
        let x = solve_spd(&a, &rhs)?;
        let mut removed = false;
        for i in 0..ids.len() {
            if x[i] < 0.0 {
                active[ids[i]] = false;
                removed = true;
                if single {
                    break;
                }
            }
        }
        if removed {
            continue;
        }
        let mut result = vec![0.0; n];
        for i in 0..ids.len() {
            result[ids[i]] = x[i];
        }
        let mut added = false;
        for i in 0..n {
            if !active[i]
                && gap[i] + (0..n).map(|j| matrix[i * n + j] * result[j]).sum::<f64>() < -1e-14
            {
                active[i] = true;
                added = true;
                if single {
                    break;
                }
            }
        }
        if added {
            continue;
        }
        return Some(result);
    }
    None
}

struct Row {
    index: usize,
    a: usize,
    b: usize,
    normal: V,
    gap: f64,
    mobility: Vec<V>,
}
impl Model {
    fn material_mobility(
        &self,
        a: usize,
        b: usize,
        normal: V,
        boundary: &BoundaryMobility,
    ) -> Vec<V> {
        let mut q = vec![[0.0; 3]; self.p.len()];
        q[a] = mul(normal, self.mass[a]);
        q[b] = mul(normal, -self.mass[b]);
        boundary.project(&mut q);
        q
    }
    /// Project active material bounds together, in the tangent space of the rim and cervical plane.
    pub fn repair_material(&mut self) {
        for _ in 0..8 {
            self.planes();
            if self
                .limits
                .iter()
                .all(|l| norm(sub(self.p[l.a], self.p[l.b])) <= l.maximum * (1.0 - 2e-9))
            {
                return;
            }
            let boundary = BoundaryMobility::new(self);
            let mut rows = Vec::new();
            for (index, l) in self.limits.iter().enumerate() {
                let d = sub(self.p[l.b], self.p[l.a]);
                let distance = norm(d);
                let gap = l.maximum * (1.0 - 1e-8) - distance;
                if gap > 1e-6 || distance < 1e-12 {
                    continue;
                }
                let normal = mul(d, 1.0 / distance);
                rows.push(Row {
                    index,
                    a: l.a,
                    b: l.b,
                    normal,
                    gap,
                    mobility: self.material_mobility(l.a, l.b, normal, &boundary),
                });
            }
            if rows.is_empty() {
                return;
            }
            let count = rows.len();
            let mut matrix = vec![0.0; count * count];
            let gap = rows.iter().map(|r| r.gap).collect::<Vec<_>>();
            for i in 0..count {
                for j in 0..count {
                    matrix[i * count + j] = dot(
                        rows[i].normal,
                        sub(rows[j].mobility[rows[i].a], rows[j].mobility[rows[i].b]),
                    );
                }
            }
            let solution = match nonnegative_projection(&matrix, &gap) {
                Some(x) => x,
                None => {
                    self.material_limits();
                    continue;
                }
            };
            for i in 0..count {
                if solution[i] == 0.0 {
                    continue;
                }
                for node in 0..self.p.len() {
                    self.p[node] = add(self.p[node], mul(rows[i].mobility[node], solution[i]));
                }
                self.limits[rows[i].index].lambda += solution[i];
            }
        }
        self.planes();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn joint_projection_respects_complementarity() {
        let x = nonnegative_projection(&[2.0, -1.0, -1.0, 2.0], &[-1.0, -1.0]).unwrap();
        assert!((x[0] - 1.0).abs() < 1e-8 && (x[1] - 1.0).abs() < 1e-8);
        let x = nonnegative_projection(&[2.0, 0.0, 0.0, 1.0], &[-1.0, 1.0]).unwrap();
        assert!((x[0] - 0.5).abs() < 1e-8);
        assert_eq!(x[1], 0.0);
        let x = nonnegative_projection(&[1.0, 1.0, 1.0, 1.0], &[-1.0, -1.0]).unwrap();
        assert!(x.iter().all(|v| *v >= 0.0));
        assert!((x[0] + x[1] - 1.0).abs() < 1e-8);
    }
}
