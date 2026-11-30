use crate::math::*;
use crate::query::RodQuery;

#[derive(Clone)]
pub struct Edge {
    pub a: usize,
    pub b: usize,
    pub rest: f64,
    pub compliance: f64,
    pub tension: bool,
    pub lambda: f64,
}
#[derive(Clone)]
pub struct Bend {
    pub nodes: [usize; 3],
    pub rest: V,
    pub compliance: f64,
    pub lambda: V,
}
#[derive(Clone)]
pub struct Volume {
    pub nodes: [usize; 4],
    pub rest: f64,
    pub compliance: f64,
    pub lambda: f64,
}
#[derive(Clone)]
pub struct Limit {
    pub a: usize,
    pub b: usize,
    pub maximum: f64,
    pub lambda: f64,
}
#[derive(Clone)]
pub struct Coupling {
    pub node: usize,
    pub nodes: Vec<usize>,
    pub weights: Vec<f64>,
    pub rest: V,
    pub compliance: V,
    pub lambda: V,
}
pub struct WallVertex {
    pub node: usize,
    pub outer: bool,
    pub weight: f64,
}
pub struct WallSample {
    pub vertices: Vec<WallVertex>,
    pub lambda: f64,
}
pub struct Embedded {
    pub rest: V,
    pub nodes: Vec<usize>,
    pub weights: Vec<f64>,
    pub lambda: f64,
}
pub struct Cap {
    pub height: f64,
    pub radius: f64,
    pub lambda: f64,
}
pub struct Bucket {
    pub indices: Vec<usize>,
    pub nodes: Vec<usize>,
    pub bounds: [f64; 6],
    pub outside: f64,
}
pub struct Model {
    pub p: Vec<V>,
    pub previous: Vec<V>,
    pub rest: Vec<V>,
    pub mass: Vec<f64>,
    pub base_mass: Vec<f64>,
    pub rod_first: usize,
    pub rod_count: usize,
    pub rows: usize,
    pub sides: usize,
    pub rigid: bool,
    pub rod_edge_indices: Vec<usize>,
    pub drive_lambda: [f64; 3],
    pub contact_residuals: [f64; 3],
    pub surface_rod: Vec<V>,
    pub surface_bindings: Vec<(usize, f64)>,
    pub entry: V,
    pub tangent: V,
    pub direction: V,
    pub normal: V,
    pub length: f64,
    pub friction: f64,
    pub edges: Vec<Edge>,
    pub bends: Vec<Bend>,
    pub volumes: Vec<Volume>,
    pub limits: Vec<Limit>,
    pub couplings: Vec<Coupling>,
    pub walls: Vec<WallSample>,
    pub embedded: Vec<Embedded>,
    pub rings: Vec<(f64, f64)>,
    pub caps: Vec<Cap>,
    pub thickness: Vec<f64>,
    pub active_wall: Vec<usize>,
    pub active_embedded: Vec<usize>,
    pub wall_groups: Vec<usize>,
    pub embedded_groups: Vec<usize>,
    pub contact_reference: Vec<V>,
    pub outer_reference: Vec<V>,
    pub embedding_weight: f64,
    pub max_radius: f64,
    pub buckets: Vec<Bucket>,
    pub query: RodQuery,
    pub command: f64,
    pub elapsed: f64,
    pub previous_step: f64,
    pub failed: bool,
    pub material_blocked: bool,
    pub output: [f64; 16],
    pub iterations: usize,
    pub visits: usize,
}
struct Reader<'a> {
    data: &'a [f64],
    at: usize,
}
impl<'a> Reader<'a> {
    fn number(&mut self) -> Result<f64, ()> {
        let v = *self.data.get(self.at).ok_or(())?;
        self.at += 1;
        if v.is_finite() {
            Ok(v)
        } else {
            Err(())
        }
    }
    fn count(&mut self) -> Result<usize, ()> {
        let v = self.number()?;
        if v < 0.0 || v > 1000000.0 || v.fract() != 0.0 {
            Err(())
        } else {
            Ok(v as usize)
        }
    }
    fn v(&mut self) -> Result<V, ()> {
        Ok([self.number()?, self.number()?, self.number()?])
    }
    fn nodes(&mut self, n: usize) -> Result<Vec<usize>, ()> {
        (0..n).map(|_| self.count()).collect()
    }
    fn numbers(&mut self, n: usize) -> Result<Vec<f64>, ()> {
        (0..n).map(|_| self.number()).collect()
    }
}
impl Model {
    pub fn decode(data: &[f64]) -> Result<Self, ()> {
        let mut r = Reader { data, at: 0 };
        if r.number()? != 1.0 {
            return Err(());
        }
        let n = r.count()?;
        let rod_first = r.count()?;
        let rod_count = r.count()?;
        let rows = r.count()?;
        let sides = r.count()?;
        let rigid = r.count()? != 0;
        if n == 0
            || n > 10000
            || rod_count < 2
            || rod_count > 64
            || rod_first + rod_count != n
            || rows != 19
            || sides != 12
        {
            return Err(());
        }
        let entry = r.v()?;
        let tangent = r.v()?;
        let direction = r.v()?;
        let normal = r.v()?;
        let length = r.number()?;
        let friction = r.number()?;
        let p = (0..n).map(|_| r.v()).collect::<Result<Vec<_>, _>>()?;
        let mass = r.numbers(n)?;
        let ne = r.count()?;
        let mut edges = Vec::with_capacity(ne);
        for _ in 0..ne {
            edges.push(Edge {
                a: r.count()?,
                b: r.count()?,
                rest: r.number()?,
                compliance: r.number()?,
                tension: r.count()? != 0,
                lambda: 0.0,
            });
        }
        let nb = r.count()?;
        let mut bends = Vec::with_capacity(nb);
        for _ in 0..nb {
            bends.push(Bend {
                nodes: [r.count()?, r.count()?, r.count()?],
                rest: r.v()?,
                compliance: r.number()?,
                lambda: [0.0; 3],
            });
        }
        let nv = r.count()?;
        let mut volumes = Vec::with_capacity(nv);
        for _ in 0..nv {
            volumes.push(Volume {
                nodes: [r.count()?, r.count()?, r.count()?, r.count()?],
                rest: r.number()?,
                compliance: r.number()?,
                lambda: 0.0,
            });
        }
        let nl = r.count()?;
        let mut limits = Vec::with_capacity(nl);
        for _ in 0..nl {
            limits.push(Limit {
                a: r.count()?,
                b: r.count()?,
                maximum: r.number()?,
                lambda: 0.0,
            });
        }
        let nc = r.count()?;
        let mut couplings = Vec::with_capacity(nc);
        for _ in 0..nc {
            let node = r.count()?;
            let count = r.count()?;
            couplings.push(Coupling {
                node,
                nodes: r.nodes(count)?,
                weights: r.numbers(count)?,
                rest: r.v()?,
                compliance: r.v()?,
                lambda: [0.0; 3],
            });
        }
        let nw = r.count()?;
        let mut walls = Vec::with_capacity(nw);
        for _ in 0..nw {
            let count = r.count()?;
            let mut vertices = Vec::with_capacity(count);
            for _ in 0..count {
                vertices.push(WallVertex {
                    node: r.count()?,
                    outer: r.count()? != 0,
                    weight: r.number()?,
                });
            }
            walls.push(WallSample {
                vertices,
                lambda: 0.0,
            });
        }
        let ns = r.count()?;
        let mut embedded = Vec::with_capacity(ns);
        for _ in 0..ns {
            let count = r.count()?;
            embedded.push(Embedded {
                rest: r.v()?,
                nodes: r.nodes(count)?,
                weights: r.numbers(count)?,
                lambda: 0.0,
            });
        }
        let nr = r.count()?;
        let mut rings = Vec::with_capacity(nr);
        for _ in 0..nr {
            rings.push((r.number()?, r.number()?));
        }
        let nk = r.count()?;
        let mut caps = Vec::with_capacity(nk);
        for _ in 0..nk {
            caps.push(Cap {
                height: r.number()?,
                radius: r.number()?,
                lambda: 0.0,
            });
        }
        let thickness = r.numbers(rows)?;
        if r.at != data.len()
            || length <= 0.0
            || nr < 2
            || mass.iter().any(|v| *v < 0.0)
            || edges
                .iter()
                .any(|e| e.a >= n || e.b >= n || e.rest <= 0.0 || e.compliance < 0.0)
            || bends.iter().any(|b| b.nodes.iter().any(|i| *i >= n))
            || volumes
                .iter()
                .any(|v| v.nodes.iter().any(|i| *i >= n) || v.rest.abs() < 1e-12)
            || limits
                .iter()
                .any(|l| l.a >= n || l.b >= n || l.maximum <= 0.0)
            || couplings
                .iter()
                .any(|c| c.node >= n || c.nodes.iter().any(|i| *i >= n))
            || walls
                .iter()
                .any(|w| w.vertices.iter().any(|v| v.node > rows * sides))
            || embedded.iter().any(|e| e.nodes.iter().any(|i| *i >= n))
        {
            return Err(());
        }
        let max_radius = rings.iter().map(|r| r.1).fold(0.0, f64::max);
        let mut buckets = Vec::new();
        let mut indices = (0..embedded.len()).collect::<Vec<_>>();
        make_buckets(&embedded, &mut indices, &mut buckets);
        let spacing = length / (rod_count - 1) as f64;
        let mut segment_radii = vec![0.0_f64; rod_count - 1];
        for i in 0..rod_count - 1 {
            let lo = i as f64 * spacing;
            let hi = (i + 1) as f64 * spacing;
            for j in 0..rings.len() - 1 {
                let (a, ra) = rings[j];
                let (b, rb) = rings[j + 1];
                if b < lo || a > hi {
                    continue;
                }
                let x = lo.max(a);
                let y = hi.min(b);
                segment_radii[i] = segment_radii[i]
                    .max(ra + (rb - ra) * (x - a) / (b - a).max(1e-12))
                    .max(ra + (rb - ra) * (y - a) / (b - a).max(1e-12));
            }
        }
        let surface_bindings = rings
            .iter()
            .map(|r| {
                let coordinate = r.0 / spacing;
                let segment = (coordinate.floor() as usize).min(rod_count - 2);
                (segment, (coordinate - segment as f64).min(1.0))
            })
            .collect::<Vec<_>>();
        let surface_rod = surface_bindings
            .iter()
            .map(|(i, w)| mix(p[rod_first + *i], p[rod_first + *i + 1], *w))
            .collect::<Vec<_>>();
        let heights = rings.iter().map(|r| r.0).collect::<Vec<_>>();
        let radii = rings
            .windows(2)
            .map(|r| r[0].1.max(r[1].1))
            .collect::<Vec<_>>();
        let query = RodQuery::with_heights(&surface_rod, &radii, &rings, &heights);
        let wall_groups = walls
            .iter()
            .map(|w| {
                let node = w.vertices.iter().map(|v| v.node).min().unwrap_or(0);
                let outer = w.vertices.iter().all(|v| v.outer);
                let inner = w.vertices.iter().all(|v| !v.outer);
                node * 3
                    + if outer {
                        1
                    } else if inner {
                        0
                    } else {
                        2
                    }
            })
            .collect();
        let mut group_ids = std::collections::BTreeMap::new();
        let mut embedded_groups = Vec::with_capacity(embedded.len());
        for e in &embedded {
            let mut key = e.nodes.clone();
            key.sort_unstable();
            let next = group_ids.len();
            let group = *group_ids.entry(key).or_insert(next);
            embedded_groups.push(group);
        }
        let contact_reference = p.clone();
        let embedding_weight = 1.0 + 2.0 * buckets.iter().map(|b| b.outside).fold(0.0, f64::max);
        let rod_edge_indices = (0..rod_count - 1)
            .map(|i| {
                edges
                    .iter()
                    .position(|e| e.a == rod_first + i && e.b == rod_first + i + 1)
                    .unwrap_or(usize::MAX)
            })
            .collect();
        Ok(Self {
            previous: p.clone(),
            rest: p.clone(),
            p,
            base_mass: mass.clone(),
            mass,
            rod_first,
            rod_count,
            rows,
            sides,
            rigid,
            rod_edge_indices,
            drive_lambda: [0.0; 3],
            contact_residuals: [0.0; 3],
            surface_rod,
            surface_bindings,
            entry,
            tangent,
            direction,
            normal,
            length,
            friction,
            edges,
            bends,
            volumes,
            limits,
            couplings,
            walls,
            embedded,
            rings,
            caps,
            thickness,
            active_wall: Vec::new(),
            active_embedded: Vec::new(),
            wall_groups,
            embedded_groups,
            contact_reference,
            outer_reference: Vec::new(),
            embedding_weight,
            max_radius,
            buckets,
            query,
            command: -0.018,
            elapsed: 0.0,
            previous_step: 1.0 / 120.0,
            failed: false,
            material_blocked: false,
            output: [0.0; 16],
            iterations: 0,
            visits: 0,
        })
    }
    pub fn spacing(&self) -> f64 {
        self.length / (self.rod_count - 1) as f64
    }
    pub fn refresh_query(&mut self) {
        for i in 0..self.surface_bindings.len() {
            let (segment, weight) = self.surface_bindings[i];
            self.surface_rod[i] = mix(
                self.p[self.rod_first + segment],
                self.p[self.rod_first + segment + 1],
                weight,
            );
        }
        self.query.rebuild(&self.surface_rod);
    }
    pub fn radius(&self, height: f64) -> f64 {
        profile_radius(&self.rings, height)
    }
}

