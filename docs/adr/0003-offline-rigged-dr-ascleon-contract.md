---
status: accepted
---

# Keep dr-ascleon.glb rigged offline under a Mixamo + ARKit contract with pointer stick

The existing `dr-ascleon.glb` export is a static single mesh with zero bones and zero morph targets, so mouth and hand animation are physically impossible on the current file. Rather than replacing the character identity, we will keep the Dr. Ascleon mesh to be rigged offline using standard Mixamo upper-body bone names and ARKit/Oculus `jawOpen`/viseme morph targets, wire real Web Audio `AnalyserNode` levels for lip-sync and gestures (with graceful fallback on the current unrigged mesh), and retain the signature hopping/rolling movement in Board Mode upgraded with a 3D teacher's pointer stick.
