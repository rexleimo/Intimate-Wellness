use pelvic_contact::*;
fn main() {
    let args = std::env::args().collect::<Vec<_>>();
    let bytes = std::fs::read(&args[1]).unwrap();
    let values = bytes
        .chunks_exact(8)
        .map(|b| f64::from_le_bytes(b.try_into().unwrap()))
        .collect::<Vec<_>>();
    unsafe {
        let input = allocate(values.len());
        std::slice::from_raw_parts_mut(input, values.len()).copy_from_slice(&values);
        let model = create(input, values.len());
        assert!(!model.is_null());
        let length = values[19];
        let mut withdrawal = length + 0.008;
        let start = std::time::Instant::now();
        for i in 0..301 {
            let smooth = |x: f64| {
                let t = x.clamp(0.0, 1.0);
                t * t * (3.0 - 2.0 * t)
            };
            let request = if i <= 190 {
                -0.018 + (length + 0.026) * smooth((i as f64 - 20.0) / 140.0)
            } else {
                withdrawal + (-0.018 - withdrawal) * smooth((i as f64 - 190.0) / 50.0)
            };
            let ok = step(model, request, 1.0 / 48.0) != 0;
            let out = std::slice::from_raw_parts(output(model), 16);
            if i == 190 {
                withdrawal = out[0];
            }
            if i % 10 == 0 || !ok || out[2] == 2.0 {
                println!("frame={i} request={request:.6} advance={:.6} limit={} gap={:.8} rod={:.6} strain={:.9} volume={:.4} iterations={} seconds={:.3}",out[0],out[2],out[3],out[4],out[5],out[6],out[8],start.elapsed().as_secs_f64());
            }
            if !ok || out[2] == 2.0 {
                destroy(model);
                std::process::exit(1);
            }
        }
        destroy(model);
    }
}
