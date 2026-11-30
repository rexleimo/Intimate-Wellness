export class Spring1D {
  private positionValue: number;
  private velocityValue = 0;

  constructor(
    position = 0,
    private readonly stiffness = 90,
    private readonly damping = 16,
  ) {
    this.positionValue = position;
  }

  get position(): number {
    return this.positionValue;
  }

  get velocity(): number {
    return this.velocityValue;
  }

  setTarget(target: number): void {
    this.target = target;
  }

  private target = 0;

  step(dt: number): number {
    const stepSeconds = Math.min(Math.max(dt, 0), 0.05);
    const acceleration =
      (this.target - this.positionValue) * this.stiffness - this.velocityValue * this.damping;
    this.velocityValue += acceleration * stepSeconds;
    this.positionValue += this.velocityValue * stepSeconds;

    if (
      Math.abs(this.target - this.positionValue) < 0.0001 &&
      Math.abs(this.velocityValue) < 0.0001
    ) {
      this.positionValue = this.target;
      this.velocityValue = 0;
    }

    return this.positionValue;
  }

  reset(position = 0): void {
    this.positionValue = position;
    this.velocityValue = 0;
    this.target = position;
  }
}
