export async function replay(renderer, view, offset) {
  if (!Number.isInteger(offset) || offset < 0 || offset > 8) throw new Error("Invalid frame offset");

  // Offset zero ends at t=12 with the live sampling history intact.
  for (let frame = 0; frame < 16 + offset; frame++) {
    await new Promise(requestAnimationFrame);
    renderer.render({ ...view, time: 11.5 + frame / 30 });
    await renderer.done();
  }
}
