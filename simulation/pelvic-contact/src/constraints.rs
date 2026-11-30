use crate::math::*;
use crate::model::Model;
impl Model {
    pub fn predict(&mut self, dt: f64, depth: f64) {
        let damping = (-dt / 0.045).exp() * dt / self.previous_step;
        for i in 0..self.p.len() {
            if self.mass[i] > 0.0 {
                let p = self.p[i];
                self.p[i] = add(p, mul(sub(p, self.previous[i]), damping));
                self.previous[i] = p;
            }
        }
        self.previous_step = dt;
        self.clear_lambdas();
        for i in 0..self.rod_count {
            let node = self.rod_first + i;
            let arc = depth - self.length + i as f64 * self.spacing();
            let guided = self.rigid || i < 2 || arc < -0.005;
            self.mass[node] = if guided { 0.0 } else { self.base_mass[node] };
            if guided {
                let p = add(self.entry, mul(self.direction, arc));
                self.p[node] = p;
                self.previous[node] = p;
            }
        }
    }
    pub fn clear_lambdas(&mut self) {
        self.drive_lambda = [0.0; 3];
        for e in &mut self.edges {
            e.lambda = 0.0
        }
        for b in &mut self.bends {
            b.lambda = [0.0; 3]
        }
        for v in &mut self.volumes {
            v.lambda = 0.0
        }
        for l in &mut self.limits {
            l.lambda = 0.0
        }
        for c in &mut self.couplings {
            c.lambda = [0.0; 3]
        }
        for w in &mut self.walls {
            w.lambda = 0.0
        }
        for e in &mut self.embedded {
            e.lambda = 0.0
        }
        for c in &mut self.caps {
            c.lambda = 0.0
        }
    }
    pub fn elasticity(&mut self, dt: f64) {
        for b in &mut self.bends {
            let [a, c, d] = b.nodes;
            let alpha = b.compliance / (dt * dt);
            let denominator = self.mass[a] + 4.0 * self.mass[c] + self.mass[d] + alpha;
            for axis in 0..3 {
                let error =
                    self.p[a][axis] - 2.0 * self.p[c][axis] + self.p[d][axis] - b.rest[axis];
                let change = (-error - alpha * b.lambda[axis]) / denominator;
                self.p[a][axis] += self.mass[a] * change;
                self.p[c][axis] -= 2.0 * self.mass[c] * change;
                self.p[d][axis] += self.mass[d] * change;
                b.lambda[axis] += change;
            }
        }
        for e in &mut self.edges {
            let delta = sub(self.p[e.b], self.p[e.a]);
            let distance = norm(delta);
            let alpha = e.compliance / (dt * dt);
            let denominator = self.mass[e.a] + self.mass[e.b] + alpha;
            if distance < 1e-12 || denominator == 0.0 {
                continue;
            }
            let proposed = (e.rest - distance - alpha * e.lambda) / denominator;
            let change = if e.tension {
                (e.lambda + proposed).min(0.0) - e.lambda
            } else {
                proposed
            };
            let move_by = mul(delta, change / distance);
            self.p[e.a] = sub(self.p[e.a], mul(move_by, self.mass[e.a]));
            self.p[e.b] = add(self.p[e.b], mul(move_by, self.mass[e.b]));
            e.lambda += change;
        }
        for v in &mut self.volumes {
            let [a, b, c, d] = v.nodes;
            let x = sub(self.p[b], self.p[a]);
            let y = sub(self.p[c], self.p[a]);
            let z = sub(self.p[d], self.p[a]);
            let gb = mul(cross(y, z), 1.0 / v.rest);
            let gc = mul(cross(z, x), 1.0 / v.rest);
            let gd = mul(cross(x, y), 1.0 / v.rest);
            let ga = mul(add(gb, add(gc, gd)), -1.0);
            let gs = [ga, gb, gc, gd];
            let alpha = v.compliance / (dt * dt);
            let mut denominator = alpha;
            for i in 0..4 {
                denominator += self.mass[v.nodes[i]] * dot(gs[i], gs[i]);
            }
            if denominator <= 0.0 {
                continue;
            }
            let change = (-(dot(x, gb) - 1.0) - alpha * v.lambda) / denominator;
            for i in 0..4 {
                let n = v.nodes[i];
                self.p[n] = add(self.p[n], mul(gs[i], self.mass[n] * change));
            }
            v.lambda += change;
        }
        for c in &mut self.couplings {
            let mut weight = self.mass[c.node];
            for i in 0..c.nodes.len() {
                weight += self.mass[c.nodes[i]] * c.weights[i] * c.weights[i];
            }
            for axis in 0..3 {
                let alpha = c.compliance[axis] / (dt * dt);
                let mut error = self.p[c.node][axis] - c.rest[axis];
                for i in 0..c.nodes.len() {
                    error -= c.weights[i] * self.p[c.nodes[i]][axis];
                }
                let change = (-error - alpha * c.lambda[axis]) / (weight + alpha);
                self.p[c.node][axis] += self.mass[c.node] * change;
                for i in 0..c.nodes.len() {
                    self.p[c.nodes[i]][axis] -= self.mass[c.nodes[i]] * c.weights[i] * change;
                }
                c.lambda[axis] += change;
            }
        }
    }
    pub fn material_limits(&mut self) {
        for l in &mut self.limits {
            let delta = sub(self.p[l.b], self.p[l.a]);
            let distance = norm(delta);
            let gap = l.maximum * (1.0 - 1e-9) - distance;
            let weight = self.mass[l.a] + self.mass[l.b];
            if distance < 1e-12 || weight == 0.0 || (gap >= 0.0 && l.lambda == 0.0) {
                continue;
            }
            let next = (l.lambda - gap / weight).max(0.0);
            let change = next - l.lambda;
            let move_by = mul(delta, change / distance);
            self.p[l.a] = add(self.p[l.a], mul(move_by, self.mass[l.a]));
            self.p[l.b] = sub(self.p[l.b], mul(move_by, self.mass[l.b]));
            l.lambda = next;
        }
    }
    pub fn planes(&mut self) {
        let mut center = [0.0; 3];
        for i in 0..self.sides {
            let offset = dot(sub(self.p[i], self.entry), self.tangent);
            self.p[i] = sub(self.p[i], mul(self.tangent, offset));
            center = add(center, mul(self.p[i], 1.0 / self.sides as f64));
        }
        for i in 0..self.sides {
            self.p[i] = add(self.p[i], sub(self.entry, center));
        }
        let first = (self.rows - 1) * self.sides;
        let mut middle = [0.0; 3];
        let mut total = 0.0;
        for i in first..first + self.sides {
            let mass = 1.0 / self.mass[i];
            middle = add(middle, mul(self.p[i], mass));
            total += mass;
        }
        middle = mul(middle, 1.0 / total);
        let normal = self.cap_normal(middle);
        for i in first..first + self.sides {
            self.p[i] = sub(self.p[i], mul(normal, dot(sub(self.p[i], middle), normal)));
        }
    }
    pub fn cap_normal(&self, middle: V) -> V {
        let first = (self.rows - 1) * self.sides;
        let mut n = [0.0; 3];
        for i in 0..self.sides {
            n = add(
                n,
                cross(
                    sub(self.p[first + i], middle),
                    sub(self.p[first + (i + 1) % self.sides], middle),
                ),
            );
        }
        let n = unit(n);
        if dot(n, self.tangent) < 0.0 {
            mul(n, -1.0)
        } else {
            n
        }
    }
    pub fn chain(&mut self) {
        if self.rigid {
            return;
        }
        let mut diagonal = [0.0; 64];
        let mut upper = [0.0; 64];
        let mut rhs = [0.0; 64];
        let mut normals = [[0.0; 3]; 64];
        let mut nodes = [0; 64];
        let mut count = 0;
        for i in 0..self.rod_count - 1 {
            let a = self.rod_first + i;
            let b = a + 1;
            if self.mass[a] + self.mass[b] == 0.0 {
                continue;
            }
            nodes[count] = a;
            let delta = sub(self.p[b], self.p[a]);
            let distance = norm(delta);
            let n = unit(delta);
            normals[count] = n;
            diagonal[count] = self.mass[a] + self.mass[b];
            rhs[count] = self.spacing() - distance;
            if count > 0 && nodes[count - 1] + 1 == a {
                upper[count - 1] = -self.mass[a] * dot(normals[count - 1], n);
            }
            count += 1;
        }
        for i in 1..count {
            let factor = upper[i - 1] / diagonal[i - 1].max(1e-12);
            diagonal[i] -= factor * upper[i - 1];
            rhs[i] -= factor * rhs[i - 1];
        }
        let mut change = [0.0; 64];
        for i in (0..count).rev() {
            change[i] = (rhs[i]
                - if i + 1 < count {
                    upper[i] * change[i + 1]
                } else {
                    0.0
                })
                / diagonal[i].max(1e-12);
        }
        for i in 0..count {
            let a = nodes[i];
            let b = a + 1;
            self.p[a] = sub(self.p[a], mul(normals[i], self.mass[a] * change[i]));
            self.p[b] = add(self.p[b], mul(normals[i], self.mass[b] * change[i]));
        }
    }
    pub fn measure(&self) -> (f64, f64, f64) {
        let mut rod: f64 = 0.0;
        for i in 0..self.rod_count - 1 {
            rod = rod.max(
                (norm(sub(
                    self.p[self.rod_first + i + 1],
                    self.p[self.rod_first + i],
                )) / self.spacing()
                    - 1.0)
                    .abs(),
            );
        }
        let mut strain: f64 = 0.0;
        for l in &self.limits {
            strain = strain.max(norm(sub(self.p[l.a], self.p[l.b])) / l.maximum);
        }
        let mut volume: f64 = 1.0;
        for v in &self.volumes {
            let [a, b, c, d] = v.nodes;
            volume = volume.min(determinant(self.p[a], self.p[b], self.p[c], self.p[d]) / v.rest);
        }
        (rod, strain, volume)
    }
}
