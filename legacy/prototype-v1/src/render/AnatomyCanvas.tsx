import { useEffect, useRef, useState } from "react";
import type { AnalParams, ModuleId, UterineParams } from "../domain/types";
import { logger } from "../lib/logger";
import { AnalSimulation } from "../physics/anal-simulation";
import { UterineSimulation } from "../physics/uterine-simulation";
import { AnatomySceneController, type SceneStatus } from "./sceneController";

interface AnatomyCanvasProps {
  moduleId: ModuleId;
  analParams: AnalParams;
  uterineParams: UterineParams;
  playing: boolean;
  resetSignal: number;
  replaySignal: number;
  reducedMotion: boolean;
}

const LABELS: Record<ModuleId, string[]> = {
  anal: ["肛管括约肌", "直肠壁", "乙状结肠方向", "示意物体"],
  uterine: ["宫颈管", "宫腔", "宫壁", "示意物体"],
};

export function AnatomyCanvas({
  moduleId,
  analParams,
  uterineParams,
  playing,
  resetSignal,
  replaySignal,
  reducedMotion,
}: AnatomyCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AnatomySceneController | null>(null);
  const analSimRef = useRef(new AnalSimulation(analParams));
  const uterineSimRef = useRef(new UterineSimulation(uterineParams));
  const moduleRef = useRef(moduleId);
  const playingRef = useRef(playing);
  const reducedRef = useRef(reducedMotion);
  const [status, setStatus] = useState<SceneStatus>({ kind: "idle" });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    try {
      const controller = new AnatomySceneController(container, setStatus);
      controllerRef.current = controller;
      void controller.load(moduleRef.current);
      controller.start((dt) => {
        const stepDt = playingRef.current && !reducedRef.current ? dt : 0;
        if (moduleRef.current === "anal") {
          const state = analSimRef.current.step(stepDt);
          controller.updateAnal(state);
        } else {
          const state = uterineSimRef.current.step(stepDt);
          controller.updateUterine(state);
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      queueMicrotask(() => setStatus({ kind: "error", message }));
      logger.error("canvas", "scene initialization failed", { message });
    }

    return () => {
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    moduleRef.current = moduleId;
    void controllerRef.current?.load(moduleId);
  }, [moduleId]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    analSimRef.current.setParams(analParams);
    if (reducedMotion) analSimRef.current.settle();
  }, [analParams, reducedMotion]);

  useEffect(() => {
    uterineSimRef.current.setParams(uterineParams);
    if (reducedMotion) uterineSimRef.current.settle();
  }, [uterineParams, reducedMotion]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || resetSignal === 0) return;
    if (moduleId === "anal") {
      analSimRef.current.reset();
      analSimRef.current.setParams(analParams);
      if (reducedMotion) analSimRef.current.settle();
      controller.updateAnal(analSimRef.current.snapshot());
    } else {
      uterineSimRef.current.reset();
      uterineSimRef.current.setParams(uterineParams);
      if (reducedMotion) uterineSimRef.current.settle();
      controller.updateUterine(uterineSimRef.current.snapshot());
    }
    controller.resetCamera();
    controller.resetModelTransform();
  }, [resetSignal, moduleId, analParams, uterineParams, reducedMotion]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || replaySignal === 0) return;
    if (moduleId === "anal") {
      analSimRef.current.reset();
      analSimRef.current.setParams(analParams);
      if (reducedMotion) analSimRef.current.settle();
      controller.updateAnal(analSimRef.current.snapshot());
    } else {
      uterineSimRef.current.reset();
      uterineSimRef.current.setParams(uterineParams);
      if (reducedMotion) uterineSimRef.current.settle();
      controller.updateUterine(uterineSimRef.current.snapshot());
    }
  }, [replaySignal, moduleId, analParams, uterineParams, reducedMotion]);

  const showFallback = status.kind === "error";

  return (
    <section className="viewport-card" aria-label="3D 解剖示意视口">
      <div className="viewport-toolbar">
        <span className="viewport-kicker">3D / 机制示意</span>
        <span className="viewport-status" role="status">
          {status.kind === "loading"
            ? "模型加载中"
            : status.kind === "ready"
              ? "场景就绪"
              : status.kind === "error"
                ? "降级显示"
                : "初始化中"}
        </span>
      </div>

      <div className="viewport-body">
        <div ref={containerRef} className="viewport-canvas" data-hidden={showFallback} />
        {showFallback && (
          <div className="viewport-fallback" role="status">
            <div className="fallback-diagram" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <strong>3D 视口不可用</strong>
            <p>当前环境无法加载 WebGL 或模型。右侧文字说明与风险机制仍可使用。</p>
            <code>{status.message}</code>
          </div>
        )}
        <div className="viewport-labels" aria-hidden="true">
          {LABELS[moduleId].map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <div className="viewport-note">拖拽旋转 · 滚轮缩放 · 参数为教学示意</div>
      </div>
    </section>
  );
}
