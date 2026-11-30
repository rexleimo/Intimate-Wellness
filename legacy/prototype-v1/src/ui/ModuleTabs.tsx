import type { ModuleId } from "../domain/types";

interface ModuleTabsProps {
  value: ModuleId;
  onChange: (moduleId: ModuleId) => void;
}

const TABS: Array<{ id: ModuleId; label: string; caption: string }> = [
  { id: "anal", label: "肛肠模块", caption: "直肠与括约肌" },
  { id: "uterine", label: "子宫模块", caption: "宫颈与宫壁" },
];

export function ModuleTabs({ value, onChange }: ModuleTabsProps) {
  return (
    <div className="module-tabs" role="tablist" aria-label="解剖模块">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          className={value === tab.id ? "module-tab selected" : "module-tab"}
          onClick={() => onChange(tab.id)}
        >
          <span>{tab.label}</span>
          <small>{tab.caption}</small>
        </button>
      ))}
    </div>
  );
}
