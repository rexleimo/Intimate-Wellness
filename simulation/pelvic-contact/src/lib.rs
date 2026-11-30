mod boundary;
mod constraints;
mod contact;
#[path = "contact-gradient.rs"]
mod contact_gradient;
mod equilibrium;
mod feasibility;
mod linear;
mod math;
mod model;
mod projection;
mod query;
mod repair;
mod state;
use math::*;
use model::Model;

impl Model {
    fn trial(&mut self, target: f64, dt: f64, refinement: usize) -> bool {
        let origin = self.command;
        let steps = (dt * 96.0).ceil().max(1.0) as usize * refinement;
        let h = dt / steps as f64;
        for step in 1..=steps {
            let depth = origin + (target - origin) * step as f64 / steps as f64;
            let lower = self.command;
            self.predict(h, self.command);
            for iteration in 0..8 {
                self.iterations += 1;
                let refresh = iteration == 0 && step == 1
                    || iteration % 4 == 0 && self.contacts_need_refresh();
                self.equilibrium(h, refresh, depth, lower, false);
                if iteration >= 3 && iteration % 4 == 3 {
                    let error = self.contacts(false, false);
                    let (rod, strain, volume) = self.measure();
                    if error <= 0.000075
                        && rod < 0.0004
                        && strain <= 1.0 + 1e-4
                        && volume > 0.0
                        && ((self.command - depth).abs() < 1e-6
                            || depth > lower
                                && strain >= 1.0 - 1e-6
                                && self.limits.iter().any(|l| l.lambda > 1e-14))
                    {
                        self.repair_material();
                        if self.contacts(false, false) <= 0.00009 && self.measure().1 <= 1.0 + 1e-10
                        {
                            break;
                        }
                    }
                }
            }
            let (_, strain, _) = self.measure();
            if strain > 1.0 {
                self.repair_material();
            }
            let mut residual = self.contacts(false, false);
            let (mut rod, mut strain, mut volume) = self.measure();
            for _ in 0..3 {
                if residual <= 0.0001 && rod <= 0.001 && strain <= 1.0 + 1e-10 && volume > 0.0 {
                    break;
                }
                for iteration in 0..8 {
                    self.iterations += 1;
                    self.equilibrium(h, iteration == 0, depth, lower, true);
                }
                self.repair_material();
                residual = self.contacts(false, false);
                let m = self.measure();
                rod = m.0;
                strain = m.1;
                volume = m.2;
            }
            self.output[3] = residual;
            self.output[4] = rod;
            self.output[5] = strain;
            self.output[6] = volume;
            if residual > 0.0001
                || rod > 0.001
                || strain > 1.0 + 1e-10
                || volume <= 0.0
                || !self.p.iter().flatten().all(|v| v.is_finite())
            {
                return false;
            }
        }
        for refinement in 0..5 {
            self.repair_material();
            let residual = self.contacts(false, true);
            let (rod, strain, volume) = self.measure();
            self.output[3] = residual;
            self.output[4] = rod;
            self.output[5] = strain;
            self.output[6] = volume;
            if residual <= 0.0001
                && rod <= 0.001
                && strain <= 1.0 + 1e-10
                && volume > 0.0
                && ((self.command - target).abs() < 1e-5
                    || target >= origin
                        && strain >= 1.0 - 1e-6
                        && self.limits.iter().any(|l| l.lambda > 1e-14))
            {
                return true;
            }
            if refinement == 4 {
                return false;
            }
            for iteration in 0..8 {
                self.iterations += 1;
                self.equilibrium(h, iteration == 0, target, origin, true);
            }
        }
        false
    }
    pub fn step(&mut self, requested: f64, dt: f64) -> bool {
        if self.failed || !requested.is_finite() || !dt.is_finite() || dt <= 0.0 || dt > 0.1 {
            return false;
        }
        let p = self.p.clone();
        let previous = self.previous.clone();
        let mass = self.mass.clone();
        let origin = self.command;
        let old_step = self.previous_step;
        self.output[11..].fill(0.0);
        let certified = requested > origin && self.forward_blocked();
        let target = if certified {
            origin
        } else {
            origin
                + (requested.clamp(-0.018, self.length + 0.008) - origin)
                    .clamp(-0.18 * dt, 0.18 * dt)
        };
        let mut first_failure = 0.0;
        let mut accepted = false;
        let mut fraction = 1.0;
        if target <= 0.0 && (0..self.rod_first).all(|i| norm(sub(self.p[i], self.rest[i])) < 1e-9) {
            for i in 0..self.rod_count {
                let node = self.rod_first + i;
                let p = add(
                    self.entry,
                    mul(
                        self.direction,
                        target - self.length + i as f64 * self.spacing(),
                    ),
                );
                self.p[node] = p;
                self.previous[node] = p;
            }
            self.command = target;
            self.elapsed += dt;
            let (rod, strain, volume) = self.measure();
            self.output = [
                target,
                requested,
                0.0,
                0.0,
                rod,
                strain,
                volume,
                self.elapsed,
                self.iterations as f64,
                self.visits as f64,
                1.0,
                0.0,
                0.0,
                0.0,
                0.0,
                0.0,
            ];
            return true;
        }
        // Refine physical integration while retaining the same requested motion and elapsed time.
        // A smaller, merely admissible advance cannot stand in for a converged requested step.
        for refinement in [1, 2, 4] {
            self.p.copy_from_slice(&p);
            self.previous.copy_from_slice(&previous);
            self.mass.copy_from_slice(&mass);
            self.command = origin;
            self.previous_step = old_step;
            if self.trial(target, dt, refinement)
                && (self.command >= target - 1e-5
                    || target <= origin
                    || certified
                    || self.forward_blocked())
            {
                accepted = true;
                break;
            }
            if refinement == 1 {
                self.output[11] = self.command;
                self.output[12] = self.output[3];
                self.output[13] = self.output[5];
                self.output[14] = self.drive_lambda[0];
                self.output[15] = self.drive_lambda[1];
                first_failure = if self.output[3] <= 0.0001
                    && self.output[4] <= 0.001
                    && self.output[6] > 0.0
                    && self.output[5] > 1.0
                {
                    1.0
                } else {
                    2.0
                };
            }
        }
        if accepted && (target - origin).abs() > 1e-12 {
            fraction = ((self.command - origin) / (target - origin)).clamp(0.0, 1.0);
        }
        if accepted && requested < origin - 1e-9 && self.command >= origin - 1e-10 {
            accepted = false;
        }
        self.material_blocked = accepted
            && requested > origin
            && self.output[5] >= 1.0 - 1e-6
            && (certified || self.command < target - 1e-6);
        if accepted
            && self.command < target - 1e-5
            && requested > origin
            && !certified
            && !self.forward_blocked()
        {
            accepted = false;
            self.material_blocked = false;
        }
        self.elapsed += dt;
        self.output[0] = self.command;
        self.output[1] = requested;
        self.output[2] = if !accepted {
            2.0
        } else if self.material_blocked {
            1.0
        } else if fraction == 0.0 && first_failure == 2.0 {
            2.0
        } else {
            0.0
        };
        self.output[7] = self.elapsed;
        self.output[8] = self.iterations as f64;
        self.output[9] = self.visits as f64;
        self.output[10] = fraction;
        self.failed = !accepted;
        accepted
    }
}

