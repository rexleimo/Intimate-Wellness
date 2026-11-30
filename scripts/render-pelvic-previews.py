"""Render static prop previews from the same meshes used by the study (requires Playwright)."""
import argparse
import base64
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--url', default='http://127.0.0.1:3016')
parser.add_argument('--chrome', type=Path)
args = parser.parse_args()
output = Path(__file__).resolve().parents[1] / 'public/images/props'
output.mkdir(parents=True, exist_ok=True)

with sync_playwright() as pw:
    launch = {'headless': True, 'args': ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']}
    if args.chrome:
        launch['executable_path'] = str(args.chrome)
    browser = pw.chromium.launch(**launch)
    page = browser.new_page()
    page.goto(args.url)
    previews = page.evaluate('''async (appBase) => {
      const source=await (await fetch(`${appBase}/pelvic-mold.ts`)).text();
      const threeUrl=source.match(/from\\s+['"]([^'"]*three[^'"]*)['"]/)[1];
      const T = await import(threeUrl);
      const {parseMolds} = await import(`${appBase}/pelvic-mold.ts`);
      const {createMoldCatalog} = await import(`${appBase}/pelvic-mold-catalog.ts`);
      const original = await parseMolds(await (await fetch('/models/pelvic-molds.glb')).arrayBuffer());
      const catalog = createMoldCatalog(original);
      const renderer = new T.WebGLRenderer({antialias:true, preserveDrawingBuffer:true});
      renderer.setSize(640,400);
      renderer.setPixelRatio(1);
      renderer.setClearColor('#1b2029');
      renderer.outputColorSpace = T.SRGBColorSpace;
      const scene = new T.Scene();
      scene.add(new T.HemisphereLight(0xf3f6ff,0x647184,1.3));
      for(const [color,power,position] of [[0xfff2e5,3.2,[-1,-2,3]],[0xbadfff,2.4,[2,1,2]]]) {
        const light=new T.DirectionalLight(color,power); light.position.set(...position); scene.add(light);
      }
      const camera = new T.OrthographicCamera(-1,1,1,-1,0.001,20);
      camera.up.set(0,0,1);
      const result=[];
      for(const [family,models] of Object.entries(catalog)) for(const [size,mold] of models()) {
        const mesh=new T.Mesh(mold.geometry.clone(),mold.material.clone());
        mesh.rotation.set(0,Math.PI/2,-0.13);
        scene.add(mesh); mesh.updateMatrixWorld(true);
        const box = new T.Box3().setFromObject(mesh);
        const center=box.getCenter(new T.Vector3());
        camera.position.copy(center).add(new T.Vector3(0.12,-1.3,0.85).multiplyScalar(3));
        camera.lookAt(center); camera.updateMatrixWorld();
        const bounds=new T.Box3();
        for(const x of [box.min.x,box.max.x]) for(const y of [box.min.y,box.max.y]) for(const z of [box.min.z,box.max.z])
          bounds.expandByPoint(new T.Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse));
        const extent=bounds.getSize(new T.Vector3());
        const height=Math.max(extent.y,extent.x/1.6)*0.62;
        camera.left=-height*1.6; camera.right=height*1.6; camera.top=height; camera.bottom=-height;
        camera.updateProjectionMatrix();
        renderer.render(scene,camera);
        result.push({family,size,image:renderer.domElement.toDataURL('image/webp',0.90).split(',')[1]});
        scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose();
      }
      scene.traverse(object=>{if(object.dispose) object.dispose();}); renderer.dispose();
      return result;
    }''', '/@fs/' + str(Path(__file__).resolve().parents[1].as_posix()) + '/app')
    for preview in previews:
        destination = output / f'{preview["family"]}-{preview["size"]}.webp'
        destination.write_bytes(base64.b64decode(preview['image']))
    print(f'Rendered {len(previews)} previews in {output}')
