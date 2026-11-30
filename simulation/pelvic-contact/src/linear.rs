pub struct SpdFactor {
    size: usize,
    lower: Vec<f64>,
}
impl SpdFactor {
    pub fn new(matrix: &[f64], size: usize) -> Option<Self> {
        let mut lower = vec![0.0; size * size];
        let scale = (0..size)
            .map(|i| matrix[i * size + i])
            .fold(1e-30, f64::max);
        for row in 0..size {
            for col in 0..=row {
                let mut value = matrix[row * size + col];
                if row == col {
                    value += scale * 1e-12;
                }
                for k in 0..col {
                    value -= lower[row * size + k] * lower[col * size + k];
                }
                if row == col {
                    if value <= 0.0 {
                        return None;
                    }
                    lower[row * size + col] = value.sqrt();
                } else {
                    lower[row * size + col] = value / lower[col * size + col];
                }
            }
        }
        Some(Self { size, lower })
    }
    pub fn solve_into(&self, rhs: &[f64], result: &mut [f64]) {
        let n = self.size;
        for row in 0..n {
            let mut value = rhs[row];
            for col in 0..row {
                value -= self.lower[row * n + col] * result[col];
            }
            result[row] = value / self.lower[row * n + row];
        }
        for row in (0..n).rev() {
            let mut value = result[row];
            for col in row + 1..n {
                value -= self.lower[col * n + row] * result[col];
            }
            result[row] = value / self.lower[row * n + row];
        }
    }
}
