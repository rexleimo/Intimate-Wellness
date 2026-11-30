# Incremental contact animation preparation

Date: 2026-11-28. Status: implemented locally.

The uterus view previously withheld every simulated frame until all 301 frames had been computed. Near contact, individual output frames can take seconds or longer. Its five-frame progress cadence hid that work while the entire view remained unavailable.

The timeline observer now runs after each output frame. The worker publishes the first frame immediately, then only newly completed frames after five frames or 100 ms of computation. A slow frame therefore triggers delivery when it finishes. Intermediate messages copy their buffers because the solver retains earlier frames for stationary-state reuse. Final delivery still transfers the complete timeline with its shared buffers; only that final result enters the existing bounded cache.

The view can inspect and play the completed prefix. Seeking clamps to the last available frame. Playback waits there and resumes when new frames arrive, without jumping over the wait. Chapters outside the prepared range remain unavailable; the final peak chapter remains unavailable until the complete timeline is known. Parameter changes terminate a superseded worker as before.

Embedded surface contact now reuses profile radius envelopes. A value comparison of every ring, profile length and rod segment count invalidates this geometry when inputs change, including in-place ring edits. Contact sampling, integration, material bounds and acceptance tolerances are unchanged.

This improves initial usability and avoids repeated envelope construction. It does not establish a fast complete pelvic cycle or reverse the rejected shape, collision and physiological acceptance recorded in ADR 0010. Intermediate frame copying adds bounded message traffic and transient memory; final transfer restores the original complete-timeline cache representation. Lowering contact quality or changing model limits was rejected as a performance shortcut.

Validation and measured scope: [contact loading verification](../verification/contact-loading.md).