fn make_buckets(samples: &[Embedded], indices: &mut [usize], out: &mut Vec<Bucket>) {
    if indices.is_empty() {
        return;
    }
    let mut bounds = [
        f64::INFINITY,
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    for &i in indices.iter() {
        for a in 0..3 {
            bounds[a] = bounds[a].min(samples[i].rest[a]);
            bounds[a + 3] = bounds[a + 3].max(samples[i].rest[a]);
        }
    }
    if indices.len() > 128 {
        let axis = (0..3)
            .max_by(|&a, &b| (bounds[a + 3] - bounds[a]).total_cmp(&(bounds[b + 3] - bounds[b])))
            .unwrap();
        let middle = indices.len() / 2;
        indices.select_nth_unstable_by(middle, |&a, &b| {
            samples[a].rest[axis].total_cmp(&samples[b].rest[axis])
        });
        let (a, b) = indices.split_at_mut(middle);
        make_buckets(samples, a, out);
        make_buckets(samples, b, out);
        return;
    }
    let mut nodes = std::collections::BTreeSet::new();
    let mut outside: f64 = 0.0;
    for &i in indices.iter() {
        let s = &samples[i];
        nodes.extend(s.nodes.iter().copied());
        outside = outside.max(s.weights.iter().map(|w| (-w).max(0.0)).sum());
    }
    out.push(Bucket {
        indices: indices.to_vec(),
        nodes: nodes.into_iter().collect(),
        bounds,
        outside,
    });
}
