const assert=require('node:assert/strict');
const {test}=require('node:test');

test('Camera reset restores the shipped renderer view after orbit, pan and zoom without residual damping',async()=>{
  const {RBXRenderer,OutfitRenderer,Vector3,RBXRendererScene}=await import('../src/assets/animation-preview/vendor/roavatar-renderer-1.9.12.mjs');
  const {resetAvatarCamera}=await import('../src/assets/animation-preview/avatar-camera.mjs');
  // Only the DOM event surface is a stub. Camera projection, OrbitControls and
  // OutfitRenderer.centerCamera are the actual packaged implementations.
  const root={addEventListener(){},removeEventListener(){}};
  const rendererBefore=RBXRenderer.renderer;
  RBXRenderer.renderer={domElement:{style:{},ownerDocument:root,getRootNode:()=>root,addEventListener(){},removeEventListener(){},clientWidth:800,clientHeight:600}};
  const scene=new RBXRendererScene();RBXRenderer.setupControls(scene);
  const rig={FindFirstChild(name){assert.equal(name,'HumanoidRootPart');return{Prop(property){assert.equal(property,'Position');return new Vector3(4,3,5);}};}};
  const model={currentRig:rig,renderScene:scene,centerCamera:OutfitRenderer.prototype.centerCamera};
  const pose=()=>({position:scene.camera.position.toArray(),target:scene.controls.target.toArray(),rotation:scene.camera.quaternion.toArray(),zoom:scene.camera.zoom});
  function samePose(expected){const actual=pose();for(const key of ['position','target','rotation'])assert.ok(actual[key].every((value,i)=>Math.abs(value-expected[key][i])<1e-6),`${key}: ${actual[key]} should match ${expected[key]}`);assert.equal(actual.zoom,expected.zoom);}
  try {
    model.centerCamera();const home=pose();assert.deepEqual(home.target,[4,3.5,5]);
    scene.controls.enableDamping=true;scene.controls._rotateLeft(.8);scene.controls._rotateUp(.25);scene.controls.pan(80,35);scene.camera.zoom=1.8;scene.camera.updateProjectionMatrix();scene.controls.update();
    assert.notDeepEqual(pose().rotation,home.rotation);assert.notDeepEqual(pose().target,home.target);
    assert.equal(resetAvatarCamera(model,RBXRenderer),true);samePose(home);assert.equal(scene.controls.enableDamping,true);
    for(let frame=0;frame<30;frame++)scene.controls.update();samePose(home);
    const distance=scene.camera.position.distanceTo(scene.controls.target);scene.camera.position.sub(scene.controls.target).multiplyScalar(.4).add(scene.controls.target);scene.controls.update();assert.ok(scene.camera.position.distanceTo(scene.controls.target)<distance*.5);
    assert.equal(resetAvatarCamera(model,RBXRenderer),true);samePose(home);assert.equal(model.currentRig,rig);
    assert.equal(resetAvatarCamera(null,RBXRenderer),false);assert.equal(resetAvatarCamera({currentRig:null},RBXRenderer),false);
  } finally {scene.controls.dispose();RBXRenderer.renderer=rendererBefore;}
});
