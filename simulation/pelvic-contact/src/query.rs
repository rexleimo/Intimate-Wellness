use crate::math::*;

#[derive(Clone, Copy)]
pub struct Closest {
    pub segment: usize,
    pub weight: f64,
    pub raw: f64,
    pub point: V,
    pub tangent: V,
    pub distance: f64,
}
#[derive(Clone, Copy)]
struct Segment {
    delta: V,
    squared: f64,
    tangent: V,
}
pub struct RodQuery {
    base: usize,
    count: usize,
    bounds: Vec<[f64; 6]>,
    radii: Vec<f64>,
    segments: Vec<Segment>,
    seed: usize,
    profile: Vec<(f64, f64)>,
    heights: Vec<f64>,
}
impl RodQuery {
    pub fn new(points: &[V], radii: &[f64], profile: &[(f64, f64)]) -> Self {
        let length = profile.last().map(|r| r.0).unwrap_or(0.0);
        let heights = (0..points.len())
            .map(|i| i as f64 * length / (points.len() - 1) as f64)
            .collect::<Vec<_>>();
        Self::with_heights(points, radii, profile, &heights)
    }
    pub fn with_heights(
        points: &[V],
        radii: &[f64],
        profile: &[(f64, f64)],
        heights: &[f64],
    ) -> Self {
        let base = (points.len() - 1).next_power_of_two();
        let mut result = Self {
            base,
            count: points.len() - 1,
            bounds: vec![[f64::INFINITY; 6]; base * 2],
            radii: vec![0.0; base * 2],
            segments: vec![
                Segment {
                    delta: [0.0; 3],
                    squared: 0.0,
                    tangent: [0.0; 3]
                };
                points.len() - 1
            ],
            seed: 0,
            profile: profile.to_vec(),
            heights: heights.to_vec(),
        };
        for i in 0..radii.len() {
            result.radii[base + i] = radii[i];
        }
        for i in (1..base).rev() {
            result.radii[i] = result.radii[i * 2].max(result.radii[i * 2 + 1]);
        }
        result.rebuild(points);
        result
    }
    fn leaf(&mut self, points: &[V], index: usize) {
        let mut b = [
            f64::INFINITY,
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        if index < self.count {
            let a = points[index];
            let end = points[index + 1];
            let delta = sub(end, a);
            self.segments[index] = Segment {
                delta,
                squared: dot(delta, delta),
                tangent: unit(delta),
            };
            for axis in 0..3 {
                b[axis] = a[axis].min(end[axis]);
                b[axis + 3] = a[axis].max(end[axis]);
            }
        }
        self.bounds[self.base + index] = b;
    }
    fn merge(&mut self, node: usize) {
        for a in 0..3 {
            self.bounds[node][a] = self.bounds[node * 2][a].min(self.bounds[node * 2 + 1][a]);
            self.bounds[node][a + 3] =
                self.bounds[node * 2][a + 3].max(self.bounds[node * 2 + 1][a + 3]);
        }
    }
    pub fn rebuild(&mut self, points: &[V]) {
        for i in 0..self.base {
            self.leaf(points, i);
        }
        for i in (1..self.base).rev() {
            self.merge(i);
        }
    }
    pub fn refresh(&mut self, points: &[V], index: usize) {
        if index > 0 {
            self.leaf(points, index - 1)
        }
        if index < self.count {
            self.leaf(points, index)
        }
        let mut a = (self.base + index.saturating_sub(1)) / 2;
        let mut b = (self.base + index.min(self.count - 1)) / 2;
        while a > 0 {
            self.merge(a);
            if b != a {
                self.merge(b)
            }
            a /= 2;
            b /= 2;
        }
    }
    fn distance(&self, p: V, node: usize) -> f64 {
        let mut result = 0.0;
        let b = self.bounds[node];
        for a in 0..3 {
            let d = (b[a] - p[a]).max(p[a] - b[a + 3]).max(0.0);
            result += d * d;
        }
        result
    }
    #[cfg(test)]
    pub fn near(&self, point: V, padding: f64) -> bool {
        let mut stack = [0; 128];
        let mut count = 1;
        stack[0] = 1;
        while count > 0 {
            count -= 1;
            let node = stack[count];
            let r = self.radii[node] + padding;
            if self.distance(point, node) > r * r {
                continue;
            }
            if node >= self.base {
                return true;
            }
            stack[count] = node * 2;
            stack[count + 1] = node * 2 + 1;
            count += 2;
        }
        false
    }
    pub fn overlaps(&self, bounds: &[f64; 6], padding: f64) -> bool {
        let mut stack = [0; 128];
        let mut count = 1;
        stack[0] = 1;
        while count > 0 {
            count -= 1;
            let node = stack[count];
            let r = self.radii[node] + padding;
            let b = self.bounds[node];
            let mut d = 0.0;
            for a in 0..3 {
                let gap = (b[a] - bounds[a + 3]).max(bounds[a] - b[a + 3]).max(0.0);
                d += gap * gap;
            }
            if d > r * r {
                continue;
            }
            if node >= self.base {
                return true;
            }
            stack[count] = node * 2;
            stack[count + 1] = node * 2 + 1;
            count += 2;
        }
        false
    }
    fn inspect(&self, points: &[V], point: V, index: usize, best: &mut Closest) {
        if index >= self.count {
            return;
        }
        let segment = self.segments[index];
        let a = points[index];
        let raw = dot(sub(point, a), segment.delta) / segment.squared.max(1e-12);
        let weight = raw.clamp(0.0, 1.0);
        let p = add(a, mul(segment.delta, weight));
        let distance = dot(sub(point, p), sub(point, p));
        if distance < best.distance || (distance == best.distance && index < best.segment) {
            *best = Closest {
                segment: index,
                weight,
                raw,
                point: p,
                tangent: segment.tangent,
                distance,
            };
        }
    }
    pub fn closest(&mut self, points: &[V], point: V) -> Option<Closest> {
        let mut best = Closest {
            segment: usize::MAX,
            weight: 0.0,
            raw: 0.0,
            point: [0.0; 3],
            tangent: [0.0; 3],
            distance: f64::INFINITY,
        };
        self.inspect(points, point, self.seed, &mut best);
        let mut stack = [0; 128];
        let mut count = 1;
        stack[0] = 1;
        while count > 0 {
            count -= 1;
            let node = stack[count];
            if self.distance(point, node) > best.distance {
                continue;
            }
            if node >= self.base {
                self.inspect(points, point, node - self.base, &mut best);
                continue;
            }
            let left = node * 2;
            let right = left + 1;
            let a = self.distance(point, left);
            let b = self.distance(point, right);
            let (near, far, dn, df) = if a < b {
                (left, right, a, b)
            } else {
                (right, left, b, a)
            };
            if df <= best.distance {
                stack[count] = far;
                count += 1
            }
            if dn <= best.distance {
                stack[count] = near;
                count += 1
            }
        }
        self.seed = best.segment;
        if best.segment == usize::MAX
            || (best.segment == 0 && best.raw < 0.0)
            || (best.segment == self.count - 1 && best.raw > 1.0)
        {
            return None;
        }
        best.distance = best.distance.sqrt();
        Some(best)
    }
    fn inspect_surface(
        &self,
        points: &[V],
        point: V,
        index: usize,
        best: &mut Option<Closest>,
        gap: &mut f64,
    ) {
        if index >= self.count {
            return;
        }
        let segment = self.segments[index];
        let a = points[index];
        let raw = dot(sub(point, a), segment.delta) / segment.squared.max(1e-12);
        if index == 0 && raw < 0.0 || index == self.count - 1 && raw > 1.0 {
            return;
        }
        let weight = raw.clamp(0.0, 1.0);
        let p = add(a, mul(segment.delta, weight));
        let distance = norm(sub(point, p));
        let candidate = distance
            - profile_radius(
                &self.profile,
                self.heights[index] + weight * (self.heights[index + 1] - self.heights[index]),
            );
        if candidate < *gap
            || (candidate == *gap && best.map(|b| index < b.segment).unwrap_or(true))
        {
            *gap = candidate;
            *best = Some(Closest {
                segment: index,
                weight,
                raw,
                point: p,
                tangent: segment.tangent,
                distance,
            });
        }
    }
    /// Minimum radial gap over the finite swept profile. Radius bounds safely prune distant branches.
    pub fn surface(&mut self, points: &[V], point: V, padding: f64) -> Option<Closest> {
        let mut best = None;
        let mut gap = padding;
        self.inspect_surface(points, point, self.seed, &mut best, &mut gap);
        let mut stack = [0; 128];
        let mut count = 1;
        stack[0] = 1;
        while count > 0 {
            count -= 1;
            let node = stack[count];
            let reach = self.radii[node] + gap;
            if reach < 0.0 || self.distance(point, node) > reach * reach {
                continue;
            }
            if node >= self.base {
                self.inspect_surface(points, point, node - self.base, &mut best, &mut gap);
                continue;
            }
            let l = node * 2;
            let r = l + 1;
            let dl = self.distance(point, l).sqrt() - self.radii[l];
            let dr = self.distance(point, r).sqrt() - self.radii[r];
            let (near, far, dn, df) = if dl < dr {
                (l, r, dl, dr)
            } else {
                (r, l, dr, dl)
            };
            if df <= gap {
                stack[count] = far;
                count += 1
            }
            if dn <= gap {
                stack[count] = near;
                count += 1
            }
        }
        if let Some(h) = best {
            self.seed = h.segment;
        }
        best
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nearest_and_updates_match_exhaustive_segments() {
        let mut points = (0..34)
            .map(|i| {
                [
                    0.01 * (i as f64 * 0.3).sin(),
                    i as f64 * 0.004,
                    0.004 * (i as f64 * 0.7).cos(),
                ]
            })
            .collect::<Vec<_>>();
        let mut q = RodQuery::new(&points, &vec![0.006; 33], &[(0.0, 0.006), (0.132, 0.006)]);
        for update in 0..10 {
            points[update + 3][0] += 0.0003;
            q.refresh(&points, update + 3);
            for i in 0..300 {
                let p = [
                    0.02 * (i as f64 * 0.71).sin(),
                    i as f64 * 0.0005 - 0.01,
                    0.01 * (i as f64 * 0.43).cos(),
                ];
                let mut d = f64::INFINITY;
                let mut selected = 0;
                let mut raw = 0.0;
                for j in 0..points.len() - 1 {
                    let delta = sub(points[j + 1], points[j]);
                    let t = dot(sub(p, points[j]), delta) / dot(delta, delta);
                    let v = sub(p, add(points[j], mul(delta, t.clamp(0.0, 1.0))));
                    if dot(v, v) < d {
                        d = dot(v, v);
                        selected = j;
                        raw = t;
                    }
                }
                let expected =
                    !(selected == 0 && raw < 0.0 || selected == points.len() - 2 && raw > 1.0);
                let actual = q.closest(&points, p);
                assert_eq!(actual.is_some(), expected);
                if let Some(hit) = actual {
                    assert_eq!(hit.segment, selected);
                    assert!((hit.distance - d.sqrt()).abs() < 1e-12);
                    if hit.distance < 0.006 {
                        assert!(q.near(p, 0.0));
                    }
                }
            }
        }
    }
    #[test]
    fn bounded_surface_matches_all_profile_segments() {
        let points = (0..34)
            .map(|i| {
                [
                    0.01 * (i as f64 * 0.3).sin(),
                    i as f64 * 0.004,
                    0.004 * (i as f64 * 0.7).cos(),
                ]
            })
            .collect::<Vec<_>>();
        let profile = [(0.0, 0.006), (0.04, 0.01), (0.1, 0.004), (0.132, 0.0)];
        let mut q = RodQuery::new(&points, &[0.01; 33], &profile);
        for i in 0..1000 {
            let p = [
                0.025 * (i as f64 * 0.71).sin(),
                i as f64 * 0.00015 - 0.01,
                0.02 * (i as f64 * 0.43).cos(),
            ];
            let mut gap = 0.003;
            let mut selected = None;
            for j in 0..33 {
                let d = sub(points[j + 1], points[j]);
                let t = dot(sub(p, points[j]), d) / dot(d, d);
                if j == 0 && t < 0.0 || j == 32 && t > 1.0 {
                    continue;
                }
                let w = t.clamp(0.0, 1.0);
                let candidate = norm(sub(p, add(points[j], mul(d, w))))
                    - profile_radius(&profile, (j as f64 + w) * 0.004);
                if candidate < gap {
                    gap = candidate;
                    selected = Some(j);
                }
            }
            let actual = q.surface(&points, p, 0.003);
            assert_eq!(actual.map(|h| h.segment), selected);
            if let Some(h) = actual {
                assert!(
                    (h.distance
                        - profile_radius(&profile, (h.segment as f64 + h.weight) * 0.004)
                        - gap)
                        .abs()
                        < 1e-12
                );
            }
        }
    }
}
