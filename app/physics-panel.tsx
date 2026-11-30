import { Activity, Pause, Play, RotateCcw } from "lucide-react";
import { assessAnalRisk } from "./risk/anal";
import { assessUterineRisk } from "./risk/uterine";
import type { PhysicsFrame, PhysicsLabState } from "./physics/types";

interface Props {
  value: PhysicsLabState;
  frame: PhysicsFrame;
  onChange: (value: PhysicsLabState) => void;
}

const PHASE: Record<PhysicsFrame["phase"], string> = {
  enter: "进入 · 碰撞接触",
  hold: "停留 · 软组织受压",
  exit: "退出 · 器官回弹",
  idle: "待机",
};

export function PhysicsPanel({ value, frame, onChange }: Props) {
  const risk =
    value.module === "anal" ? assessAnalRisk(value.anal) : assessUterineRisk(value.uterine);
  const patch = (next: Partial<PhysicsLabState>) => onChange({ ...value, ...next });

  return (
    <section className="physics-panel glass" aria-label="Real-time physics controls">
      <div className="panel-heading">
        <span>Physics lab</span>
        <span className="physics-badge">
          <Activity size={13} /> LIVE
        </span>
      </div>

      <div className="physics-modules">
        <button
          type="button"
          className={value.module === "anal" ? "active" : ""}
          onClick={() => patch({ module: "anal", reset: value.reset + 1 })}
        >
          肛肠碰撞
        </button>
        <button
          type="button"
          className={value.module === "uterine" ? "active" : ""}
          onClick={() => patch({ module: "uterine", reset: value.reset + 1 })}
        >
          子宫碰撞
        </button>
      </div>

      <div className="physics-views" aria-label="Anatomy camera angle">
        {([
          ["oblique", "斜位"],
          ["sagittal", "矢状"],
          ["posterior", "后位"],
          ["top", "俯视"],
        ] as const).map(([view, label]) => (
          <button
            key={view}
            type="button"
            className={value.view === view ? "active" : ""}
            onClick={() => patch({ view })}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="physics-readout">
        <div>
          <span>当前阶段</span>
          <strong>{PHASE[frame.phase]}</strong>
        </div>
        <div>
          <span>接触点</span>
          <strong>{frame.contacts}</strong>
        </div>
        <div>
          <span>相对应力</span>
          <strong>{Math.round(frame.stress * 100)}</strong>
        </div>
      </div>

      <label className="physics-field">
        <span>
          物体直径 <output>{value.module === "anal" ? value.anal.diameterMm : value.uterine.diameterMm} mm</output>
        </span>
        <input
          id="physics-diameter"
          type="range"
          min={value.module === "anal" ? 10 : 4}
          max={value.module === "anal" ? 70 : 40}
          step={1}
          value={value.module === "anal" ? value.anal.diameterMm : value.uterine.diameterMm}
          onChange={(event) => {
            const diameterMm = Number(event.target.value);
            patch(
              value.module === "anal"
                ? { anal: { ...value.anal, diameterMm } }
                : { uterine: { ...value.uterine, diameterMm } },
            );
          }}
        />
      </label>

      <label className="physics-field">
        <span>
          {value.module === "anal" ? "最大深度" : "最大位置"}{" "}
          <output>
            {value.module === "anal" ? `${value.anal.depthCm} cm` : `${Math.round(value.uterine.progress * 100)}%`}
          </output>
        </span>
        <input
          id="physics-depth"
          type="range"
          min={0}
          max={value.module === "anal" ? 16 : 1}
          step={value.module === "anal" ? 0.5 : 0.01}
          value={value.module === "anal" ? value.anal.depthCm : value.uterine.progress}
          onChange={(event) => {
            const next = Number(event.target.value);
            patch(
              value.module === "anal"
                ? { anal: { ...value.anal, depthCm: next } }
                : { uterine: { ...value.uterine, progress: next } },
            );
          }}
        />
      </label>

      {value.module === "uterine" && (
        <label className="physics-field">
          <span>
            路径偏角 <output>{value.uterine.angleDeg}°</output>
          </span>
          <input
            id="physics-angle"
            type="range"
            min={0}
            max={35}
            step={1}
            value={value.uterine.angleDeg}
            onChange={(event) =>
              patch({ uterine: { ...value.uterine, angleDeg: Number(event.target.value) } })
            }
          />
        </label>
      )}

      <label className="physics-field">
        <span>
          循环速度 <output>{value.speed.toFixed(2)}×</output>
        </span>
        <input
          id="physics-speed"
          type="range"
          min={0.25}
          max={1.5}
          step={0.05}
          value={value.speed}
          onChange={(event) => patch({ speed: Number(event.target.value) })}
        />
      </label>

      <div className="physics-actions">
        <button type="button" className="primary-action" onClick={() => patch({ playing: !value.playing })}>
          {value.playing ? <Pause size={16} /> : <Play size={16} />}
          {value.playing ? "暂停循环" : "继续循环"}
        </button>
        <button
          type="button"
          className="secondary-action"
          onClick={() => patch({ reset: value.reset + 1, playing: true })}
        >
          <RotateCcw size={16} /> 重置
        </button>
      </div>

      <div className="physics-risk">
        <strong>{risk.headline}</strong>
        <p>{risk.summary}</p>
        <div className="physics-risk-bar">
          <span style={{ width: `${Math.round(risk.score * 100)}%` }} />
        </div>
        <small>Rapier 刚体碰撞 + PBD 软组织形变 · 定性示意，非临床仿真</small>
      </div>
    </section>
  );
}
