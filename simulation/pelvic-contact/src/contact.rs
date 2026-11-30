use crate::equilibrium::{Owner, Row};
use crate::math::*;
use crate::model::Model;
use crate::projection::ContactProjection;
const CAPACITY: usize = 80;
pub struct Scratch {
    nodes: [usize; CAPACITY],
    gradients: [V; CAPACITY],
    count: usize,
}
impl Scratch {
    fn new() -> Self {
        Self {
            nodes: [0; CAPACITY],
            gradients: [[0.0; 3]; CAPACITY],
            count: 0,
        }
    }
    fn add(&mut self, node: usize, gradient: V) {
        for i in 0..self.count {
            if self.nodes[i] == node {
                self.gradients[i] = add(self.gradients[i], gradient);
                return;
            }
        }
        assert!(self.count < CAPACITY);
        self.nodes[self.count] = node;
        self.gradients[self.count] = gradient;
        self.count += 1;
    }
    fn rim(&mut self, model: &Model) {
        if !(0..self.count).any(|i| self.nodes[i] < model.sides) {
            return;
        }
        let mut mean = [0.0; 3];
        for i in 0..self.count {
            if self.nodes[i] < model.sides {
                mean = add(mean, mul(self.gradients[i], 1.0 / model.sides as f64));
            }
        }
        for node in 0..model.sides {
            self.add(node, [0.0; 3]);
        }
        for i in 0..self.count {
            if self.nodes[i] < model.sides {
                let g = sub(self.gradients[i], mean);
                self.gradients[i] = sub(g, mul(model.tangent, dot(g, model.tangent)));
            }
        }
    }
}
#[derive(Clone, Copy)]
struct Hit {
    segment: usize,
    raw: f64,
    height: f64,
    point: V,
    distance: f64,
}
struct Director {
    point: V,
    normal: V,
    around: V,
    along: V,
    around_nodes: [usize; 2],
    along_nodes: [usize; 2],
    magnitude: f64,
    thickness: f64,
    entry: bool,
}
impl Model {
    pub fn contact_rows(&mut self, refresh: bool) -> Vec<Row> {
        if refresh {
            self.contacts(false, true);
        }
        self.refresh_query();
        let mut rows = Vec::new();
        for index in self.active_wall.clone() {
            self.visits += 1;
            let point = self.wall_point(index);
            let lambda = self.walls[index].lambda;
            let Some(hit) = self.hit(point, lambda > 0.0) else {
                self.walls[index].lambda = 0.0;
                continue;
            };
            let gap = hit.distance - self.radius(hit.height);
            if gap > 0.001 && lambda == 0.0 {
                continue;
            }
            let gradient = self.gradient(point, hit);
            let mut s = self.wall_gradient(index, gradient);
            self.rod_gradient(&mut s, hit, point);
            rows.push(
                Row::new(
                    s.nodes[..s.count].to_vec(),
                    s.gradients[..s.count].to_vec(),
                    gap,
                    0.0,
                    lambda,
                    Owner::Wall(index),
                )
                .unilateral(),
            );
        }
        for index in self.active_embedded.clone() {
            self.visits += 1;
            let point = self.embedded_point(index);
            let lambda = self.embedded[index].lambda;
            let Some(hit) = self.hit(point, lambda > 0.0) else {
                self.embedded[index].lambda = 0.0;
                continue;
            };
            let gap = hit.distance - self.radius(hit.height);
            if gap > 0.001 && lambda == 0.0 {
                continue;
            }
            let gradient = self.gradient(point, hit);
            let mut s = Scratch::new();
            let e = &self.embedded[index];
            for i in 0..e.nodes.len() {
                s.add(e.nodes[i], mul(gradient, e.weights[i]));
            }
            s.rim(self);
            self.rod_gradient(&mut s, hit, point);
            rows.push(
                Row::new(
                    s.nodes[..s.count].to_vec(),
                    s.gradients[..s.count].to_vec(),
                    gap,
                    0.0,
                    lambda,
                    Owner::Embedded(index),
                )
                .unilateral(),
            );
        }
        let first = (self.rows - 1) * self.sides;
        let center = self.center_point(false);
        let bound = (0..self.sides)
            .map(|i| norm(sub(self.p[first + i], center)))
            .fold(0.0, f64::max);
        for index in 0..self.caps.len() {
            let c = &self.caps[index];
            let coordinate = c.height / self.spacing();
            let segment = (coordinate.floor() as usize).min(self.rod_count - 2);
            let weight = (coordinate - segment as f64).min(1.0);
            let a = self.rod_first + segment;
            let point = mix(self.p[a], self.p[a + 1], weight);
            let offset = sub(point, center);
            let lambda = c.lambda;
            if norm(offset) > bound + c.radius && dot(offset, self.tangent) < 0.0 {
                self.caps[index].lambda = 0.0;
                continue;
            }
            let (distance, normal, _) = self.cap_hit(point);
            let tangent = unit(sub(self.p[a + 1], self.p[a]));
            let gap = distance - c.radius * (1.0 - dot(tangent, normal).powi(2)).max(0.0).sqrt();
            if gap > 0.001 && lambda == 0.0 {
                continue;
            }
            let s = self.cap_gradient(index);
            rows.push(
                Row::new(
                    s.nodes[..s.count].to_vec(),
                    s.gradients[..s.count].to_vec(),
                    gap,
                    0.0,
                    lambda,
                    Owner::Cap(index),
                )
                .unilateral(),
            );
        }
        rows
    }
    fn director(&self, node: usize) -> Director {
        let row = node / self.sides;
        let side = node % self.sides;
        let around_nodes = [
            row * self.sides + (side + 1) % self.sides,
            row * self.sides + (side + self.sides - 1) % self.sides,
        ];
        let along_nodes = [
            (row + 1).min(self.rows - 1) * self.sides + side,
            row.saturating_sub(1) * self.sides + side,
        ];
        let around = sub(self.p[around_nodes[0]], self.p[around_nodes[1]]);
        let along = sub(self.p[along_nodes[0]], self.p[along_nodes[1]]);
        let raw = cross(around, along);
        let projected = if row == 0 {
            sub(raw, mul(self.tangent, dot(raw, self.tangent)))
        } else {
            raw
        };
        let magnitude = norm(projected);
        let normal = unit(projected);
        Director {
            point: add(self.p[node], mul(normal, self.thickness[row])),
            normal,
            around,
            along,
            around_nodes,
            along_nodes,
            magnitude,
            thickness: self.thickness[row],
            entry: row == 0,
        }
    }
    fn center_point(&self, outer: bool) -> V {
        let first = (self.rows - 1) * self.sides;
        let mut center = [0.0; 3];
        for i in 0..self.sides {
            center = add(center, mul(self.p[first + i], 1.0 / self.sides as f64));
        }
        if outer {
            add(
                center,
                mul(self.cap_normal(center), self.thickness[self.rows - 1]),
            )
        } else {
            center
        }
    }
    fn wall_point(&self, index: usize) -> V {
        let mut point = [0.0; 3];
        for vertex in &self.walls[index].vertices {
            let p = if vertex.node == self.rows * self.sides {
                self.center_point(vertex.outer)
            } else if vertex.outer {
                self.director(vertex.node).point
            } else {
                self.p[vertex.node]
            };
            point = add(point, mul(p, vertex.weight));
        }
        point
    }
    fn wall_gradient(&self, index: usize, gradient: V) -> Scratch {
        let mut s = Scratch::new();
        for vertex in &self.walls[index].vertices {
            if vertex.node == self.rows * self.sides {
                let first = (self.rows - 1) * self.sides;
                let center = self.center_point(false);
                let normal = self.cap_normal(center);
                let mut area = [0.0; 3];
                for i in 0..self.sides {
                    area = add(
                        area,
                        cross(
                            sub(self.p[first + i], center),
                            sub(self.p[first + (i + 1) % self.sides], center),
                        ),
                    );
                }
                let sign = if dot(area, normal) < 0.0 { -1.0 } else { 1.0 };
                let dual = mul(
                    sub(gradient, mul(normal, dot(gradient, normal))),
                    if vertex.outer {
                        sign * self.thickness[self.rows - 1] / norm(area).max(1e-12)
                    } else {
                        0.0
                    },
                );
                for i in 0..self.sides {
                    let edge = sub(
                        self.p[first + (i + 1) % self.sides],
                        self.p[first + (i + self.sides - 1) % self.sides],
                    );
                    s.add(
                        first + i,
                        mul(
                            add(mul(gradient, 1.0 / self.sides as f64), cross(edge, dual)),
                            vertex.weight,
                        ),
                    );
                }
                continue;
            }
            s.add(vertex.node, mul(gradient, vertex.weight));
            if !vertex.outer {
                continue;
            }
            let d = self.director(vertex.node);
            let mut dual = mul(
                if d.magnitude > 1e-12 {
                    sub(gradient, mul(d.normal, dot(gradient, d.normal)))
                } else {
                    gradient
                },
                d.thickness / d.magnitude.max(1e-12),
            );
            if d.entry {
                dual = sub(dual, mul(self.tangent, dot(dual, self.tangent)));
            }
            let around = cross(d.along, dual);
            let along = cross(dual, d.around);
            s.add(d.around_nodes[0], mul(around, vertex.weight));
            s.add(d.around_nodes[1], mul(around, -vertex.weight));
            s.add(d.along_nodes[0], mul(along, vertex.weight));
            s.add(d.along_nodes[1], mul(along, -vertex.weight));
        }
        s.rim(self);
        s
    }
    fn embedded_point(&self, index: usize) -> V {
        let sample = &self.embedded[index];
        let mut p = sample.rest;
        for i in 0..sample.nodes.len() {
            p = add(
                p,
                mul(
                    sub(self.p[sample.nodes[i]], self.rest[sample.nodes[i]]),
                    sample.weights[i],
                ),
            );
        }
        p
    }
    fn hit(&mut self, point: V, loaded: bool) -> Option<Hit> {
        let found = self.query.surface(&self.surface_rod, point, 0.003);
        let found = if found.is_none() && loaded {
            self.query.closest(&self.surface_rod, point)
        } else {
            found
        };
        found.map(|h| Hit {
            segment: h.segment,
            raw: h.raw,
            height: self.rings[h.segment].0
                + h.weight * (self.rings[h.segment + 1].0 - self.rings[h.segment].0),
            point: h.point,
            distance: h.distance,
        })
    }
    fn gap_gradients(&self, point: V, hit: Hit) -> (V, V, V) {
        let i = self
            .rings
            .partition_point(|r| r.0 <= hit.height)
            .clamp(1, self.rings.len() - 1);
        let (a, ra) = self.rings[i - 1];
        let (b, rb) = self.rings[i];
        let slope = (rb - ra) / (b - a).max(1e-12);
        crate::contact_gradient::swept_gap_gradients(
            point,
            self.surface_rod[hit.segment],
            self.surface_rod[hit.segment + 1],
            hit.raw,
            self.rings[hit.segment + 1].0 - self.rings[hit.segment].0,
            slope,
            self.normal,
        )
    }
    fn rod_gradient(&self, s: &mut Scratch, hit: Hit, point: V) {
        let (_, a, b) = self.gap_gradients(point, hit);
        for (endpoint, gradient) in [(hit.segment, a), (hit.segment + 1, b)] {
            let (segment, weight) = self.surface_bindings[endpoint];
            s.add(self.rod_first + segment, mul(gradient, 1.0 - weight));
            s.add(self.rod_first + segment + 1, mul(gradient, weight));
        }
    }
    fn gradient(&self, point: V, hit: Hit) -> V {
        self.gap_gradients(point, hit).0
    }
    fn bounds(&self) -> [f64; 6] {
        let mut b = [
            f64::INFINITY,
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        for p in &self.p[self.rod_first..] {
            for a in 0..3 {
                b[a] = b[a].min(p[a] - self.max_radius - 0.003);
                b[a + 3] = b[a + 3].max(p[a] + self.max_radius + 0.003);
            }
        }
        b
    }
    pub fn contacts(&mut self, solve: bool, refresh: bool) -> f64 {
        if solve && refresh {
            self.contacts(false, true);
            return self.contacts(true, false);
        }
        self.refresh_query();
        let mut projection = if solve {
            Some(ContactProjection::new(self))
        } else {
            None
        };
        let bounds = self.bounds();
        let near = |p: V| (0..3).all(|a| p[a] >= bounds[a] && p[a] <= bounds[a + 3]);
        let mut residual: f64 = 0.0;
        let walls: Vec<usize> = if refresh {
            (0..self.walls.len()).collect()
        } else {
            self.active_wall.clone()
        };
        let mut active = Vec::with_capacity(self.active_wall.len());
        let mut selected = std::collections::HashMap::<usize, (usize, f64)>::new();
        for index in walls {
            self.visits += 1;
            let point = self.wall_point(index);
            let lambda = self.walls[index].lambda;
            if !near(point) && lambda == 0.0 {
                continue;
            }
            let hit = match self.hit(point, lambda > 0.0) {
                Some(h) => h,
                None => {
                    if solve {
                        self.walls[index].lambda = 0.0
                    }
                    continue;
                }
            };
            let gap = hit.distance - self.radius(hit.height);
            residual = residual.max(-gap);
            if refresh && gap < 0.003 {
                let key = self.manifold_key(self.wall_groups[index], point, hit);
                let best = selected.entry(key).or_insert((index, gap));
                if gap < best.1 {
                    *best = (index, gap)
                }
            }
            if lambda > 0.0 {
                active.push(index)
            }
            if !solve || (gap >= 0.0 && lambda == 0.0) {
                continue;
            }
            let gradient = self.gradient(point, hit);
            let mut s = self.wall_gradient(index, gradient);
            self.rod_gradient(&mut s, hit, point);
            self.walls[index].lambda = projection.as_mut().unwrap().solve(
                self,
                &s.nodes[..s.count],
                &s.gradients[..s.count],
                gap,
                lambda,
            );
        }
        if refresh {
            active.extend(selected.values().map(|v| v.0));
            active.sort_unstable();
            active.dedup();
            self.active_wall = active;
        }
        let wall_residual = residual;
        residual = 0.0;
        let samples: Vec<usize> = if refresh {
            self.embedded_candidates()
        } else {
            self.active_embedded.clone()
        };
        let mut active = Vec::with_capacity(self.active_embedded.len());
        let mut selected = std::collections::HashMap::<usize, (usize, f64)>::new();
        for index in samples {
            self.visits += 1;
            let point = self.embedded_point(index);
            let lambda = self.embedded[index].lambda;
            if !near(point) && lambda == 0.0 {
                continue;
            }
            let hit = match self.hit(point, lambda > 0.0) {
                Some(h) => h,
                None => {
                    if solve {
                        self.embedded[index].lambda = 0.0
                    }
                    continue;
                }
            };
            let gap = hit.distance - self.radius(hit.height);
            residual = residual.max(-gap);
            if refresh && gap < 0.003 {
                let key = self.manifold_key(self.embedded_groups[index], point, hit);
                let best = selected.entry(key).or_insert((index, gap));
                if gap < best.1 {
                    *best = (index, gap)
                }
            }
            if lambda > 0.0 {
                active.push(index)
            }
            if !solve || (gap >= 0.0 && lambda == 0.0) {
                continue;
            }
            let gradient = self.gradient(point, hit);
            let mut s = Scratch::new();
            let e = &self.embedded[index];
            for i in 0..e.nodes.len() {
                s.add(e.nodes[i], mul(gradient, e.weights[i]));
            }
            s.rim(self);
            self.rod_gradient(&mut s, hit, point);
            self.embedded[index].lambda = projection.as_mut().unwrap().solve(
                self,
                &s.nodes[..s.count],
                &s.gradients[..s.count],
                gap,
                lambda,
            );
        }
        if refresh {
            active.extend(selected.values().map(|v| v.0));
            active.sort_unstable();
            active.dedup();
            self.active_embedded = active;
        }
        let cap = self.cap_contacts(solve, &mut projection);
        if refresh {
            self.contact_reference.copy_from_slice(&self.p);
            self.outer_reference = (0..self.rows * self.sides)
                .map(|i| self.director(i).point)
                .collect();
            self.outer_reference.push(self.center_point(true));
        }
        self.contact_residuals = [wall_residual, residual, cap];
        wall_residual.max(residual).max(cap)
    }
    pub fn contacts_need_refresh(&self) -> bool {
        if self.outer_reference.len() != self.rows * self.sides + 1 {
            return true;
        }
        let mut rod: f64 = 0.0;
        let mut tissue: f64 = 0.0;
        for i in 0..self.p.len() {
            let d = norm(sub(self.p[i], self.contact_reference[i]));
            if i >= self.rod_first {
                rod = rod.max(d)
            } else {
                tissue = tissue.max(d)
            }
        }
        let mut outer: f64 = 0.0;
        for i in 0..self.rows * self.sides {
            outer = outer.max(norm(sub(self.director(i).point, self.outer_reference[i])));
        }
        outer = outer.max(norm(sub(
            self.center_point(true),
            self.outer_reference[self.rows * self.sides],
        )));
        rod + outer.max(tissue * self.embedding_weight) > 0.001
    }
    fn manifold_key(&self, group: usize, point: V, hit: Hit) -> usize {
        let offset = sub(point, hit.point);
        let direction = (offset[0] >= 0.0) as usize
            + 2 * (offset[1] >= 0.0) as usize
            + 4 * (offset[2] >= 0.0) as usize;
        let segment = (hit.height / self.spacing()).floor() as usize;
        (group * self.rod_count + segment) * 8 + direction
    }
    fn embedded_candidates(&self) -> Vec<usize> {
        let mut result = Vec::new();
        for bucket in &self.buckets {
            let mut offsets = [
                f64::INFINITY,
                f64::INFINITY,
                f64::INFINITY,
                f64::NEG_INFINITY,
                f64::NEG_INFINITY,
                f64::NEG_INFINITY,
            ];
            for &node in &bucket.nodes {
                for a in 0..3 {
                    let shift = self.p[node][a] - self.rest[node][a];
                    offsets[a] = offsets[a].min(shift - 1e-12);
                    offsets[a + 3] = offsets[a + 3].max(shift + 1e-12);
                }
            }
            let mut bounds = [0.0; 6];
            for a in 0..3 {
                let spread = (offsets[a + 3] - offsets[a]) * bucket.outside;
                bounds[a] = bucket.bounds[a] + offsets[a] - spread;
                bounds[a + 3] = bucket.bounds[a + 3] + offsets[a + 3] + spread;
            }
            let overlaps = self.query.overlaps(&bounds, 0.003);
            if overlaps {
                result.extend_from_slice(&bucket.indices)
            } else {
                for &i in &bucket.indices {
                    if self.embedded[i].lambda != 0.0 {
                        result.push(i)
                    }
                }
            }
        }
        result.sort_unstable();
        result
    }
    fn cap_hit(&self, point: V) -> (f64, V, [f64; 12]) {
        let first = (self.rows - 1) * self.sides;
        let mut center = [0.0; 3];
        for i in 0..self.sides {
            center = add(center, mul(self.p[first + i], 1.0 / self.sides as f64));
        }
        let normal = self.cap_normal(center);
        let offset = sub(point, center);
        let signed = dot(offset, normal);
        let projected = sub(offset, mul(normal, signed));
        for i in 0..self.sides {
            let ab = sub(self.p[first + i], center);
            let ac = sub(self.p[first + (i + 1) % self.sides], center);
            let aa = dot(ab, ab);
            let cc = dot(ac, ac);
            let bc = dot(ab, ac);
            let denominator = aa * cc - bc * bc;
            if denominator < 1e-16 {
                continue;
            }
            let u = (cc * dot(projected, ab) - bc * dot(projected, ac)) / denominator;
            let v = (aa * dot(projected, ac) - bc * dot(projected, ab)) / denominator;
            if u < -1e-8 || v < -1e-8 || u + v > 1.0 + 1e-8 {
                continue;
            }
            let a = (1.0 - u - v).max(0.0);
            let b = u.max(0.0);
            let c = v.max(0.0);
            let total = a + b + c;
            let mut weights = [a / (total * self.sides as f64); 12];
            weights[i] += b / total;
            weights[(i + 1) % self.sides] += c / total;
            return (-signed, mul(normal, -1.0), weights);
        }
        let mut best = f64::INFINITY;
        let mut selected = 0;
        let mut weight = 0.0;
        let mut closest = [0.0; 3];
        for i in 0..self.sides {
            let a = self.p[first + i];
            let d = sub(self.p[first + (i + 1) % self.sides], a);
            let w = (dot(sub(point, a), d) / dot(d, d).max(1e-12)).clamp(0.0, 1.0);
            let p = add(a, mul(d, w));
            let distance = norm(sub(point, p));
            if distance < best {
                best = distance;
                selected = i;
                weight = w;
                closest = p;
            }
        }
        let mut weights = [0.0; 12];
        weights[selected] = 1.0 - weight;
        weights[(selected + 1) % self.sides] = weight;
        (
            best,
            if best > 1e-12 {
                mul(sub(point, closest), 1.0 / best)
            } else {
                mul(normal, -1.0)
            },
            weights,
        )
    }
    fn cap_contacts(&mut self, solve: bool, projection: &mut Option<ContactProjection>) -> f64 {
        let mut residual: f64 = 0.0;
        let first = (self.rows - 1) * self.sides;
        let mut center = [0.0; 3];
        for i in 0..self.sides {
            center = add(center, mul(self.p[first + i], 1.0 / self.sides as f64));
        }
        let mut bound: f64 = 0.0;
        for i in 0..self.sides {
            bound = bound.max(norm(sub(self.p[first + i], center)));
        }
        for index in 0..self.caps.len() {
            let cap = &self.caps[index];
            let coordinate = cap.height / self.spacing();
            let segment = (coordinate.floor() as usize).min(self.rod_count - 2);
            let weight = (coordinate - segment as f64).min(1.0);
            let radius = cap.radius;
            let lambda = cap.lambda;
            let a = self.rod_first + segment;
            let point = mix(self.p[a], self.p[a + 1], weight);
            let offset = sub(point, center);
            if norm(offset) > bound + radius && dot(offset, self.tangent) < 0.0 {
                if solve {
                    self.caps[index].lambda = 0.0
                }
                continue;
            }
            let (distance, normal, weights) = self.cap_hit(point);
            let tangent = unit(sub(self.p[a + 1], self.p[a]));
            let gap = distance - radius * (1.0 - dot(tangent, normal).powi(2)).max(0.0).sqrt();
            residual = residual.max(-gap);
            if !solve || (gap >= 0.0 && lambda == 0.0) {
                continue;
            }
            let mut s = Scratch::new();
            for i in 0..self.sides {
                s.add(first + i, mul(normal, -weights[i]));
            }
            s.add(a, mul(normal, 1.0 - weight));
            s.add(a + 1, mul(normal, weight));
            self.caps[index].lambda = projection.as_mut().unwrap().solve(
                self,
                &s.nodes[..s.count],
                &s.gradients[..s.count],
                gap,
                lambda,
            );
        }
        residual
    }
    fn cap_gap(&self, index: usize) -> f64 {
        let cap = &self.caps[index];
        let coordinate = cap.height / self.spacing();
        let segment = (coordinate.floor() as usize).min(self.rod_count - 2);
        let weight = (coordinate - segment as f64).min(1.0);
        let a = self.rod_first + segment;
        let point = mix(self.p[a], self.p[a + 1], weight);
        let (distance, normal, _) = self.cap_hit(point);
        let tangent = unit(sub(self.p[a + 1], self.p[a]));
        distance - cap.radius * (1.0 - dot(tangent, normal).powi(2)).max(0.0).sqrt()
    }
    // Diagnostic derivative includes both rotating contact normals and rotating rod cross-sections.
    // Replace with a tested analytic derivative before treating this prototype as a fast backend.
    fn cap_gradient(&mut self, index: usize) -> Scratch {
        let mut s = Scratch::new();
        let first = (self.rows - 1) * self.sides;
        let segment =
            ((self.caps[index].height / self.spacing()).floor() as usize).min(self.rod_count - 2);
        let mut nodes = (first..first + self.sides).collect::<Vec<_>>();
        nodes.extend([self.rod_first + segment, self.rod_first + segment + 1]);
        for node in nodes {
            let mut gradient = [0.0; 3];
            for axis in 0..3 {
                let original = self.p[node][axis];
                self.p[node][axis] = original - 1e-7;
                let lo = self.cap_gap(index);
                self.p[node][axis] = original + 1e-7;
                let hi = self.cap_gap(index);
                self.p[node][axis] = original;
                gradient[axis] = (hi - lo) / 2e-7;
            }
            s.add(node, gradient);
        }
        s
    }
}
