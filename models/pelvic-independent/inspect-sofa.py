"""Inspect the initialized native components without advancing the tissue."""
import json
import os
from pathlib import Path
from sofa_scene import create_scene, Sofa
from sofa_runtime import NativeMessages, components


if __name__ == '__main__':
    source = json.loads((Path(os.environ['PELVIC_MODEL_OUTPUT']) / 'model.json').read_text())
    with NativeMessages() as messages:
        root, *_ = create_scene(source, .001)
        print(json.dumps([{'path': obj.getPathName(), 'class': obj.getClassName(),
                           'state': str(obj.componentState.value)} for obj in components(root)]))
        print(json.dumps({'nativeMessages': messages.failures}))
        Sofa.Simulation.unload(root)
