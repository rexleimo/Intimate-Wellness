import type {
  AnalParams,
  ModuleId,
  ObjectShape,
  TissueContext,
  UterineParams,
} from "../domain/types";
import { ANAL_LIMITS } from "../domain/anal";
import { UTERINE_LIMITS } from "../domain/uterine";

interface ControlsProps {
  moduleId: ModuleId;
  analParams: AnalParams;
  uterineParams: UterineParams;
  playing: boolean;
  onAnalChange: (params: AnalParams) => void;
  onUterineChange: (params: UterineParams) => void;
  onTogglePlay: () => void;
  onReset: () => void;
}

const SHAPE_LABELS: Record<ObjectShape, string> = {
  rounded: "圆钝",
  ridged: "有棱纹",
  rigid: "坚硬",
};

const TISSUE_LABELS: Record<TissueContext, string> = {
  baseline: "一般情况",
  postpartum: "产后 36 周内",
  lactating: "哺乳期",
};

export function Controls({
  moduleId,
  analParams,
  uterineParams,
  playing,
  onAnalChange,
  onUterineChange,
  onTogglePlay,
  onReset,
}: ControlsProps) {
  return (
    <section className="panel controls-panel" aria-labelledby="controls-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">参数控制</p>
          <h2 id="controls-title">情景参数</h2>
        </div>
        <span className="status-badge">本地计算</span>
      </div>

      {moduleId === "anal" ? (
        <div className="control-stack">
          <RangeField
            id="anal-depth"
            label="示意深度"
            value={analParams.depthCm}
            min={ANAL_LIMITS.depthCm.min}
            max={ANAL_LIMITS.depthCm.max}
            step={0.5}
            unit="cm"
            onChange={(value) => onAnalChange({ ...analParams, depthCm: value })}
          />
          <RangeField
            id="anal-diameter"
            label="示意直径"
            value={analParams.diameterMm}
            min={ANAL_LIMITS.diameterMm.min}
            max={ANAL_LIMITS.diameterMm.max}
            step={1}
            unit="mm"
            onChange={(value) => onAnalChange({ ...analParams, diameterMm: value })}
          />
          <SelectField
            id="anal-shape"
            label="物体形态"
            value={analParams.shape}
            options={Object.entries(SHAPE_LABELS).map(([value, label]) => ({ value, label }))}
            onChange={(value) => onAnalChange({ ...analParams, shape: value as ObjectShape })}
          />
        </div>
      ) : (
        <div className="control-stack">
          <RangeField
            id="uterine-progress"
            label="示意位置"
            value={uterineParams.progress}
            min={UTERINE_LIMITS.progress.min}
            max={UTERINE_LIMITS.progress.max}
            step={0.01}
            unit="%"
            scale={100}
            digits={0}
            onChange={(value) => onUterineChange({ ...uterineParams, progress: value })}
          />
          <RangeField
            id="uterine-diameter"
            label="示意宽度"
            value={uterineParams.diameterMm}
            min={UTERINE_LIMITS.diameterMm.min}
            max={UTERINE_LIMITS.diameterMm.max}
            step={1}
            unit="mm"
            onChange={(value) => onUterineChange({ ...uterineParams, diameterMm: value })}
          />
          <RangeField
            id="uterine-angle"
            label="路径偏离角"
            value={uterineParams.angleDeg}
            min={UTERINE_LIMITS.angleDeg.min}
            max={UTERINE_LIMITS.angleDeg.max}
            step={1}
            unit="°"
            onChange={(value) => onUterineChange({ ...uterineParams, angleDeg: value })}
          />
          <SelectField
            id="uterine-tissue"
            label="组织状态"
            value={uterineParams.tissueContext}
            options={Object.entries(TISSUE_LABELS).map(([value, label]) => ({ value, label }))}
            onChange={(value) =>
              onUterineChange({ ...uterineParams, tissueContext: value as TissueContext })
            }
          />
        </div>
      )}

      <p className="control-note">参数只驱动教学动画，不代表安全边界或个体诊断。</p>

      <div className="button-row">
        <button type="button" className="button button-primary" onClick={onTogglePlay}>
          {playing ? "暂停动画" : "重播进入过程"}
        </button>
        <button type="button" className="button button-secondary" onClick={onReset}>
          重置
        </button>
      </div>
    </section>
  );
}

interface RangeFieldProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  scale?: number;
  digits?: number;
  onChange: (value: number) => void;
}

function RangeField({
  id,
  label,
  value,
  min,
  max,
  step,
  unit,
  scale = 1,
  digits = 1,
  onChange,
}: RangeFieldProps) {
  const display = (value * scale).toFixed(digits);
  return (
    <div className="field">
      <div className="field-header">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>
          {display}
          <span>{unit}</span>
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <div className="field-scale" aria-hidden="true">
        <span>{(min * scale).toFixed(0)}</span>
        <span>{(max * scale).toFixed(0)}</span>
      </div>
    </div>
  );
}

interface SelectFieldProps {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}

function SelectField({ id, label, value, options, onChange }: SelectFieldProps) {
  return (
    <div className="field">
      <div className="field-header">
        <span id={`${id}-label`}>{label}</span>
      </div>
      <div className="segmented" role="group" aria-labelledby={`${id}-label`}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            className={value === option.value ? "selected" : ""}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
