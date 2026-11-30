import type { RiskAssessment, RiskLevel } from "../domain/types";
import { DISCLAIMER_TEXT, EMERGENCY_TEXT, MEDICAL_SOURCES } from "../domain/content";

interface RiskPanelProps {
  moduleId: "anal" | "uterine";
  assessment: RiskAssessment;
}

const LEVEL_LABEL: Record<RiskLevel, string> = {
  lower: "较低应力机制（非安全）",
  elevated: "应力机制升高",
  high: "高风险机制明显",
};

export function RiskPanel({ moduleId, assessment }: RiskPanelProps) {
  const sources =
    moduleId === "anal"
      ? [MEDICAL_SOURCES.rectal, MEDICAL_SOURCES.analSafety]
      : [MEDICAL_SOURCES.uterine];

  return (
    <section className="panel risk-panel" aria-labelledby="risk-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">相对风险</p>
          <h2 id="risk-title">{assessment.headline}</h2>
        </div>
        <span className={`risk-level risk-${assessment.level}`}>
          {LEVEL_LABEL[assessment.level]}
        </span>
      </div>

      <div className="score-block">
        <div className="score-header">
          <span>相对应力指标</span>
          <strong>{Math.round(assessment.score * 100)}</strong>
        </div>
        <div
          className="score-track"
          role="meter"
          aria-label="相对应力指标"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(assessment.score * 100)}
        >
          <span style={{ width: `${Math.round(assessment.score * 100)}%` }} />
        </div>
        <p className="score-caption">数值是教学示意，不是损伤概率。</p>
      </div>

      <p className="risk-summary">{assessment.summary}</p>

      <ul className="mechanism-list">
        {assessment.mechanisms.map((item) => (
          <li key={item.id} className={item.active ? "active" : ""}>
            <span className="mechanism-name">{item.label}</span>
            <span className="mechanism-bar" aria-hidden="true">
              <span style={{ width: `${Math.round(item.intensity * 100)}%` }} />
            </span>
            <span className="mechanism-value">{item.active ? "已触发" : "低强度"}</span>
          </li>
        ))}
      </ul>

      <div className="risk-alert">
        <strong>出现这些信号请就医</strong>
        <p>{EMERGENCY_TEXT}</p>
      </div>

      <div className="sources">
        <strong>机制来源</strong>
        <ul>
          {sources.map((source) => (
            <li key={source.href}>
              <a href={source.href} target="_blank" rel="noreferrer">
                {source.label}
              </a>
            </li>
          ))}
        </ul>
      </div>

      <p className="disclaimer">{DISCLAIMER_TEXT}</p>
    </section>
  );
}
