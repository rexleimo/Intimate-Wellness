use crate::math::*;

/// Exact derivative of distance-to-segment minus radius at the projected material coordinate.
/// The endpoint terms include movement of the projected coordinate when the rod rotates.
pub fn swept_gap_gradients(
    point: V,
    a: V,
    b: V,
    raw: f64,
    spacing: f64,
    slope: f64,
    fallback: V,
) -> (V, V, V) {
    let delta = sub(b, a);
    let squared = dot(delta, delta).max(1e-24);
    let weight = raw.clamp(0.0, 1.0);
    let offset = sub(point, add(a, mul(delta, weight)));
    let distance = norm(offset);
    let radial = if distance > 1e-12 {
        mul(offset, 1.0 / distance)
    } else {
        fallback
    };
    if raw <= 0.0 || raw >= 1.0 {
        return (radial, mul(radial, weight - 1.0), mul(radial, -weight));
    }
    let coefficient = slope * spacing / squared;
    let point_gradient = sub(radial, mul(delta, coefficient));
    let a_gradient = add(
        mul(radial, weight - 1.0),
        mul(add(mul(delta, 1.0 - weight), offset), coefficient),
    );
    let b_gradient = add(
        mul(radial, -weight),
        mul(sub(mul(delta, weight), offset), coefficient),
    );
    (point_gradient, a_gradient, b_gradient)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tapered_surface_jacobian_matches_finite_differences() {
        for slope in [-1.7, 0.0, 2.3] {
            for raw in [-0.3, 0.42, 1.3] {
                let a = [0.003, 0.001, -0.002];
                let b = [0.006, 0.009, 0.001];
                let delta = sub(b, a);
                let orthogonal = unit(cross(delta, [0.1, 0.3, 1.0]));
                let point = add(add(a, mul(delta, raw)), mul(orthogonal, 0.015));
                let spacing = 0.007;
                let gradients =
                    swept_gap_gradients(point, a, b, raw, spacing, slope, [1.0, 0.0, 0.0]);
                let values = [point, a, b];
                let analytic = [gradients.0, gradients.1, gradients.2];
                let gap = |v: [V; 3]| {
                    let d = sub(v[2], v[1]);
                    let t = (dot(sub(v[0], v[1]), d) / dot(d, d)).clamp(0.0, 1.0);
                    norm(sub(v[0], add(v[1], mul(d, t)))) - (0.01 + slope * spacing * t)
                };
                for node in 0..3 {
                    for axis in 0..3 {
                        let mut lo = values;
                        let mut hi = values;
                        lo[node][axis] -= 1e-8;
                        hi[node][axis] += 1e-8;
                        let numeric = (gap(hi) - gap(lo)) / 2e-8;
                        assert!(
                            (numeric - analytic[node][axis]).abs() < 1e-7,
                            "slope={slope} raw={raw} node={node} axis={axis}: {numeric} != {}",
                            analytic[node][axis]
                        );
                    }
                }
                assert!(norm(add(gradients.0, add(gradients.1, gradients.2))) < 1e-12);
            }
        }
    }
}
