import { type AnimationObject, defineAnimation } from "react-native-reanimated";

interface SnappyAnimation extends AnimationObject<number> {
  current: number;
  from: number;
  position: number;
  velocity: number;
  lastTime: number;
}

export function withSnappy(target: number): number {
  "worklet";
  return defineAnimation<SnappyAnimation>(target, () => ({
    current: target,
    toValue: target,
    from: target,
    position: 0,
    velocity: 0,
    lastTime: 0,
    onStart(
      state: SnappyAnimation,
      value: number,
      now: number,
      previous: SnappyAnimation | null,
    ) {
      state.current = state.from = value;
      state.lastTime = now;
      const speed = previous?.finished ? 0 : (previous?.velocity ?? 0);
      state.velocity = Math.max(-14, Math.min(14, speed));
    },
    onFrame(state: SnappyAnimation, now: number) {
      const elapsed = Math.min(0.1, Math.max(0, (now - state.lastTime) / 1000));
      state.lastTime = now;
      const steps = Math.max(1, Math.min(16, Math.ceil(elapsed * 240)));
      const dt = elapsed / steps;
      for (let i = 0; i < steps; i++) {
        const force = 420 * (1 - state.position) - 30 * state.velocity;
        state.velocity += force * dt;
        state.position += state.velocity * dt;
      }
      const settled =
        Math.abs(1 - state.position) < 0.001 && Math.abs(state.velocity) < 0.02;
      state.current = settled
        ? target
        : state.from + (target - state.from) * state.position;
      return settled;
    },
  })) as unknown as number;
}
