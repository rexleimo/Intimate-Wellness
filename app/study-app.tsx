import { lazy, Suspense, useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { PelvicLanguage, usePelvicLanguage } from './pelvic-language.tsx';
import './pelvic-study.css';
import './organ-study.css';

const ContactStudy = lazy(() => import('./contact-study.tsx'));
// Bowel-only baseline: the uterine module is rebuilt separately, so it is not exported here.
const modules = [
  { id: 'pelvic', label: '肠道', icon: Activity },
] as const;
type Module = typeof modules[number]['id'];
const hash = (id: Module) => `#${id}-study`;
function readModule(): Module { return modules.find(item => hash(item.id) === window.location.hash)?.id ?? 'pelvic'; }

function StudyModules() {
  const { t } = usePelvicLanguage();
  const [module, setModule] = useState(readModule);
  useEffect(() => {
    const change = () => {
      const next = readModule();
      if (!modules.some(item => hash(item.id) === window.location.hash)) window.history.replaceState(null, '', hash('pelvic'));
      setModule(next);
    };
    window.addEventListener('hashchange', change);
    if (!modules.some(item => hash(item.id) === window.location.hash)) window.history.replaceState(null, '', hash('pelvic'));
    return () => window.removeEventListener('hashchange', change);
  }, []);
  return <div className="study-app">
    {modules.length > 1 && <nav className="study-module-nav" aria-label={t('学习模块')}>
      {modules.map(({ id, label, icon: Icon }) => <a key={id} href={hash(id)} aria-current={module === id ? 'page' : undefined}
        onClick={() => setModule(id)}><Icon size={16}/><span>{t(label)}</span></a>)}
    </nav>}
    <div className="study-module-panel" key={module}>
      <Suspense fallback={<div className="pelvic-study pelvic-placeholder" role="status">{t('正在加载学习模块…')}</div>}>
        <ContactStudy module={module === 'pelvic' ? 'bowel' : 'uterus'}/>
      </Suspense>
    </div>
  </div>;
}

export default function StudyApp() { return <PelvicLanguage><StudyModules/></PelvicLanguage>; }
