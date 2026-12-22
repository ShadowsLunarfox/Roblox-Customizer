// centerCamera() only moves the focus; it deliberately preserves orbit/zoom.
// Restore the renderer's starting view before centering it on the current rig.
export function resetAvatarCamera(model, renderer) {
  if (!model?.currentRig) return false;
  const scene=model.renderScene || renderer.firstScene, {camera,controls}=scene;
  if (!camera || !controls) return false;
  const damping=controls.enableDamping, autoRotate=controls.autoRotate;
  controls.enableDamping=false;controls.autoRotate=false;
  try {
    // reset/update with damping off clears pending orbit/pan/zoom deltas too.
    controls.reset();
    controls.target.set(...renderer.orbitControlsTarget);
    const [x,y,z]=scene.lookAwayVector, distance=scene.lookAwayDistance;
    camera.position.set(controls.target.x+x*distance,controls.target.y+y*distance,controls.target.z+z*distance);
    camera.up.set(0,1,0);camera.zoom=1;camera.updateProjectionMatrix();
    model.centerCamera();controls.update();camera.updateMatrixWorld();
    return true;
  } finally {controls.enableDamping=damping;controls.autoRotate=autoRotate;}
}
