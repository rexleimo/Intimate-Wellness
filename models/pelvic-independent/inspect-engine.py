"""Save the installed engine schema; its binary defines the available XML features."""
from pathlib import Path
import mujoco

schema = mujoco.mj_printSchema(False, False)
Path(__file__).with_name('output').joinpath('engine-schema.txt').write_text(schema)
start = schema.find('deformable')
print(schema[start:start + 4000])
