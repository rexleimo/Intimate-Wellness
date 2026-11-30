use crate::model::Model;
impl Model {
    pub fn state_size(&self) -> usize {
        26 + self.p.len() * 7
    }
    pub fn save_state(&self, out: &mut [f64]) -> bool {
        if out.len() != self.state_size() {
            return false;
        }
        out[..10].copy_from_slice(&[
            1.0,
            self.p.len() as f64,
            self.command,
            self.elapsed,
            self.previous_step,
            self.material_blocked as u8 as f64,
            self.failed as u8 as f64,
            self.iterations as f64,
            self.visits as f64,
            0.0,
        ]);
        out[10..26].copy_from_slice(&self.output);
        let mut at = 26;
        for p in &self.p {
            out[at..at + 3].copy_from_slice(p);
            at += 3
        }
        for p in &self.previous {
            out[at..at + 3].copy_from_slice(p);
            at += 3
        }
        out[at..].copy_from_slice(&self.mass);
        true
    }
    pub fn restore_state(&mut self, input: &[f64]) -> bool {
        if input.len() != self.state_size()
            || input[0] != 1.0
            || input[1] != self.p.len() as f64
            || !input.iter().all(|v| v.is_finite())
            || input[2] < -0.018
            || input[2] > self.length + 0.008
            || input[3] < 0.0
            || input[4] <= 0.0
            || input[7] < 0.0
            || input[8] < 0.0
            || input[7] > usize::MAX as f64
            || input[8] > usize::MAX as f64
            || input[26 + self.p.len() * 6..].iter().any(|v| *v < 0.0)
        {
            return false;
        }
        self.command = input[2];
        self.elapsed = input[3];
        self.previous_step = input[4];
        self.material_blocked = input[5] != 0.0;
        self.failed = input[6] != 0.0;
        self.iterations = input[7] as usize;
        self.visits = input[8] as usize;
        self.output.copy_from_slice(&input[10..26]);
        let mut at = 26;
        for p in &mut self.p {
            p.copy_from_slice(&input[at..at + 3]);
            at += 3
        }
        for p in &mut self.previous {
            p.copy_from_slice(&input[at..at + 3]);
            at += 3
        }
        self.mass.copy_from_slice(&input[at..]);
        self.clear_lambdas();
        self.active_wall.clear();
        self.active_embedded.clear();
        self.refresh_query();
        true
    }
}
