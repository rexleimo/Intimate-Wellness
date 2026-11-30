pub type V = [f64; 3];
pub fn add(a: V, b: V) -> V {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
pub fn sub(a: V, b: V) -> V {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn mul(a: V, s: f64) -> V {
    [a[0] * s, a[1] * s, a[2] * s]
}
pub fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn norm(a: V) -> f64 {
    dot(a, a).sqrt()
}
pub fn unit(a: V) -> V {
    mul(a, 1.0 / norm(a).max(1e-12))
}
pub fn mix(a: V, b: V, t: f64) -> V {
    add(mul(a, 1.0 - t), mul(b, t))
}
pub fn determinant(a: V, b: V, c: V, d: V) -> f64 {
    dot(sub(b, a), cross(sub(c, a), sub(d, a)))
}
pub fn profile_radius(rings: &[(f64, f64)], height: f64) -> f64 {
    if rings.len() < 2 || height < 0.0 || height > rings.last().unwrap().0 {
        return 0.0;
    }
    let mut lo = 0;
    let mut hi = rings.len() - 1;
    while hi - lo > 1 {
        let m = (lo + hi) / 2;
        if rings[m].0 <= height {
            lo = m
        } else {
            hi = m
        }
    }
    let (a, ra) = rings[lo];
    let (b, rb) = rings[hi];
    ra + (rb - ra) * ((height - a) / (b - a).max(1e-12)).clamp(0.0, 1.0)
}
