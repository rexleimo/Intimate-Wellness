import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { studyText, type StudyLanguage } from './pelvic-i18n.ts';

const storageKey = 'pelvic-study-language';
const LanguageContext = createContext({ language: 'en' as StudyLanguage, setLanguage: (_value: StudyLanguage) => {},
  t: (phrase: string, values?: Record<string, string | number>) => studyText('en', phrase, values) });

export function PelvicLanguage({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<StudyLanguage>(() => {
    try { return localStorage.getItem(storageKey) === 'zh-CN' ? 'zh-CN' : 'en'; } catch { return 'en'; }
  });
  const t = useCallback((phrase: string, values?: Record<string, string | number>) => studyText(language, phrase, values), [language]);
  useEffect(() => {
    try { localStorage.setItem(storageKey, language); } catch { /* Language still works without storage. */ }
    document.documentElement.lang = language;
    document.documentElement.dir = 'ltr';
  }, [language]);
  const value = useMemo(() => ({ language, setLanguage, t }), [language, t]);
  return <LanguageContext value={value}>{children}</LanguageContext>;
}

export const usePelvicLanguage = () => useContext(LanguageContext);

export function StudyLanguageControl() {
  const { language, setLanguage, t } = usePelvicLanguage();
  return <label className="pelvic-language">{t('语言')}<select aria-label={t('语言')} value={language}
    onChange={event => setLanguage(event.target.value === 'zh-CN' ? 'zh-CN' : 'en')}>
    <option value="en">English</option><option value="zh-CN">中文</option>
  </select></label>;
}
