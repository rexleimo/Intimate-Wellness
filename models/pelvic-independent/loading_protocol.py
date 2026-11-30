"""Shared requested feed/hold/withdrawal schedule; commands do not prescribe state."""
DURATION = 5.52


def command(at, metadata):
    initial, target = metadata['initialAdvance'], metadata['length'] + .008
    if at < .02:
        return initial, 'rest'
    if at < 2.02:
        u = (at - .02) / 2
        return initial + (target - initial) * u * u * (3 - 2 * u), 'loading'
    if at < 2.52:
        return target, 'hold'
    if at < 4.52:
        u = (at - 2.52) / 2
        return target + (initial - target) * u * u * (3 - 2 * u), 'withdrawal'
    return initial, 'free recovery'
