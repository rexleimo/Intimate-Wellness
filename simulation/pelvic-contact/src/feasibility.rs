use crate::boundary::BoundaryMobility;
use crate::equilibrium::{Owner, Row};
use crate::math::*;
use crate::model::Model;
use crate::projection::RodFactor;

/// Project a forward drive onto the tangent cone of active geometric constraints.
/// A zero projected drive is a local mechanical blocking certificate; failed iteration is not one.
impl Model {
    pub fn forward_blocked(&mut self) -> bool {
        if self.measure().1 < 1.0 - 1e-6 {
            return false;
        }
        let mut rows = self.contact_rows(true);
        rows.retain(|row| row.error <= 1e-5);
        for row in &mut rows {
            row.error = 0.0;
            row.lambda = 0.0;
        }
        for (index, l) in self.limits.iter().enumerate() {
            let delta = sub(self.p[l.b], self.p[l.a]);
            let distance = norm(delta);
            if l.maximum - distance > l.maximum * 1e-7 || distance < 1e-12 {
                continue;
            }
            let n = mul(delta, 1.0 / distance);
            rows.push(
                Row::new(
                    vec![l.a, l.b],
                    vec![n, mul(n, -1.0)],
                    0.0,
                    0.0,
                    0.0,
                    Owner::Limit(index),
                )
                .unilateral(),
            );
        }
        let root = self.p.len();
        let boundary = BoundaryMobility::new(self);
        let mut rod = RodFactor::with_root(self, 1000.0);
        let mut mobility = Vec::new();
        let mut denominators = Vec::new();
        let mut q = vec![[0.0; 3]; root + 1];
        for row in &mut rows {
            let mut drive = 0.0;
            for i in 0..row.nodes.len() {
                let node = row.nodes[i];
                if node >= self.rod_first && self.mass[node] == 0.0 {
                    drive += dot(row.gradients[i], self.direction);
                    row.gradients[i] = [0.0; 3];
                }
            }
            if drive != 0.0 {
                row.nodes.push(root);
                row.gradients.push([drive, 0.0, 0.0]);
            }
            q.fill([0.0; 3]);
            for i in 0..row.nodes.len() {
                let node = row.nodes[i];
                q[node] = add(
                    q[node],
                    mul(
                        row.gradients[i],
                        if node == root {
                            1000.0
                        } else {
                            self.mass[node]
                        },
                    ),
                );
            }
            boundary.project(&mut q);
            rod.project(self, &mut q);
            let denominator = (0..row.nodes.len())
                .map(|i| dot(row.gradients[i], q[row.nodes[i]]))
                .sum::<f64>();
            denominators.push(denominator);
            mobility.push(
                q.iter()
                    .enumerate()
                    .filter_map(|(i, v)| {
                        if dot(*v, *v) > 1e-30 {
                            Some((i, *v))
                        } else {
                            None
                        }
                    })
                    .collect::<Vec<_>>(),
            );
        }
        q.fill([0.0; 3]);
        q[root] = [1000.0, 0.0, 0.0];
        rod.project(self, &mut q);
        let root_mobility = q[root][0];
        if root_mobility <= 1e-12 {
            return false;
        }
        for v in &mut q {
            *v = mul(*v, 1.0 / root_mobility);
        }
        let count = rows.len();
        let mut matrix = vec![0.0; count * count];
        let gap = rows
            .iter()
            .map(|row| {
                (0..row.nodes.len())
                    .map(|i| dot(row.gradients[i], q[row.nodes[i]]))
                    .sum::<f64>()
            })
            .collect::<Vec<_>>();
        for j in 0..count {
            let mut column = vec![[0.0; 3]; root + 1];
            for &(node, direction) in &mobility[j] {
                column[node] = direction;
            }
            for i in 0..count {
                matrix[i * count + j] = (0..rows[i].nodes.len())
                    .map(|k| dot(rows[i].gradients[k], column[rows[i].nodes[k]]))
                    .sum();
            }
        }
        let Some(lambda) = crate::repair::nonnegative_projection(&matrix, &gap) else {
            return false;
        };
        for j in 0..count {
            for &(node, direction) in &mobility[j] {
                q[node] = add(q[node], mul(direction, lambda[j]));
            }
        }
        let mut violation: f64 = 0.0;
        let mut complementarity: f64 = 0.0;
        for (row, lambda) in rows.iter().zip(lambda) {
            let error = (0..row.nodes.len())
                .map(|i| dot(row.gradients[i], q[row.nodes[i]]))
                .sum::<f64>();
            violation = violation.max(-error);
            complementarity = complementarity.max((lambda * error * root_mobility).abs());
        }
        q[root][0].abs() < 1e-7 && violation < 1e-6 && complementarity < 1e-7
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rim_model(tapered: bool) -> Model {
        let length = 0.29;
        let height = 0.10;
        let low = 0.02;
        let high = if tapered { 0.01 } else { 0.02 };
        let radius = low + (high - low) * height / length;
        let mut points = Vec::new();
        for row in 0..19 {
            for side in 0..12 {
                let angle = side as f64 * std::f64::consts::TAU / 12.0;
                points.push([
                    radius * angle.cos(),
                    radius * angle.sin(),
                    row as f64 * 0.01,
                ]);
            }
        }
        points.extend([[0.0, 0.0, -height], [0.0, 0.0, length - height]]);
        let mut data = vec![
            1.0, 230.0, 228.0, 2.0, 19.0, 12.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0,
            1.0, 0.0, 0.0, length, 0.0,
        ];
        for p in &points {
            data.extend(p);
        }
        data.extend(vec![1.0; 228]);
        data.extend([0.0, 0.0, 0.0, 0.0, 0.0, 12.0]);
        for side in 0..12 {
            data.extend([
                side as f64,
                ((side + 1) % 12) as f64,
                norm(sub(points[side], points[(side + 1) % 12])),
            ]);
        }
        data.extend([0.0, 12.0]);
        for side in 0..12 {
            data.extend([1.0, side as f64, 0.0, 1.0]);
        }
        data.extend([0.0, 2.0, 0.0, low, length, high, 0.0]);
        data.extend(vec![0.001; 19]);
        let mut model = Model::decode(&data).unwrap();
        model.command = length - height;
        model
    }
    #[test]
    fn taper_cannot_expand_an_inextensible_rim() {
        let mut model = rim_model(true);
        assert!(model.forward_blocked());
    }
    #[test]
    fn constant_shaft_remains_free_to_slide_at_the_same_material_bound() {
        let mut model = rim_model(false);
        assert!(!model.forward_blocked());
    }

    #[test]
    fn certified_taper_hold_still_allows_loaded_withdrawal() {
        let mut model = rim_model(true);
        let origin = model.command;
        for _ in 0..4 {
            assert!(model.step(origin + 0.001, 1.0 / 48.0));
            assert_eq!(model.output[2], 1.0);
            assert!((model.command - origin).abs() < 1e-5);
        }
        assert!(model.step(origin - 0.001, 1.0 / 48.0));
        assert!(model.command < origin - 0.00099);
        assert_eq!(model.output[2], 0.0);
        assert!((model.elapsed - 5.0 / 48.0).abs() < 1e-12);
    }

    #[test]
    fn admissible_shaft_requests_reach_the_target_without_shortening_time() {
        let mut model = rim_model(false);
        let origin = model.command;
        for index in 1..=6 {
            let requested = origin + index as f64 * 0.001;
            assert!(model.step(requested, 1.0 / 48.0));
            assert!((model.command - requested).abs() < 1e-5);
            assert_eq!(model.output[2], 0.0);
        }
        assert!((model.elapsed - 6.0 / 48.0).abs() < 1e-12);
    }
}