#[no_mangle]
pub extern "C" fn allocate(len: usize) -> *mut f64 {
    Box::leak(vec![0.0; len].into_boxed_slice()).as_mut_ptr()
}
#[no_mangle]
pub unsafe extern "C" fn create(ptr: *mut f64, len: usize) -> *mut Model {
    let data = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len));
    match Model::decode(&data) {
        Ok(model) => Box::into_raw(Box::new(model)),
        Err(_) => std::ptr::null_mut(),
    }
}
#[no_mangle]
pub unsafe extern "C" fn step(ptr: *mut Model, requested: f64, dt: f64) -> u32 {
    (*ptr).step(requested, dt) as u32
}
#[no_mangle]
pub unsafe extern "C" fn positions(ptr: *mut Model) -> *const f64 {
    (*ptr).p.as_ptr() as *const f64
}
#[no_mangle]
pub unsafe extern "C" fn output(ptr: *mut Model) -> *const f64 {
    (*ptr).output.as_ptr()
}
#[no_mangle]
pub unsafe extern "C" fn diagnostics(ptr: *mut Model) -> *const f64 {
    (*ptr).contact_residuals.as_ptr()
}
#[no_mangle]
pub unsafe extern "C" fn destroy(ptr: *mut Model) {
    if !ptr.is_null() {
        drop(Box::from_raw(ptr));
    }
}
#[no_mangle]
pub unsafe extern "C" fn free_buffer(ptr: *mut f64, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
}
#[no_mangle]
pub unsafe extern "C" fn state_size(ptr: *mut Model) -> usize {
    (*ptr).state_size()
}
#[no_mangle]
pub unsafe extern "C" fn save_state(ptr: *mut Model, out: *mut f64, len: usize) -> u32 {
    (*ptr).save_state(std::slice::from_raw_parts_mut(out, len)) as u32
}
#[no_mangle]
pub unsafe extern "C" fn restore_state(ptr: *mut Model, input: *const f64, len: usize) -> u32 {
    (*ptr).restore_state(std::slice::from_raw_parts(input, len)) as u32
}
