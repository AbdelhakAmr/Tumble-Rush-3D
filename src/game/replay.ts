import * as THREE from 'three';
import type { ActiveRagdoll } from './ragdoll';

export interface ReplayImpact {
  frameIndex: number;
  speed: number;
}

export interface ReplayFrame {
  pelvisPos: [number, number, number];
  limbPos: [number, number, number][];
  limbQuat: [number, number, number, number][];
}

export class WipeoutReplaySystem {
  private readonly maxFrames = 140; // ~4.6s at 30Hz
  private ringBuffer: ReplayFrame[] = [];
  private savedClip: ReplayFrame[] = [];
  private savedImpacts: ReplayImpact[] = [];
  private currentImpacts: ReplayImpact[] = [];
  private sampleAccum = 0;
  private postImpactFramesRemaining = 0;
  private pendingPeakImpact = 0;
  public bestClipImpact = 0;

  public isPlaying = false;
  private playbackCursor = 0;
  private lastTriggeredImpactFrame = -1;

  public recordStep(dt: number, ragdoll: ActiveRagdoll): void {
    if (this.isPlaying) return;
    this.sampleAccum += dt;
    if (this.sampleAccum < 1 / 30) return;
    this.sampleAccum = 0;

    const pelvis = ragdoll.parts.pelvis.body.position;
    const frame: ReplayFrame = {
      pelvisPos: [pelvis.x, pelvis.y, pelvis.z],
      limbPos: ragdoll.partList.map((p) => [p.body.position.x, p.body.position.y, p.body.position.z]),
      limbQuat: ragdoll.partList.map((p) => [
        p.body.quaternion.x,
        p.body.quaternion.y,
        p.body.quaternion.z,
        p.body.quaternion.w,
      ]),
    };

    this.ringBuffer.push(frame);
    if (this.ringBuffer.length > this.maxFrames) {
      this.ringBuffer.shift();
      // Shift impact frame indices down
      this.currentImpacts = this.currentImpacts
        .map((imp) => ({ ...imp, frameIndex: imp.frameIndex - 1 }))
        .filter((imp) => imp.frameIndex >= 0);
    }

    if (this.postImpactFramesRemaining > 0) {
      this.postImpactFramesRemaining--;
      if (this.postImpactFramesRemaining === 0) {
        this.savedClip = this.ringBuffer.map((f) => ({
          pelvisPos: [...f.pelvisPos],
          limbPos: f.limbPos.map((p) => [...p] as [number, number, number]),
          limbQuat: f.limbQuat.map((q) => [...q] as [number, number, number, number]),
        }));
        this.savedImpacts = this.currentImpacts.map((i) => ({ ...i }));
        this.bestClipImpact = Math.max(this.bestClipImpact, this.pendingPeakImpact);
      }
    }
  }

  public notifyImpact(speed: number): void {
    if (this.isPlaying) return;
    const frameIdx = Math.max(0, this.ringBuffer.length - 1);
    this.currentImpacts.push({ frameIndex: frameIdx, speed });

    // Capture a dramatic wipeout clip if impact is significant or bigger than previous
    if (speed >= 8.5 && (speed >= this.bestClipImpact * 0.85 || this.savedClip.length === 0)) {
      this.pendingPeakImpact = Math.max(this.pendingPeakImpact, speed);
      this.postImpactFramesRemaining = 36; // keep recording 1.2s of tumble aftermath
    }
  }

  public hasClip(): boolean {
    return this.savedClip.length > 15;
  }

  public startPlayback(): boolean {
    if (!this.hasClip()) return false;
    this.isPlaying = true;
    this.playbackCursor = 0;
    this.lastTriggeredImpactFrame = -1;
    return true;
  }

  public stopPlayback(): void {
    this.isPlaying = false;
  }

  public stepPlayback(
    dt: number,
    ragdoll: ActiveRagdoll,
    camera: THREE.PerspectiveCamera,
    onBoneImpact: (speed: number) => void,
  ): number {
    if (!this.isPlaying || this.savedClip.length === 0) return 0;

    // Dramatic 0.65x slow-mo replay speed
    this.playbackCursor += dt * 30 * 0.65;
    if (this.playbackCursor >= this.savedClip.length - 1) {
      this.playbackCursor = 0;
      this.lastTriggeredImpactFrame = -1;
    }

    const idx0 = Math.floor(this.playbackCursor);
    const idx1 = Math.min(this.savedClip.length - 1, idx0 + 1);
    const alpha = this.playbackCursor - idx0;

    const f0 = this.savedClip[idx0];
    const f1 = this.savedClip[idx1];

    // Apply interpolated poses to visual ragdoll meshes
    for (let i = 0; i < ragdoll.partList.length; i++) {
      const part = ragdoll.partList[i];
      const p0 = f0.limbPos[i];
      const p1 = f1.limbPos[i];
      part.mesh.position.set(
        THREE.MathUtils.lerp(p0[0], p1[0], alpha),
        THREE.MathUtils.lerp(p0[1], p1[1], alpha),
        THREE.MathUtils.lerp(p0[2], p1[2], alpha),
      );
      const q0 = f0.limbQuat[i];
      const q1 = f1.limbQuat[i];
      part.mesh.quaternion.set(q0[0], q0[1], q0[2], q0[3]).normalize();
    }

    // Trigger bone-impact SFX at recorded wipeout frames
    for (const imp of this.savedImpacts) {
      if (imp.frameIndex === idx0 && this.lastTriggeredImpactFrame !== idx0) {
        this.lastTriggeredImpactFrame = idx0;
        onBoneImpact(imp.speed);
      }
    }

    // Dynamic low-angle orbiting replay camera
    const progress = this.playbackCursor / this.savedClip.length;
    const targetX = THREE.MathUtils.lerp(f0.pelvisPos[0], f1.pelvisPos[0], alpha);
    const targetY = THREE.MathUtils.lerp(f0.pelvisPos[1], f1.pelvisPos[1], alpha);
    const targetZ = THREE.MathUtils.lerp(f0.pelvisPos[2], f1.pelvisPos[2], alpha);

    const orbitAngle = progress * Math.PI * 1.4 + 0.6;
    const radius = 5.4;
    camera.position.set(
      targetX + Math.sin(orbitAngle) * radius,
      targetY + 1.8 + Math.sin(progress * Math.PI) * 1.4,
      targetZ + Math.cos(orbitAngle) * radius,
    );
    camera.lookAt(targetX, targetY + 0.4, targetZ);

    return progress;
  }

  public clearAll(): void {
    this.ringBuffer = [];
    this.savedClip = [];
    this.savedImpacts = [];
    this.currentImpacts = [];
    this.postImpactFramesRemaining = 0;
    this.pendingPeakImpact = 0;
    this.bestClipImpact = 0;
    this.isPlaying = false;
  }
}
