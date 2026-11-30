import { useEffect, useMemo, useState } from "react";
import { DEFAULT_ANAL_PARAMS, assessAnalRisk } from "./domain/anal";
import { DEFAULT_UTERINE_PARAMS, assessUterineRisk } from "./domain/uterine";
import type { AnalParams, ModuleId, UterineParams } from "./domain/types";
import { AnatomyCanvas } from "./render/AnatomyCanvas";
import { Controls } from "./ui/Controls";
import { ModuleTabs } from "./ui/ModuleTabs";
import { RiskPanel } from "./ui/RiskPanel";

export default function App() {
  const [moduleId, setModuleId] = useState<ModuleId>("anal");
  const [analParams, setAnalParams] = useState<AnalParams>(DEFAULT_ANAL_PARAMS);
  const [uterineParams, setUterineParams] = useState<UterineParams>(DEFAULT_UTERINE_PARAMS);
  const [playing, setPlaying] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);
  const [replaySignal, setReplaySignal] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const assessment = useMemo(
    () => (moduleId === "anal" ? assessAnalRisk(analParams) : assessUterineRisk(uterineParams)),
    [moduleId, analParams, uterineParams],
  );

  const handleTogglePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    setPlaying(true);
    setReplaySignal((value) => value + 1);
  };

  const handleReset = () => {
    setAnalParams(DEFAULT_ANAL_PARAMS);
    setUterineParams(DEFAULT_UTERINE_PARAMS);
    setPlaying(true);
    setResetSignal((value) => value + 1);
  };

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <p className="brand-name">体内风险</p>
            <p className="brand-caption">3D 健康教育原型</p>
          </div>
        </div>
        <div className="header-meta">
          <span className="status-badge">内部原型</span>
          <span className="status-badge">未经临床审核</span>
        </div>
      </header>

      <main>
        <section className="intro">
          <p className="eyebrow">ANATOMY / RISK MECHANISM</p>
          <h1>把看不见的内部应力，变成可讨论的教学示意。</h1>
          <p className="intro-copy">
            调整参数观察组织受压、路径偏移与器官位移。所有结论只描述相对机制，不输出安全尺寸、损伤概率或个人医疗建议。
          </p>
        </section>

        <ModuleTabs value={moduleId} onChange={setModuleId} />

        <div className="app-grid">
          <Controls
            moduleId={moduleId}
            analParams={analParams}
            uterineParams={uterineParams}
            playing={playing}
            onAnalChange={setAnalParams}
            onUterineChange={setUterineParams}
            onTogglePlay={handleTogglePlay}
            onReset={handleReset}
          />

          <AnatomyCanvas
            moduleId={moduleId}
            analParams={analParams}
            uterineParams={uterineParams}
            playing={playing}
            resetSignal={resetSignal}
            replaySignal={replaySignal}
            reducedMotion={reducedMotion}
          />

          <RiskPanel moduleId={moduleId} assessment={assessment} />
        </div>
      </main>

      <footer className="footer-note">
        <span>机制示意 · 不是精确仿真</span>
        <span>不收集用户身体或健康数据</span>
      </footer>
    </div>
  );
}
